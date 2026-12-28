import { readAi, aiAvailable } from './ai.js';
import { extraStaffLangs } from './translate.js';
import { readCrowd, guestCrowd } from './crowd.js';
import { featuresOf, has } from './features.js';
// Fonctions partagées entre les routes : chargement et forme publique des objets.
import { get } from './db.js';
import { canAccessHotel, readToken, can } from './auth.js';
import { HttpError } from './http.js';
import { demoGuard } from './demo.js';

export async function loadHotel(hotelId, user) {
  const hotel = await get('hotels', 'hotel', hotelId);
  if (!hotel) throw new HttpError(404, 'hotel_not_found');
  if (!canAccessHotel(user, hotel)) throw new HttpError(403, 'forbidden');
  return hotel;
}

export function publicHotel(h) {
  return {
    id: h.rowKey,
    name: h.name,
    timingMode: !!h.timingMode,
    inspection: !!h.inspection,
    survey: !!h.survey,
    glossary: h.glossary ? JSON.parse(h.glossary) : [],
    staffLangs: extraStaffLangs(h),
    features: featuresOf(h),
    crowd: has(h, 'crowd') ? readCrowd(h) : [],
    plan: h.plan ? JSON.parse(h.plan) : null,
    phone: h.phone || '',
    extension: h.extension || '',
    alert: publicAlert(h),
    ai: { ...readAi(h), available: aiAvailable() },
  };
}

// Annonce d'urgence en cours (voir functions/alerts.js), ou null.
export function publicAlert(h) {
  if (!h.alert) return null;
  try {
    const a = JSON.parse(h.alert);
    return { id: a.id, kind: a.kind, text: a.text || '', lang: a.lang || null, tr: a.tr || {}, at: a.at, by: a.by || '' };
  } catch {
    return null;
  }
}

// Ce que le client voit de l'hôtel avant et après le code séjour : le nom, de quoi appeler la
// réception, et l'annonce d'urgence en cours.
export function guestHotel(h) {
  const alert = publicAlert(h);
  if (alert) delete alert.by; // le nom de l'employé ne regarde pas le client
  return { name: h.name, phone: h.phone || '', extension: h.extension || '', alert, crowd: has(h, 'crowd') ? guestCrowd(h) : [], game: has(h, 'game') };
}

// Numéro de la réception : chiffres, espaces, tirets, parenthèses, « + » au début.
// Numéro interne (depuis le téléphone de la chambre) : chiffres, « * » ou « # ».
export function cleanPhone(v) {
  const s = String(v ?? '').trim().slice(0, 24);
  return /^\+?[0-9][0-9\s\-()]*$/.test(s) ? s : '';
}
export function cleanExtension(v) {
  const s = String(v ?? '').trim().slice(0, 8);
  return /^[0-9*#]+$/.test(s) ? s : '';
}

// Statuts possibles d'une chambre : todo (à faire), cleaning (en cours), done (faite).
// `inspection` : '' (pas de contrôle), 'pending' (faite, à contrôler) ou 'ok' (contrôlée).
// `redoNote` : raison d'un contrôle « à refaire », montrée jusqu'au ménage suivant.
// Avec `user` : le code séjour n'est envoyé qu'à ceux qui ont le droit « front » (arrivée / départ).
export function publicRoom(r, user) {
  return {
    id: r.rowKey,
    number: r.number,
    floor: r.floor ?? null,
    code: r.code,
    status: r.status || 'todo',
    inspection: r.status === 'done' ? r.inspection || '' : '',
    redoNote: r.status !== 'done' ? r.redoNote || '' : '',
    outOfService: !!r.outOfService, // panne en cours qui rend la chambre inutilisable (functions/repairs.js)
    lastCleanedAt: r.lastCleanedAt || null,
    lastCleanedBy: r.lastCleanedBy || null,
    cleaningStartedAt: r.cleaningStartedAt || null,
    cleaningBy: r.cleaningBy || null,
    occupied: !!r.stayId,
    stayPin: !user || can(user, 'front') ? r.stayPin || null : null,
    stayStartedAt: r.stayStartedAt || null,
    guestLang: r.guestLang || null,
    chatUnread: r.stayId && (!user || can(user, 'front')) ? r.chatUnread || 0 : 0,
  };
}

// Retrouve la chambre depuis le code imprimé dans le QR.
export async function roomByCode(code) {
  const link = await get('roomcodes', 'code', String(code || '').toUpperCase());
  if (!link) throw new HttpError(404, 'room_not_found');
  const room = await get('rooms', link.hotelId, link.roomId);
  if (!room) throw new HttpError(404, 'room_not_found');
  const hotel = await get('hotels', 'hotel', link.hotelId);
  if (!hotel) throw new HttpError(404, 'hotel_not_found');
  return { room, hotel };
}

// Vérifie que le jeton client correspond au séjour en cours de cette chambre.
export async function guestStay(request, code) {
  const p = readToken(request.headers.get('x-guest-token'));
  const { room, hotel } = await roomByCode(code);
  if (!p || p.role !== 'guest' || !room.stayId || p.stayId !== room.stayId || p.roomId !== room.rowKey) {
    throw new HttpError(401, 'stay_expired');
  }
  await demoGuard('hotels', hotel, request.method);
  return { room, hotel, stayId: p.stayId };
}
