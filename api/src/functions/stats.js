// Statistiques de ménage pour le director : chambres faites par jour, temps moyen par employé et par chambre.
// Les données viennent de la table `cleanings`, remplie à chaque « chambre faite ».
import { route } from '../lib/http.js';
import { list } from '../lib/db.js';
import { requireUser, requireRight } from '../lib/auth.js';
import { loadHotel } from '../lib/model.js';

// Un chrono de plus de 3 h veut presque toujours dire qu'on a oublié de scanner la fin :
// il compte comme chambre faite, mais pas dans les moyennes.
const MAX_SEC = 3 * 3600;
const TIME_ZONE = 'Asia/Tokyo'; // marché visé ; à rendre réglable par hôtel plus tard

const dayKey = (iso) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: TIME_ZONE }); // AAAA-MM-JJ
const average = (xs) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
const usable = (c) => typeof c.durationSec === 'number' && c.durationSec > 0 && c.durationSec <= MAX_SEC;

route('hotel-stats', ['GET'], 'hotels/{hotelId}/stats', async ({ request, params }) => {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  requireRight(user, 'manage');
  const days = [7, 30, 90].includes(Number(request.query.get('days'))) ? Number(request.query.get('days')) : 30;
  const since = new Date(Date.now() - days * 864e5).toISOString();

  // Une seule partition par hôtel : une requête, puis on garde la période demandée.
  const all = await list('cleanings', hotel.rowKey, { limit: 20000 });
  const items = all.filter((c) => c.at >= since);
  const timed = items.filter(usable);

  const group = (keyOf) => {
    const map = new Map();
    for (const c of items) {
      const k = keyOf(c);
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(c);
    }
    return map;
  };

  const byStaff = [...group((c) => c.by)].map(([, cs]) => ({
    name: cs[0].byName,
    count: cs.length,
    timed: cs.filter(usable).length,
    avgSec: average(cs.filter(usable).map((c) => c.durationSec)),
    easy: cs.filter((c) => c.difficulty === 'easy').length,
    normal: cs.filter((c) => c.difficulty === 'normal').length,
    hard: cs.filter((c) => c.difficulty === 'hard').length,
  }));
  byStaff.sort((a, b) => b.count - a.count);

  const byRoom = [...group((c) => c.roomId)].map(([, cs]) => ({
    number: cs[0].roomNumber,
    count: cs.length,
    avgSec: average(cs.filter(usable).map((c) => c.durationSec)),
    hard: cs.filter((c) => c.difficulty === 'hard').length,
  }));
  byRoom.sort((a, b) => (b.avgSec ?? -1) - (a.avgSec ?? -1));

  // Une case par jour de la période, même les jours sans ménage.
  const counts = new Map();
  for (const c of items) counts.set(dayKey(c.at), (counts.get(dayKey(c.at)) || 0) + 1);
  const byDay = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = dayKey(new Date(Date.now() - i * 864e5).toISOString());
    byDay.push({ date: d, count: counts.get(d) || 0 });
  }

  return {
    days,
    total: items.length,
    timedCount: timed.length,
    avgSec: average(timed.map((c) => c.durationSec)),
    byStaff,
    byRoom,
    byDay,
  };
});
