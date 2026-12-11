// Carte simple de l'hôtel : un quadrillage par étage, vu de haut.
// Chaque case peut être une chambre, un couloir, ou un lieu (réception, bain, restaurant, ascenseur…).
// La carte est rangée dans la ligne de l'hôtel (champ `plan` de la table `hotels`, en JSON) :
//   { floors: [{ id, name, cols, rows, cells: [{ x, y, t, r?, label? }] }] }
//   t = 'room' (r = roomId), 'hall' (couloir) ou un type de lieu ; label = nom libre pour 'other'.
// Une seule lecture suffit donc pour afficher l'hôtel et sa carte.
import { route, HttpError, str } from '../lib/http.js';
import { list, merge } from '../lib/db.js';
import { requireUser } from '../lib/auth.js';
import { loadHotel, guestStay } from '../lib/model.js';
import { publish, hotelGroup } from '../lib/realtime.js';

export const PLACES = ['front', 'bath', 'restaurant', 'elevator', 'stairs', 'toilet', 'exit', 'shop', 'vending', 'other'];
const MAX_FLOORS = 12;
const MAX_SIDE = 20;
const MAX_JSON = 30000; // une propriété de Table Storage garde au plus 32 000 caractères

const clamp = (v, min, max, def) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};

/**
 * Nettoie une carte envoyée par le navigateur : on ne garde que ce qui est valide.
 * Une case hors du quadrillage, un type inconnu, une chambre d'un autre hôtel ou une chambre posée
 * deux fois sont simplement retirés. On ne fait jamais confiance à ce que le navigateur envoie.
 */
export function cleanPlan(plan, roomIds) {
  const placed = new Set();
  const floors = (Array.isArray(plan?.floors) ? plan.floors : []).slice(0, MAX_FLOORS).map((f, i) => {
    const cols = clamp(f?.cols, 3, MAX_SIDE, 8);
    const rows = clamp(f?.rows, 2, MAX_SIDE, 4);
    const seen = new Set();
    const cells = [];
    for (const c of Array.isArray(f?.cells) ? f.cells : []) {
      const x = clamp(c?.x, -1, MAX_SIDE, -1);
      const y = clamp(c?.y, -1, MAX_SIDE, -1);
      if (x < 0 || y < 0 || x >= cols || y >= rows || seen.has(`${x},${y}`)) continue;
      if (c.t === 'room') {
        if (!roomIds.has(c.r) || placed.has(c.r)) continue;
        placed.add(c.r);
        cells.push({ x, y, t: 'room', r: c.r });
      } else if (c.t === 'hall') {
        cells.push({ x, y, t: 'hall' });
      } else if (PLACES.includes(c.t)) {
        const label = str(c.label, 20);
        cells.push({ x, y, t: c.t, ...(label ? { label } : {}) });
      } else continue;
      seen.add(`${x},${y}`);
    }
    return { id: str(f?.id, 20) || `f${i}`, name: str(f?.name, 20) || String(i + 1), cols, rows, cells };
  });
  const json = JSON.stringify({ floors });
  if (json.length > MAX_JSON) throw new HttpError(413, 'plan_too_big');
  return json;
}

// Le director enregistre toute la carte d'un coup.
route('map-save', ['PUT'], 'hotels/{hotelId}/map', async ({ request, context, params, body }) => {
  const user = await requireUser(request, 'director');
  const hotel = await loadHotel(params.hotelId, user);
  const roomIds = new Set((await list('rooms', hotel.rowKey)).map((r) => r.rowKey));
  const plan = cleanPlan(body.plan, roomIds);
  await merge('hotels', { partitionKey: 'hotel', rowKey: hotel.rowKey, plan });
  await publish(hotelGroup(hotel.rowKey), { type: 'room' }, context.log);
  return { plan: JSON.parse(plan) };
});

// Carte pour le client : les lieux, les numéros de chambre et la sienne, sans l'état des chambres
// (le client ne doit pas savoir quelles chambres sont occupées).
route('guest-map', ['GET'], 'r/{code}/map', async ({ request, params }) => {
  const { room, hotel } = await guestStay(request, params.code);
  const plan = hotel.plan ? JSON.parse(hotel.plan) : { floors: [] };
  const numbers = new Map((await list('rooms', hotel.rowKey)).map((r) => [r.rowKey, r.number]));
  const floors = plan.floors.map((f) => ({
    ...f,
    cells: f.cells.map((c) => (c.t === 'room' ? { x: c.x, y: c.y, t: 'room', n: numbers.get(c.r) || '', mine: c.r === room.rowKey } : c)),
  }));
  return { floors };
});
