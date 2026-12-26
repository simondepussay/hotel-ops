// Pannes (修理) : le staff signale ce qui est cassé (photo, chambre ou lieu) ; la réception ou le
// responsable suit la réparation : 未対応 → 対応中 → 修理済. Une panne peut mettre la chambre
// **hors service** (使用不可) jusqu'à la réparation : la tuile le montre, et une arrivée prévue dessus aussi.
// Une demande « 不具合 » d'un client peut devenir une panne d'un bouton (le texte japonais est repris).
// Table `repairs` : une ligne par panne, rangée par hôtel, plus récente d'abord. Historique dans `history`.
import { route, need, str, HttpError } from '../lib/http.js';
import { get, insert, merge, list, remove, recentKey } from '../lib/db.js';
import { requireUser, requireRight } from '../lib/auth.js';
import { loadHotel } from '../lib/model.js';
import { publish, hotelGroup } from '../lib/realtime.js';
import { savePhoto, readPhoto, deletePhoto, copyPhoto } from '../lib/photos.js';
import { pushToHotel, pushText } from '../lib/push.js';

export const REPAIR_STATUSES = ['open', 'doing', 'done'];
const MAX_LIST = 500;

function publicRepair(e) {
  return {
    id: e.rowKey,
    text: e.text,
    roomId: e.roomId || null,
    roomNumber: e.roomNumber || null,
    place: e.place || '',
    hasPhoto: !!e.photo,
    status: e.status || 'open',
    outOfService: !!e.outOfService && !!e.roomId,
    reportedAt: e.reportedAt,
    reportedBy: e.reportedBy || '',
    history: e.history ? JSON.parse(e.history) : [],
    fromRequest: !!e.requestId,
  };
}

async function access(request, hotelId, right) {
  const user = await requireUser(request);
  const hotel = await loadHotel(hotelId, user);
  requireRight(user, right);
  return { user, hotel };
}

async function loadRepair(hotel, id) {
  const item = await get('repairs', hotel.rowKey, id);
  if (!item) throw new HttpError(404, 'not_found');
  return item;
}

// La chambre est hors service tant qu'au moins une panne non réparée le demande.
async function syncRoom(hotelId, roomId) {
  if (!roomId) return;
  const room = await get('rooms', hotelId, roomId);
  if (!room) return;
  const all = await list('repairs', hotelId, { limit: MAX_LIST });
  const oos = all.some((r) => r.roomId === roomId && r.outOfService && r.status !== 'done');
  if (!!room.outOfService !== oos) await merge('rooms', { partitionKey: hotelId, rowKey: roomId, outOfService: oos });
}

const signal = (hotelId, roomId, log) =>
  Promise.all([publish(hotelGroup(hotelId), { type: 'repair' }, log), roomId ? publish(hotelGroup(hotelId), { type: 'room', roomId }, log) : null]);

route('repairs-list', ['GET'], 'hotels/{hotelId}/repairs', async ({ request, params }) => {
  const { hotel } = await access(request, params.hotelId, 'clean');
  const items = await list('repairs', hotel.rowKey, { limit: MAX_LIST });
  return { items: items.map(publicRepair) };
});

route('repairs-create', ['POST'], 'hotels/{hotelId}/repairs', async ({ request, context, params, body }) => {
  const { user, hotel } = await access(request, params.hotelId, 'clean');
  const text = str(need(body.text), 300);
  if (!text) throw new HttpError(400, 'bad_request');
  let room = null;
  if (body.roomId) {
    room = await get('rooms', hotel.rowKey, String(body.roomId));
    if (!room) throw new HttpError(404, 'room_not_found');
  }
  // Depuis une demande « 不具合 » d'un client : elle doit exister dans cet hôtel.
  let requestId = '';
  let requestPhoto = '';
  if (body.requestId) {
    const req = await get('requests', hotel.rowKey, String(body.requestId));
    if (!req) throw new HttpError(404, 'not_found');
    requestId = req.rowKey;
    requestPhoto = req.photo || '';
  }
  const rowKey = recentKey();
  const photoName = `${hotel.rowKey}/repairs/${rowKey}`;
  // Sans nouvelle photo, celle du client est reprise : la panne la garde après son départ.
  const at = new Date().toISOString();
  const by = user.name || user.sub;
  const item = {
    partitionKey: hotel.rowKey,
    rowKey,
    text,
    roomId: room?.rowKey || '',
    roomNumber: room?.number || '',
    place: str(body.place, 80),
    photo: body.photo ? await savePhoto(photoName, body.photo) : requestPhoto ? await copyPhoto(requestPhoto, photoName).catch(() => '') : '',
    status: 'open',
    outOfService: !!room && !!body.outOfService,
    reportedAt: at,
    reportedBy: by,
    reportedById: user.sub,
    requestId,
    history: JSON.stringify([{ status: 'open', at, by }]),
  };
  await insert('repairs', item);
  await syncRoom(hotel.rowKey, item.roomId);
  await signal(hotel.rowKey, item.roomId, context.log);
  // La réception et le responsable sont prévenus, même app fermée (pas celui qui signale).
  await pushToHotel(
    hotel.rowKey,
    'front',
    (l) => ({
      title: `${pushText(l).repair}${room ? ' · ' + pushText(l).room(room.number) : ''}`,
      body: text,
      url: `/h/${hotel.rowKey}?tab=repairs`,
      tag: `repair-${rowKey}`,
    }),
    { except: user.sub, log: context.log },
  );
  return { item: publicRepair(item) };
});

// Avancement (avec une note facultative) et/ou chambre hors service. Réception, responsable, director.
route('repairs-update', ['PATCH'], 'hotels/{hotelId}/repairs/{id}', async ({ request, context, params, body }) => {
  const { user, hotel } = await access(request, params.hotelId, 'front');
  const item = await loadRepair(hotel, params.id);
  const patch = { partitionKey: hotel.rowKey, rowKey: item.rowKey };
  const history = item.history ? JSON.parse(item.history) : [];
  const at = new Date().toISOString();
  const by = user.name || user.sub;
  if (body.status !== undefined) {
    if (!REPAIR_STATUSES.includes(body.status)) throw new HttpError(400, 'bad_request');
    if (body.status !== item.status) {
      patch.status = body.status;
      history.push({ status: body.status, at, by, note: str(body.note, 300) });
    }
  } else if (body.note) {
    history.push({ status: item.status, at, by, note: str(body.note, 300) });
  }
  if (body.outOfService !== undefined) {
    if (!item.roomId && body.outOfService) throw new HttpError(400, 'bad_request');
    patch.outOfService = !!body.outOfService;
  }
  patch.history = JSON.stringify(history.slice(-30));
  await merge('repairs', patch);
  await syncRoom(hotel.rowKey, item.roomId);
  await signal(hotel.rowKey, item.roomId, context.log);
  // Réparé : celui qui l'avait signalé le sait (le ménage peut refaire la chambre).
  if (patch.status === 'done' && item.reportedById && item.reportedById !== user.sub) {
    await pushToHotel(
      hotel.rowKey,
      null,
      (l) => ({
        title: `${pushText(l).repaired}${item.roomNumber ? ' · ' + pushText(l).room(item.roomNumber) : ''}`,
        body: item.text,
        url: `/h/${hotel.rowKey}?tab=repairs`,
        tag: `repair-${item.rowKey}`,
      }),
      { only: item.reportedById, log: context.log },
    );
  }
  return { item: publicRepair({ ...item, ...patch }) };
});

// Supprimer une fiche (erreur de saisie) : responsable ou director. La photo est effacée aussi.
route('repairs-delete', ['DELETE'], 'hotels/{hotelId}/repairs/{id}', async ({ request, context, params }) => {
  const { hotel } = await access(request, params.hotelId, 'manage');
  const item = await loadRepair(hotel, params.id);
  await deletePhoto(item.photo);
  await remove('repairs', hotel.rowKey, item.rowKey);
  await syncRoom(hotel.rowKey, item.roomId);
  await signal(hotel.rowKey, item.roomId, context.log);
  return { ok: true };
});

route('repairs-photo', ['GET'], 'hotels/{hotelId}/repairs/{id}/photo', async ({ request, params }) => {
  const { hotel } = await access(request, params.hotelId, 'clean');
  const item = await loadRepair(hotel, params.id);
  if (!item.photo) throw new HttpError(404, 'not_found');
  const { buf, type } = await readPhoto(item.photo);
  return { raw: { status: 200, body: buf, headers: { 'content-type': type, 'cache-control': 'private, max-age=86400' } } };
});
