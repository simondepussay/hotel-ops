// Objets trouvés (忘れ物) : le staff enregistre un objet, avec une photo, la chambre ou le lieu.
// Tout le staff peut enregistrer (le ménage trouve la plupart des objets) ; la réception note
// ensuite ce qu'il est devenu : rendu au client, remis à la police, ou jeté.
// Table `lostfound` : une ligne par objet, rangée par hôtel (PartitionKey = hotelId), plus récent d'abord.
import { route, need, str, HttpError } from '../lib/http.js';
import { get, insert, merge, list, remove, recentKey } from '../lib/db.js';
import { requireUser, requireRight } from '../lib/auth.js';
import { loadHotel } from '../lib/model.js';
import { publish, hotelGroup } from '../lib/realtime.js';
import { savePhoto, readPhoto, deletePhoto } from '../lib/photos.js';

export const LOST_STATUSES = ['stored', 'returned', 'police', 'disposed'];
const MAX_LIST = 300;

function publicItem(e) {
  return {
    id: e.rowKey,
    text: e.text,
    roomId: e.roomId || null,
    roomNumber: e.roomNumber || null,
    place: e.place || '',
    hasPhoto: !!e.photo,
    foundAt: e.foundAt,
    foundBy: e.foundBy || '',
    status: e.status || 'stored',
    note: e.note || '',
    closedAt: e.closedAt || null,
    closedBy: e.closedBy || '',
  };
}

async function access(request, hotelId, right) {
  const user = await requireUser(request);
  const hotel = await loadHotel(hotelId, user);
  requireRight(user, right);
  return { user, hotel };
}

async function loadItem(hotel, id) {
  const item = await get('lostfound', hotel.rowKey, id);
  if (!item) throw new HttpError(404, 'not_found');
  return item;
}

route('lost-list', ['GET'], 'hotels/{hotelId}/lost', async ({ request, params }) => {
  const { hotel } = await access(request, params.hotelId, 'clean');
  const items = await list('lostfound', hotel.rowKey, { limit: MAX_LIST });
  return { items: items.map(publicItem) };
});

route('lost-create', ['POST'], 'hotels/{hotelId}/lost', async ({ request, context, params, body }) => {
  const { user, hotel } = await access(request, params.hotelId, 'clean');
  const text = str(need(body.text), 300);
  if (!text) throw new HttpError(400, 'bad_request');
  let room = null;
  if (body.roomId) {
    room = await get('rooms', hotel.rowKey, String(body.roomId));
    if (!room) throw new HttpError(404, 'room_not_found');
  }
  const rowKey = recentKey();
  const item = {
    partitionKey: hotel.rowKey,
    rowKey,
    text,
    roomId: room?.rowKey || '',
    roomNumber: room?.number || '',
    place: str(body.place, 80),
    photo: body.photo ? await savePhoto(`${hotel.rowKey}/lost/${rowKey}`, body.photo) : '',
    foundAt: new Date().toISOString(),
    foundBy: user.name || user.sub,
    status: 'stored',
  };
  await insert('lostfound', item);
  await publish(hotelGroup(hotel.rowKey), { type: 'lost' }, context.log);
  return { item: publicItem(item) };
});

// Ce qu'est devenu l'objet (ou retour à « en stock » après une erreur).
route('lost-update', ['PATCH'], 'hotels/{hotelId}/lost/{id}', async ({ request, context, params, body }) => {
  const { user, hotel } = await access(request, params.hotelId, 'front');
  const item = await loadItem(hotel, params.id);
  const status = need(body.status);
  if (!LOST_STATUSES.includes(status)) throw new HttpError(400, 'bad_request');
  const closed = status !== 'stored';
  const patch = {
    partitionKey: hotel.rowKey,
    rowKey: item.rowKey,
    status,
    note: closed ? str(body.note, 300) : '',
    closedAt: closed ? new Date().toISOString() : '',
    closedBy: closed ? user.name || user.sub : '',
  };
  await merge('lostfound', patch);
  await publish(hotelGroup(hotel.rowKey), { type: 'lost' }, context.log);
  return { item: publicItem({ ...item, ...patch }) };
});

// Supprimer une fiche (erreur de saisie) : responsable ou director. La photo est effacée aussi.
route('lost-delete', ['DELETE'], 'hotels/{hotelId}/lost/{id}', async ({ request, context, params }) => {
  const { hotel } = await access(request, params.hotelId, 'manage');
  const item = await loadItem(hotel, params.id);
  await deletePhoto(item.photo);
  await remove('lostfound', hotel.rowKey, item.rowKey);
  await publish(hotelGroup(hotel.rowKey), { type: 'lost' }, context.log);
  return { ok: true };
});

route('lost-photo', ['GET'], 'hotels/{hotelId}/lost/{id}/photo', async ({ request, params }) => {
  const { hotel } = await access(request, params.hotelId, 'clean');
  const item = await loadItem(hotel, params.id);
  if (!item.photo) throw new HttpError(404, 'not_found');
  const { buf, type } = await readPhoto(item.photo);
  return { raw: { status: 200, body: buf, headers: { 'content-type': type, 'cache-control': 'private, max-age=86400' } } };
});
