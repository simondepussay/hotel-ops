// Réservation de créneaux : bain privé (貸切風呂), activité, massage…
//
// Table `facilities` : les installations que l'on peut réserver (PartitionKey = hotelId).
//   Le director donne un nom, des horaires (ex. 15:00 → 23:00), la durée d'un créneau (ex. 45 min)
//   et le nombre de places par créneau (1 pour un bain privé, 8 pour un cours de cuisine…).
//   Le nom et la description sont traduits une seule fois, à l'enregistrement, comme les infos de l'hôtel.
//
// Table `bookings` : une ligne par place réservée.
//   PartitionKey = `${hotelId}_${date}` : le planning d'un jour se lit en une seule requête.
//   RowKey = `${facilityId}_${HHMM}_${place}` : chaque place d'un créneau a sa propre clé.
//   Deux clients qui réservent la dernière place au même moment essaient d'écrire la même clé :
//   Table Storage n'accepte que le premier (l'autre reçoit 409). Pas de double réservation possible.
//
// On ne réserve que pour aujourd'hui et demain (heure du Japon) : l'app accompagne le séjour en cours.
import { has } from '../lib/features.js';
import { glossaryOf } from '../lib/translate.js';
import { route, need, str, HttpError } from '../lib/http.js';
import { get, insert, merge, list, remove, newId } from '../lib/db.js';
import { requireUser, requireRight } from '../lib/auth.js';
import { loadHotel, guestStay } from '../lib/model.js';
import { publish, hotelGroup, stayGroup } from '../lib/realtime.js';
import { local, bookableDays, toMin, toHHMM } from '../lib/time.js';
import { translateInfo } from './info.js';

const MAX_FACILITIES = 20;
const ICONS = ['bath', 'sparkle', 'utensils', 'cup', 'bed', 'car', 'key', 'bell', 'door', 'clock', 'info', 'phone'];
export const SLOT_LENGTHS = [15, 20, 30, 45, 50, 60, 90, 120, 180];
const MAX_CAPACITY = 50;

const dayKey = (hotelId, date) => `${hotelId}_${date}`;
const byOrder = (a, b) => a.order - b.order;

function publicFacility(e) {
  return {
    id: e.rowKey,
    icon: e.icon,
    name: e.name,
    text: e.text || '',
    lang: e.lang || null,
    tr: e.tr ? JSON.parse(e.tr) : {},
    from: e.from,
    to: e.to,
    slotMin: e.slotMin,
    capacity: e.capacity,
    order: e.order ?? 0,
  };
}

function publicBooking(b) {
  return {
    id: b.rowKey,
    date: b.date,
    facilityId: b.facilityId,
    start: b.start,
    end: b.end,
    roomId: b.roomId,
    roomNumber: b.roomNumber,
    by: b.by,
    at: b.at,
  };
}

// Débuts des créneaux, en minutes : de l'ouverture jusqu'au dernier créneau qui finit avant la fermeture.
function slotsOf(f) {
  const out = [];
  for (let s = toMin(f.from); s + f.slotMin <= toMin(f.to); s += f.slotMin) out.push(s);
  return out;
}

function readFacility(body, current = {}) {
  const pick = (k, fn) => (body[k] !== undefined ? fn(body[k]) : current[k]);
  const f = {
    icon: pick('icon', (v) => (ICONS.includes(v) ? v : 'bath')) || 'bath',
    name: pick('name', (v) => str(need(v), 60)),
    text: pick('text', (v) => str(v, 500)) || '',
    from: pick('from', String),
    to: pick('to', String),
    slotMin: pick('slotMin', Number),
    capacity: pick('capacity', (v) => Math.floor(Number(v))),
  };
  if (!f.name) throw new HttpError(400, 'bad_request');
  const from = toMin(f.from);
  const to = toMin(f.to);
  if (from === null || to === null || to <= from) throw new HttpError(400, 'bad_hours');
  if (!SLOT_LENGTHS.includes(f.slotMin) || from + f.slotMin > to) throw new HttpError(400, 'bad_hours');
  if (!(f.capacity >= 1 && f.capacity <= MAX_CAPACITY)) throw new HttpError(400, 'bad_capacity');
  return f;
}

// Réserve une place. Utilisé par le client et par le staff (client qui appelle la réception).
async function book({ hotel, room, stayId, body, by, log }) {
  const date = String(body.date || '');
  if (!bookableDays().includes(date)) throw new HttpError(400, 'bad_date');
  const fe = await get('facilities', hotel.rowKey, String(body.facilityId || ''));
  if (!fe) throw new HttpError(404, 'not_found');
  const f = publicFacility(fe);
  const start = toMin(body.start);
  if (!slotsOf(f).includes(start)) throw new HttpError(400, 'bad_slot');
  const now = local();
  if (date === now.date && start <= now.min) throw new HttpError(409, 'slot_past');

  const day = await list('bookings', dayKey(hotel.rowKey, date));
  // Un séjour ne garde qu'un créneau par installation et par jour, pour laisser de la place aux autres.
  if (day.some((b) => b.stayId === stayId && b.facilityId === f.id)) throw new HttpError(409, 'already_booked');

  const hhmm = toHHMM(start);
  const booking = {
    partitionKey: dayKey(hotel.rowKey, date),
    date,
    facilityId: f.id,
    start: hhmm,
    end: toHHMM(start + f.slotMin),
    roomId: room.rowKey,
    roomNumber: room.number,
    stayId,
    by,
    at: new Date().toISOString(),
  };
  // On essaie chaque place du créneau : la première libre est prise. Si une autre requête l'a prise
  // juste avant, Table Storage refuse (409) et on passe à la suivante.
  for (let place = 0; place < f.capacity; place++) {
    try {
      booking.rowKey = `${f.id}_${hhmm.replace(':', '')}_${place}`;
      await insert('bookings', booking);
      await publish(hotelGroup(hotel.rowKey), { type: 'booking' }, log);
      await publish(stayGroup(stayId), { type: 'booking' }, log);
      return publicBooking(booking);
    } catch (e) {
      if (e.statusCode !== 409) throw e;
    }
  }
  throw new HttpError(409, 'slot_full');
}

// Annule les réservations d'un séjour (appelé au départ du client : les places redeviennent libres).
export async function cancelStayBookings(hotelId, stayId) {
  if (!stayId) return;
  for (const date of bookableDays()) {
    for (const b of await list('bookings', dayKey(hotelId, date))) {
      if (b.stayId === stayId) await remove('bookings', b.partitionKey, b.rowKey);
    }
  }
}

// Planning des deux jours réservables : { facilities, days: [{ date, bookings }] }.
async function planning(hotelId) {
  const facilities = (await list('facilities', hotelId)).map(publicFacility).sort(byOrder);
  const days = await Promise.all(
    bookableDays().map(async (date) => ({ date, bookings: await list('bookings', dayKey(hotelId, date)) })),
  );
  return { facilities, days, now: local() };
}

/* ---------------------------- Staff / director ---------------------------- */

route('facilities-create', ['POST'], 'hotels/{hotelId}/facilities', async ({ request, context, params, body }) => {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  requireRight(user, 'manage');
  const existing = await list('facilities', hotel.rowKey);
  if (existing.length >= MAX_FACILITIES) throw new HttpError(400, 'too_many_facilities');
  const fields = readFacility(body);
  const { lang, tr } = await translateInfo(fields.name, fields.text, context.log, glossaryOf(hotel));
  const item = {
    partitionKey: hotel.rowKey,
    rowKey: newId('f'),
    ...fields,
    lang: lang || '',
    tr: JSON.stringify(tr),
    order: existing.reduce((m, e) => Math.max(m, e.order ?? 0), 0) + 1,
    updatedAt: new Date().toISOString(),
  };
  await insert('facilities', item);
  await publish(hotelGroup(hotel.rowKey), { type: 'booking' }, context.log);
  return { facility: publicFacility(item) };
});

// Modifier une installation. Les réservations déjà faites restent valables.
route('facilities-update', ['PATCH'], 'hotels/{hotelId}/facilities/{id}', async ({ request, context, params, body }) => {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  requireRight(user, 'manage');
  const current = await get('facilities', hotel.rowKey, params.id);
  if (!current) throw new HttpError(404, 'not_found');
  const fields = readFacility(body, current);
  const patch = { partitionKey: hotel.rowKey, rowKey: current.rowKey, ...fields, updatedAt: new Date().toISOString() };
  if (fields.name !== current.name || fields.text !== (current.text || '')) {
    const { lang, tr } = await translateInfo(fields.name, fields.text, context.log, glossaryOf(hotel));
    patch.lang = lang || '';
    patch.tr = JSON.stringify(tr);
  }
  await merge('facilities', patch);
  await publish(hotelGroup(hotel.rowKey), { type: 'booking' }, context.log);
  return { facility: publicFacility({ ...current, ...patch }) };
});

// Supprimer une installation annule aussi ses réservations d'aujourd'hui et de demain.
route('facilities-delete', ['DELETE'], 'hotels/{hotelId}/facilities/{id}', async ({ request, context, params }) => {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  requireRight(user, 'manage');
  await remove('facilities', hotel.rowKey, params.id);
  const stays = new Set();
  for (const date of bookableDays()) {
    for (const b of await list('bookings', dayKey(hotel.rowKey, date))) {
      if (b.facilityId !== params.id) continue;
      await remove('bookings', b.partitionKey, b.rowKey);
      stays.add(b.stayId);
    }
  }
  await publish(hotelGroup(hotel.rowKey), { type: 'booking' }, context.log);
  for (const s of stays) await publish(stayGroup(s), { type: 'booking' }, context.log);
  return { ok: true };
});

// Planning (staff et director).
route('hotel-bookings', ['GET'], 'hotels/{hotelId}/bookings', async ({ request, params }) => {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  requireRight(user, 'front');
  const p = await planning(hotel.rowKey);
  return { ...p, days: p.days.map((d) => ({ date: d.date, bookings: d.bookings.map(publicBooking) })) };
});

// Le staff réserve pour une chambre occupée (client qui appelle ou passe à la réception).
route('hotel-bookings-create', ['POST'], 'hotels/{hotelId}/bookings', async ({ request, context, params, body }) => {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  requireRight(user, 'front');
  const room = await get('rooms', hotel.rowKey, String(body.roomId || ''));
  if (!room) throw new HttpError(404, 'room_not_found');
  if (!room.stayId) throw new HttpError(409, 'no_stay');
  const booking = await book({ hotel, room, stayId: room.stayId, body, by: 'staff', log: context.log });
  return { booking };
});

route('hotel-bookings-delete', ['DELETE'], 'hotels/{hotelId}/bookings/{date}/{id}', async ({ request, context, params }) => {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  requireRight(user, 'front');
  const b = await get('bookings', dayKey(hotel.rowKey, params.date), params.id);
  if (!b) return { ok: true };
  await remove('bookings', b.partitionKey, b.rowKey);
  await publish(hotelGroup(hotel.rowKey), { type: 'booking' }, context.log);
  await publish(stayGroup(b.stayId), { type: 'booking' }, context.log);
  return { ok: true };
});

/* --------------------------------- Client --------------------------------- */

// Créneaux encore à venir, avec le nombre de places libres et ceux que le client a déjà réservés.
// Le client ne voit jamais les autres réservations (ni numéro de chambre, ni qui a réservé).
route('guest-bookings', ['GET'], 'r/{code}/bookings', async ({ request, params }) => {
  const { hotel, stayId } = await guestStay(request, params.code);
  if (!has(hotel, 'bookings')) return { facilities: [], days: [] };
  const { facilities, days, now } = await planning(hotel.rowKey);
  return {
    facilities,
    days: days.map(({ date, bookings }) => ({
      date,
      mine: bookings.filter((b) => b.stayId === stayId).map(publicBooking),
      slots: Object.fromEntries(
        facilities.map((f) => [
          f.id,
          slotsOf(f)
            .filter((s) => date !== now.date || s > now.min)
            .map((s) => {
              const start = toHHMM(s);
              const taken = bookings.filter((b) => b.facilityId === f.id && b.start === start).length;
              return { start, end: toHHMM(s + f.slotMin), free: Math.max(0, f.capacity - taken) };
            }),
        ]),
      ),
    })),
  };
});

route('guest-bookings-create', ['POST'], 'r/{code}/bookings', async ({ request, context, params, body }) => {
  const { room, hotel, stayId } = await guestStay(request, params.code);
  if (!has(hotel, 'bookings')) throw new HttpError(409, 'feature_off');
  const booking = await book({ hotel, room, stayId, body, by: 'guest', log: context.log });
  return { booking };
});

// Le client annule une de ses réservations, tant que le créneau n'a pas commencé.
route('guest-bookings-delete', ['DELETE'], 'r/{code}/bookings/{date}/{id}', async ({ request, context, params }) => {
  const { hotel, stayId } = await guestStay(request, params.code);
  const b = await get('bookings', dayKey(hotel.rowKey, params.date), params.id);
  if (!b || b.stayId !== stayId) throw new HttpError(404, 'not_found');
  const now = local();
  if (b.date < now.date || (b.date === now.date && toMin(b.start) <= now.min)) throw new HttpError(409, 'slot_past');
  await remove('bookings', b.partitionKey, b.rowKey);
  await publish(hotelGroup(hotel.rowKey), { type: 'booking' }, context.log);
  return { ok: true };
});
