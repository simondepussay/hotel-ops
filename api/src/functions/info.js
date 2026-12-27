// Infos de l'hôtel pour les clients (petit-déjeuner, Wi-Fi, bain, départ…).
// Le director les écrit dans sa langue. Elles sont traduites une seule fois, à l'enregistrement,
// dans les 11 langues des clients : le client lit directement la version traduite.
// Table `hotelinfo` : une ligne par info, rangée dans le tiroir de l'hôtel (PartitionKey = hotelId).
import { route, need, str, HttpError } from '../lib/http.js';
import { get, insert, merge, put, list, remove, newId } from '../lib/db.js';
import { requireUser, requireRight, can } from '../lib/auth.js';
import { loadHotel, guestStay } from '../lib/model.js';
import { translate, glossaryOf } from '../lib/translate.js';
import { GUEST_LANGS } from './guest.js';
import { local } from '../lib/time.js';
import { readPin, syncShops, getShop, listShops } from '../lib/shops.js';

export const INFO_ICONS = ['info', 'cup', 'utensils', 'wifi', 'bath', 'clock', 'car', 'phone', 'key', 'bed', 'bell', 'door', 'pin', 'chat'];
const MAX_ITEMS = 40;
const MAX_PLACES = 12;
const MAX_QA = 30;

// Lieux d'une info « 周辺観光 » (alentours) : nom, nom en anglais / rōmaji (facultatif), minutes à pied,
// une phrase, lien de carte. Sans lien, l'app du client ouvre une recherche Google Maps sur le nom.
// Le nom n'est PAS traduit par Translator : il se trompe souvent sur les noms propres (浅草寺 → 仙草寺,
// 湯けむり橋 → « Pont à vapeur »). Le client chinois lit le nom d'origine, les autres le nom en anglais.
function readPlaces(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_PLACES).map((p) => {
    const name = str(need(p?.name), 60);
    const nameEn = str(p?.nameEn ?? '', 60);
    const text = str(p?.text ?? '', 200);
    const m = p?.minutes === '' || p?.minutes == null ? null : Number(p.minutes);
    if (m !== null && !(Number.isInteger(m) && m >= 0 && m <= 300)) throw new HttpError(400, 'bad_minutes');
    const url = String(p?.url ?? '').trim();
    if (url && (!/^https:\/\/[^\s"<>]+$/.test(url) || url.length > 500)) throw new HttpError(400, 'bad_url');
    // Coupon du commerce (facultatif) : le client montre l'écran en boutique. Date de fin facultative.
    const coupon = str(p?.coupon ?? '', 80);
    const couponUntil = coupon ? String(p?.couponUntil ?? '').trim() : '';
    if (couponUntil && !/^\d{4}-\d{2}-\d{2}$/.test(couponUntil)) throw new HttpError(400, 'bad_date');
    // Commerce lié (validation du coupon par son code PIN). shopPin absent = inchangé.
    const shopId = typeof p?.shopId === 'string' && /^s[0-9a-f]{12}$/.test(p.shopId) ? p.shopId : undefined;
    const shopPin = p?.shopPin === undefined ? undefined : readPin(p.shopPin);
    return { name, nameEn, text, minutes: m, url, coupon, couponUntil, shopId, shopPin };
  });
}

// Traduit la phrase et le coupon de chaque lieu (en parallèle). tr = { en: { text, coupon }, … }.
async function translatePlaces(places, log, glossary) {
  return Promise.all(
    places.map(async (p) => {
      const fields = ['text', 'coupon'].filter((k) => p[k]);
      if (!fields.length) return { ...p, lang: null, tr: {} };
      const done = await Promise.all(fields.map((k) => translate(protectCodes(p[k]), GUEST_LANGS, { log, glossary })));
      const from = done[0].from || null;
      const tr = {};
      for (const l of GUEST_LANGS) {
        if (l === from) continue;
        const v = {};
        fields.forEach((k, i) => done[i].tr[l] && (v[k] = done[i].tr[l]));
        if (Object.keys(v).length) tr[l] = v;
      }
      return { ...p, lang: from, tr };
    }),
  );
}
const samePlaces = (a, b) => a.length === b.length && a.every((p, i) => p.text === b[i].text && (p.coupon || '') === (b[i].coupon || ''));

// Questions fréquentes d'une info « よくある質問 » : une question et sa réponse, écrites par l'hôtel.
// Les deux sont traduites dans les langues des clients. L'app s'en sert aussi pour proposer une réponse :
// au client pendant qu'il écrit dans le chat, et au staff quand un message du client y ressemble.
function readQa(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, MAX_QA)
    .map((x) => ({ q: str(x?.q ?? '', 120), a: str(x?.a ?? '', 600) }))
    .filter((x) => x.q && x.a);
}

// Traduit chaque question et sa réponse. On garde les traductions d'une entrée qui n'a pas changé.
// tr = { en: { q, a }, … }. Quelques entrées à la fois : le plan gratuit de Translator répond vite « 429 ».
async function translateQa(qa, old, log, glossary) {
  const kept = new Map((old || []).map((x) => [`${x.q}\n${x.a}`, x]));
  const out = [];
  for (let i = 0; i < qa.length; i += 4) {
    out.push(
      ...(await Promise.all(
        qa.slice(i, i + 4).map(async (x) => {
          const k = kept.get(`${x.q}\n${x.a}`);
          if (k) return { q: x.q, a: x.a, lang: k.lang, tr: k.tr };
          const { lang, tr } = await translateInfo(x.q, x.a, log, glossary);
          return { q: x.q, a: x.a, lang, tr: Object.fromEntries(Object.entries(tr).map(([l, v]) => [l, { q: v.title, a: v.text }])) };
        }),
      )),
    );
  }
  return out;
}

function publicInfo(e) {
  return {
    id: e.rowKey,
    icon: e.icon,
    title: e.title,
    text: e.text || '',
    lang: e.lang || null,
    tr: e.tr ? JSON.parse(e.tr) : {},
    order: e.order ?? 0,
    places: e.places ? JSON.parse(e.places) : [],
    qa: e.qa ? JSON.parse(e.qa) : [],
  };
}

const byOrder = (a, b) => a.order - b.order;

// Les « codes » doivent rester exactement tels quels : nom de réseau, mot de passe, heure, numéro…
// (sans ça, Translator change par exemple HOTEL-GUEST en HOTEL-GÄST en allemand).
// Un mot est un code s'il mélange des chiffres avec des lettres ou des signes (abc12345, 15:00, 03-1234-5678),
// ou s'il est tout en majuscules latines (3 caractères ou plus).
// Un nombre seul (« 45 » dans « 45分 ») n'est pas protégé : Translator le garde déjà, et le bloquer lui ferait
// perdre l'unité qui suit (« 45分 » devenait « 45 » au lieu de « 45 minutes »).
// On entoure chaque code de la balise de dictionnaire de Translator, qui impose sa « traduction » : lui-même.
const CODE = /[A-Za-z0-9][A-Za-z0-9._@#:\/+-]*[A-Za-z0-9]|[0-9]/g;
const isCode = (w) => (/[0-9]/.test(w) && !/^[0-9]+$/.test(w)) || (w.length >= 3 && /[A-Z]/.test(w) && /^[A-Z0-9._@#:\/+-]+$/.test(w));
export function protectCodes(text) {
  return text.replace(CODE, (w) => (isCode(w) ? `<mstrans:dictionary translation="${w}">${w}</mstrans:dictionary>` : w));
}

// Traduit le titre et le texte dans les langues des clients.
// Renvoie { lang, tr } avec tr = { en: { title, text }, fr: { … }, … }.
export async function translateInfo(title, text, log, glossary) {
  const [t, x] = await Promise.all([
    translate(protectCodes(title), GUEST_LANGS, { log, glossary }),
    text ? translate(protectCodes(text), GUEST_LANGS, { log, glossary }) : { from: null, tr: {} },
  ]);
  // La langue du texte est la plus fiable (un titre court comme « Wi-Fi » se détecte mal).
  const lang = x.from || t.from || null;
  const tr = {};
  for (const l of GUEST_LANGS) {
    if (l === lang) continue;
    if (t.tr[l] || x.tr[l]) tr[l] = { title: t.tr[l] || title, text: x.tr[l] || text };
  }
  return { lang, tr };
}

function readFields(body, current = {}) {
  const icon = body.icon !== undefined ? (INFO_ICONS.includes(body.icon) ? body.icon : 'info') : current.icon || 'info';
  const title = body.title !== undefined ? str(need(body.title), 60) : current.title;
  const text = body.text !== undefined ? str(body.text, 1000) : current.text || '';
  if (!title) throw new HttpError(400, 'bad_request');
  const places = body.places !== undefined ? readPlaces(body.places) : null; // null = inchangés
  const qa = body.qa !== undefined ? readQa(body.qa) : null; // null = inchangées
  return { icon, title, text, places, qa };
}

// Staff et director : lecture (le staff s'en sert pour répondre aux clients).
route('info-list', ['GET'], 'hotels/{hotelId}/info', async ({ request, params }) => {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  const items = (await list('hotelinfo', hotel.rowKey)).map(publicInfo).sort(byOrder);
  return { items };
});

route('info-create', ['POST'], 'hotels/{hotelId}/info', async ({ request, context, params, body }) => {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  requireRight(user, 'manage');
  const existing = await list('hotelinfo', hotel.rowKey);
  if (existing.length >= MAX_ITEMS) throw new HttpError(400, 'too_many_items');
  const { places, qa, ...fields } = readFields(body);
  const [{ lang, tr }, placesTr, qaTr] = await Promise.all([
    translateInfo(fields.title, fields.text, context.log, glossaryOf(hotel)),
    translatePlaces(places || [], context.log, glossaryOf(hotel)),
    translateQa(qa || [], [], context.log, glossaryOf(hotel)),
  ]);
  await syncShops(hotel.rowKey, placesTr);
  const item = {
    partitionKey: hotel.rowKey,
    rowKey: newId('i'),
    ...fields,
    places: JSON.stringify(placesTr),
    qa: JSON.stringify(qaTr),
    lang: lang || '',
    tr: JSON.stringify(tr),
    order: existing.reduce((m, e) => Math.max(m, e.order ?? 0), 0) + 1,
    updatedAt: new Date().toISOString(),
  };
  await insert('hotelinfo', item);
  return { item: publicInfo(item) };
});

// Modifier une info. On ne retraduit que si le titre ou le texte a changé.
route('info-update', ['PATCH'], 'hotels/{hotelId}/info/{id}', async ({ request, context, params, body }) => {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  requireRight(user, 'manage');
  const current = await get('hotelinfo', hotel.rowKey, params.id);
  if (!current) throw new HttpError(404, 'not_found');
  const { places, qa, ...fields } = readFields(body, current);
  const patch = { partitionKey: hotel.rowKey, rowKey: current.rowKey, ...fields, updatedAt: new Date().toISOString() };
  if (places) {
    // Lieux : on garde les traductions si les noms et les phrases n'ont pas changé (minutes ou lien seulement).
    const old = current.places ? JSON.parse(current.places) : [];
    const next = samePlaces(places, old) ? places.map((p, i) => ({ ...p, lang: old[i].lang, tr: old[i].tr })) : await translatePlaces(places, context.log, glossaryOf(hotel));
    patch.places = JSON.stringify(await syncShops(hotel.rowKey, next));
  }
  if (qa) patch.qa = JSON.stringify(await translateQa(qa, current.qa ? JSON.parse(current.qa) : [], context.log, glossaryOf(hotel)));
  if (fields.title !== current.title || fields.text !== (current.text || '')) {
    const { lang, tr } = await translateInfo(fields.title, fields.text, context.log, glossaryOf(hotel));
    patch.lang = lang || '';
    patch.tr = JSON.stringify(tr);
  }
  await merge('hotelinfo', patch);
  return { item: publicInfo({ ...current, ...patch }) };
});

route('info-delete', ['DELETE'], 'hotels/{hotelId}/info/{id}', async ({ request, params }) => {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  requireRight(user, 'manage');
  await remove('hotelinfo', hotel.rowKey, params.id);
  return { ok: true };
});

// Nouvel ordre d'affichage : la liste complète des identifiants, du premier au dernier.
route('info-order', ['POST'], 'hotels/{hotelId}/info-order', async ({ request, params, body }) => {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  requireRight(user, 'manage');
  const ids = Array.isArray(body.ids) ? body.ids.map(String) : [];
  const known = new Set((await list('hotelinfo', hotel.rowKey)).map((e) => e.rowKey));
  let n = 0;
  for (const id of ids) {
    if (known.has(id)) await merge('hotelinfo', { partitionKey: hotel.rowKey, rowKey: id, order: ++n });
  }
  return { ok: true };
});

// Client : seulement avec un séjour en cours (certaines infos, comme le Wi-Fi, ne sont pas publiques).
// Les coupons arrivés à leur date de fin ne sont plus montrés.
route('guest-info', ['GET'], 'r/{code}/info', async ({ request, params }) => {
  const { hotel, stayId } = await guestStay(request, params.code);
  const today = local().date;
  const items = (await list('hotelinfo', hotel.rowKey)).map(publicInfo).sort(byOrder);
  for (const it of items) {
    it.places = await Promise.all(
      it.places.map(async ({ shopId, ...p }) => {
        if (!p.coupon || (p.couponUntil && p.couponUntil < today)) return { ...p, coupon: '', couponUntil: '' };
        // Coupon validé par le commerçant : le client sait s'il peut le faire valider et s'il l'a déjà utilisé.
        const shop = await getShop(shopId);
        if (!shop?.pin || shop.hotelId !== hotel.rowKey) return p;
        const use = await get('couponuses', hotel.rowKey, `${shopId}|${stayId}`);
        return { ...p, validate: true, usedAt: use?.at || null };
      }),
    );
  }
  return { items };
});

// Le client a ouvert un coupon : compté une fois par séjour, par coupon et par jour (table `couponviews`).
// Sert à montrer au commerçant combien de clients l'hôtel lui envoie.
route('guest-coupon-view', ['POST'], 'r/{code}/coupon-view', async ({ request, params, body }) => {
  const { hotel, stayId } = await guestStay(request, params.code);
  const info = await get('hotelinfo', hotel.rowKey, str(need(body.info), 40));
  const place = info?.places ? JSON.parse(info.places)[Number(body.i)] : null;
  if (!place?.coupon) throw new HttpError(404, 'not_found');
  const date = local().date;
  await put('couponviews', { partitionKey: hotel.rowKey, rowKey: `${date}|${stayId}|${info.rowKey}|${place.name}`.slice(0, 200), date, info: info.rowKey, name: place.name, shopId: place.shopId || '' });
  return { ok: true };
});

// Staff : nombre de clients qui ont ouvert chaque coupon sur les 30 derniers jours (par nom de commerce).
route('coupon-stats', ['GET'], 'hotels/{hotelId}/coupon-stats', async ({ request, params }) => {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  const since = local(Date.now() - 30 * 864e5).date;
  const counts = {};
  for (const v of await list('couponviews', hotel.rowKey)) if (v.date >= since) counts[`${v.info}|${v.name}`] = (counts[`${v.info}|${v.name}`] || 0) + 1;
  // Coupons utilisés (validés par le code PIN du commerce), par commerce.
  const uses = {};
  for (const u of await list('couponuses', hotel.rowKey)) if (u.date >= since) uses[u.shopId] = (uses[u.shopId] || 0) + 1;
  // Code PIN et lien de la page commerçant : seulement pour qui gère les infos.
  const shops = {};
  if (can(user, 'manage')) for (const sh of await listShops(hotel.rowKey)) shops[sh.rowKey] = { pin: sh.pin || '', key: `${sh.rowKey}.${sh.key}` };
  return { days: 30, counts, uses, shops };
});
