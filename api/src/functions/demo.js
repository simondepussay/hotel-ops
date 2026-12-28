// Démo en ligne : /demo/{clé} crée un petit hôtel fictif pour la personne qui ouvre le lien.
// - Réglage DEMO_KEY (long et secret) : sans lui, la démo n'existe pas (404). Changer la clé coupe les anciens liens.
// - Chaque visite a son propre hôtel et son propre compte : pas de mot de passe partagé, personne ne voit les essais d'un autre.
// - Limites : MAX_PER_DAY hôtels par jour, DEMO_WRITES écritures par hôtel (lib/demo.js), pas d'IA.
// - Un hôtel de démo n'est plus accessible après HOURS heures ; ses données sont effacées à la visite suivante.
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { route, HttpError } from '../lib/http.js';
import { get, put, insert, list, listWhere, remove, newId, recentKey } from '../lib/db.js';
import { makeToken, hashPassword } from '../lib/auth.js';
import { deletePrefix } from '../lib/photos.js';
import { local } from '../lib/time.js';
import { translationEnabled } from '../lib/translate.js';
import { translateInfo } from './info.js';

const HOURS = 24;
const MAX_PER_DAY = 40;
const INFOS = [
  { icon: 'wifi', title: 'Wi-Fi', text: 'ネットワーク名：DEMO-GUEST\nパスワード：demo2027' },
  { icon: 'utensils', title: '朝食', text: '7:00〜9:30、1階のレストランでご用意しています。' },
  { icon: 'bath', title: '大浴場', text: '15:00〜24:00、翌朝6:00〜9:00にご利用いただけます。タオルはお部屋からお持ちください。' },
  { icon: 'door', title: 'チェックアウト', text: '10:00までにフロントへお越しください。' },
];
const ROOMS = [['101', 'todo'], ['102', 'done'], ['103', 'cleaning'], ['201', 'done'], ['202', 'todo'], ['203', 'done']];
const GUEST_ROOM = '201';

function checkKey(key) {
  const want = process.env.DEMO_KEY || '';
  const a = Buffer.from(String(key || ''));
  const b = Buffer.from(want);
  if (want.length < 16 || a.length !== b.length || !timingSafeEqual(a, b)) throw new HttpError(404, 'not_found');
}

// Les infos de la démo sont toujours les mêmes : traduites une fois, puis gardées.
async function demoInfos(log) {
  const text = JSON.stringify(INFOS);
  const saved = await get('demo', 'cache', 'infos');
  if (saved?.source === text) return JSON.parse(saved.items);
  const items = [];
  for (const i of INFOS) {
    const { lang, tr } = await translateInfo(i.title, i.text, log);
    items.push({ ...i, lang: lang || 'ja', tr });
  }
  const complete = translationEnabled() && items.every((i) => Object.keys(i.tr).length >= 9);
  if (complete) await put('demo', { partitionKey: 'cache', rowKey: 'infos', source: text, items: JSON.stringify(items) });
  return items;
}

/** Efface un hôtel de démo et tout ce qui s'y rattache. Refuse tout hôtel qui n'est pas une démo. */
export async function deleteDemo(hotelId) {
  const hotel = await get('hotels', 'hotel', hotelId);
  if (!hotel?.demoUntil) return false;
  const wipe = async (table, pk) => {
    for (const e of await list(table, pk)) await remove(table, e.partitionKey, e.rowKey);
  };
  for (const r of await list('rooms', hotelId)) {
    await wipe('events', r.rowKey);
    if (r.stayId) await wipe('messages', r.stayId);
    await remove('roomcodes', 'code', r.code);
  }
  const start = Date.parse(hotel.createdAt);
  for (let d = 0; d <= 3; d++) await wipe('bookings', `${hotelId}_${local(start + d * 864e5).date}`);
  for (const t of ['rooms', 'requests', 'hotelinfo', 'facilities', 'lostfound', 'repairs', 'cleanings', 'products', 'arrivals', 'surveys', 'couponviews', 'couponuses', 'couponfails', 'pushsubs']) await wipe(t, hotelId);
  for (const s of await listWhere('shops', 'shop', 'hotelId', hotelId)) await remove('shops', s.partitionKey, s.rowKey);
  for (const u of await listWhere('users', 'user', 'hotelId', hotelId)) await remove('users', u.partitionKey, u.rowKey);
  await deletePrefix(`${hotelId}/`);
  await remove('users', 'user', hotel.ownerId);
  await remove('hotels', 'hotel', hotelId); // en dernier : si une étape échoue, on réessaiera
  return true;
}

route('demo-start', ['POST'], 'demo/{key}', async ({ params, context }) => {
  checkKey(params.key);
  const today = local().date;
  // Une ligne par démo créée, rangée par jour d'expiration, pour compter et pour effacer.
  const made = await list('demo', 'hotel');
  const now = Date.now();
  if (made.filter((d) => d.day === today).length >= MAX_PER_DAY) throw new HttpError(429, 'demo_full');
  for (const old of made.filter((d) => d.until < now).slice(0, 3)) {
    try {
      await deleteDemo(old.rowKey);
      await remove('demo', 'hotel', old.rowKey);
    } catch (e) {
      context.log(`démo non effacée : ${e.message}`);
    }
  }

  const infos = await demoInfos(context.log);
  const hotelId = newId('hdemo');
  const until = now + HOURS * 3600e3;
  const createdAt = new Date(now).toISOString();
  const username = `demo.${randomBytes(8).toString('hex')}`;
  await insert('demo', { partitionKey: 'hotel', rowKey: hotelId, day: today, until });
  await insert('users', {
    partitionKey: 'user', rowKey: username, name: 'デモ', role: 'director', demo: true, demoUntil: until, writes: 0,
    hash: hashPassword(randomBytes(24).toString('hex')), // personne ne connaît ce mot de passe : on entre par le lien
    createdAt,
  });
  await insert('hotels', { partitionKey: 'hotel', rowKey: hotelId, name: 'デモ旅館', ownerId: username, timingMode: false, features: '[]', demoUntil: until, writes: 0, createdAt });

  let guest;
  for (const [number, status] of ROOMS) {
    const roomId = newId('r');
    const code = randomBytes(8).toString('hex').toUpperCase();
    const stay = number === GUEST_ROOM ? { stayId: newId('s'), stayPin: String(randomInt(10000)).padStart(4, '0'), stayStartedAt: createdAt, chatUnread: 0 } : {};
    await insert('roomcodes', { partitionKey: 'code', rowKey: code, hotelId, roomId });
    await insert('rooms', {
      partitionKey: hotelId, rowKey: roomId, number, floor: number[0], code, status, createdAt, ...stay,
      ...(status === 'done' ? { lastCleanedAt: createdAt, lastCleanedBy: '佐藤' } : {}),
      ...(status === 'cleaning' ? { cleaningStartedAt: createdAt, cleaningBy: username } : {}),
    });
    if (stay.stayId) guest = { code, pin: stay.stayPin, number };
  }
  for (const [n, i] of infos.entries()) {
    await insert('hotelinfo', { partitionKey: hotelId, rowKey: newId('i'), icon: i.icon, title: i.title, text: i.text, lang: i.lang, tr: JSON.stringify(i.tr), places: '[]', qa: '[]', order: n + 1, updatedAt: createdAt });
  }
  await insert('requests', {
    partitionKey: hotelId, rowKey: recentKey(), roomId: 'demo', roomNumber: '102', stayId: 'demo', kind: 'towels', status: 'open', at: createdAt, photo: '',
    text: 'Could we have two more towels, please?', lang: 'en',
    tr: JSON.stringify({ ja: 'タオルをあと2枚いただけますか？', fr: 'Pourrions-nous avoir deux serviettes de plus ?' }),
  });
  return {
    token: makeToken({ sub: username, role: 'director', hotelId: null, name: 'デモ', pv: 0 }, HOURS / 24),
    user: { username, name: 'デモ', role: 'director', job: null, hotelId: null },
    hotelId, guest, hours: HOURS,
  };
});
