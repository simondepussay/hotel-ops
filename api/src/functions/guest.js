import { route, need, str, HttpError } from '../lib/http.js';
import { list, merge, insert, get, recentKey } from '../lib/db.js';
import { makeToken, requireUser, requireRight } from '../lib/auth.js';
import { loadHotel, roomByCode, guestStay } from '../lib/model.js';
import { translate, staffLangsOf, glossaryOf } from '../lib/translate.js';
import { publish, clientUrl, hotelGroup, stayGroup, guestsGroup } from '../lib/realtime.js';
import { pushToHotel, pushText, inLang } from '../lib/push.js';
import { savePhoto, readPhoto, stayPhotoPrefix } from '../lib/photos.js';

export const GUEST_LANGS = ['ja', 'en', 'zh', 'zh-Hant', 'ko', 'fr', 'es', 'de', 'th', 'vi', 'id'];

const KINDS = ['towels', 'cleaning', 'amenities', 'problem', 'other'];
const MAX_FAILS = 5;
const LOCK_MS = 10 * 60 * 1000;

export function publicRequest(r) {
  return {
    id: r.rowKey,
    roomId: r.roomId,
    roomNumber: r.roomNumber,
    kind: r.kind,
    text: r.text,
    hasPhoto: !!r.photo,
    // Commande du catalogue : lignes (nom, prix, quantité, figés à la commande) et total en yens.
    items: r.items ? JSON.parse(r.items) : null,
    total: r.total ?? null,
    lang: r.lang,
    tr: r.tr ? JSON.parse(r.tr) : {},
    status: r.status,
    at: r.at,
    doneBy: r.doneBy || null,
    doneAt: r.doneAt || null,
  };
}

// Le client tape le code séjour donné à l'arrivée.
route('guest-join', ['POST'], 'r/{code}/join', async ({ params, body }) => {
  const { room } = await roomByCode(params.code);
  if (!room.stayId) throw new HttpError(409, 'no_stay');
  if (room.pinLockedUntil && new Date(room.pinLockedUntil) > new Date()) throw new HttpError(429, 'locked');

  if (String(body.pin ?? '') !== room.stayPin) {
    const fails = (room.pinFails || 0) + 1;
    await merge('rooms', {
      partitionKey: room.partitionKey,
      rowKey: room.rowKey,
      pinFails: fails >= MAX_FAILS ? 0 : fails,
      pinLockedUntil: fails >= MAX_FAILS ? new Date(Date.now() + LOCK_MS).toISOString() : '',
    });
    throw new HttpError(401, 'bad_pin');
  }
  const guestLang = GUEST_LANGS.includes(body.lang) ? body.lang : room.guestLang || '';
  await merge('rooms', { partitionKey: room.partitionKey, rowKey: room.rowKey, pinFails: 0, guestLang });
  const token = makeToken({ role: 'guest', roomId: room.rowKey, stayId: room.stayId }, 30);
  return { token };
});

async function sendPhoto(photo) {
  if (!photo) throw new HttpError(404, 'not_found');
  const { buf, type } = await readPhoto(photo);
  return { raw: { status: 200, body: buf, headers: { 'content-type': type, 'cache-control': 'private, max-age=86400' } } };
}

// Photo d'une demande : pour le client du séjour…
route('guest-request-photo', ['GET'], 'r/{code}/requests/{id}/photo', async ({ request, params }) => {
  const { hotel, stayId } = await guestStay(request, params.code);
  const r = await get('requests', hotel.rowKey, params.id);
  if (!r || r.stayId !== stayId) throw new HttpError(404, 'not_found');
  return sendPhoto(r.photo);
});

// … et pour le staff qui voit les demandes.
route('hotel-request-photo', ['GET'], 'hotels/{hotelId}/requests/{id}/photo', async ({ request, params }) => {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  requireRight(user, 'requests');
  const r = await get('requests', hotel.rowKey, params.id);
  if (!r) throw new HttpError(404, 'not_found');
  return sendPhoto(r.photo);
});

// Demandes du séjour en cours (vue client).
route('guest-requests-list', ['GET'], 'r/{code}/requests', async ({ request, params }) => {
  const { hotel, stayId } = await guestStay(request, params.code);
  const all = await list('requests', hotel.rowKey, { limit: 300 });
  return { requests: all.filter((r) => r.stayId === stayId).map(publicRequest) };
});

route('guest-requests-create', ['POST'], 'r/{code}/requests', async ({ request, context, params, body }) => {
  const { room, hotel, stayId } = await guestStay(request, params.code);
  const kind = KINDS.includes(body.kind) ? body.kind : 'other';
  const text = str(body.text, 500);
  if (kind === 'other') need(text);
  const lang = GUEST_LANGS.includes(body.lang) ? body.lang : '';
  // Le texte libre est traduit pour le staff (japonais, anglais, français).
  const { from, tr } = await translate(text, staffLangsOf(hotel), { log: context.log, glossary: glossaryOf(hotel) });
  const rowKey = recentKey();
  const req = {
    partitionKey: hotel.rowKey,
    rowKey,
    // Photo facultative (surtout pour un « 不具合 ») : rangée avec le séjour, effacée au départ.
    photo: body.photo ? await savePhoto(`${stayPhotoPrefix(hotel.rowKey, stayId)}req-${rowKey}`, body.photo) : '',
    roomId: room.rowKey,
    roomNumber: room.number,
    stayId,
    kind,
    text,
    lang: from || lang,
    tr: JSON.stringify(tr),
    status: 'open',
    at: new Date().toISOString(),
  };
  await insert('requests', req);
  await publish(hotelGroup(hotel.rowKey), { type: 'request', new: true, roomId: room.rowKey, roomNumber: room.number, kind }, context.log);
  await pushToHotel(
    hotel.rowKey,
    'requests',
    (l) => ({
      title: `${pushText(l).room(room.number)} · ${pushText(l).kinds[kind]}`,
      body: text ? inLang(l, text, from, tr) : req.photo ? pushText(l).photo : pushText(l).request,
      url: `/r/${String(params.code).toUpperCase()}`,
      tag: `request-${req.rowKey}`,
    }),
    { log: context.log },
  );
  return { request: publicRequest(req) };
});

// Côté staff : toutes les demandes de l'hôtel.
route('hotel-requests-list', ['GET'], 'hotels/{hotelId}/requests', async ({ request, params }) => {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  requireRight(user, 'requests');
  const all = await list('requests', hotel.rowKey, { limit: 200 });
  return { requests: all.map(publicRequest) };
});

route('hotel-requests-update', ['PATCH'], 'hotels/{hotelId}/requests/{id}', async ({ request, context, params, body }) => {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  requireRight(user, 'requests');
  const req = await get('requests', hotel.rowKey, params.id);
  if (!req) throw new HttpError(404, 'not_found');
  // Une commande peut aussi être annulée (erreur, produit épuisé) : elle sort alors de la note du séjour.
  const status = body.status === 'done' ? 'done' : body.status === 'cancelled' && req.kind === 'order' ? 'cancelled' : 'open';
  if (status === 'cancelled') requireRight(user, 'front');
  await merge('requests', {
    partitionKey: hotel.rowKey,
    rowKey: req.rowKey,
    status,
    doneBy: status !== 'open' ? user.name || user.sub : '',
    doneAt: status === 'done' ? new Date().toISOString() : '', // pour le temps de réponse (tableau de bord)
  });
  await publish(hotelGroup(hotel.rowKey), { type: 'request' }, context.log);
  await publish(stayGroup(req.stayId), { type: 'request' }, context.log);
  return { ok: true };
});

// Adresses WebSocket (Web PubSub). `url` vaut null si le temps réel n'est pas configuré.
route('guest-live', ['GET'], 'r/{code}/live', async ({ request, params }) => {
  const { stayId, hotel } = await guestStay(request, params.code);
  return { url: await clientUrl(`guest-${stayId}`, [stayGroup(stayId), guestsGroup(hotel.rowKey)]) };
});

route('hotel-live', ['GET'], 'hotels/{hotelId}/live', async ({ request, params }) => {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  return { url: await clientUrl(user.sub, [hotelGroup(hotel.rowKey)]) };
});
