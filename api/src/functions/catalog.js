// Catalogue de l'hôtel (boissons, snacks, souvenirs, services payants) et commandes « ajoutées à la note ».
// Pas de paiement en ligne : la commande devient une demande « order » (même alerte, même suivi que les
// autres demandes), avec ses lignes et son total figés au moment de la commande. La réception voit la note
// du séjour sur la page de la chambre et l'encaisse au départ, comme un minibar.
import { has } from '../lib/features.js';
import { route, need, str, HttpError } from '../lib/http.js';
import { list, get, insert, merge, remove, newId, recentKey } from '../lib/db.js';
import { requireUser, requireRight } from '../lib/auth.js';
import { loadHotel, guestStay, roomByCode } from '../lib/model.js';
import { currentUser, canAccessHotel } from '../lib/auth.js';
import { translate, staffLangsOf, glossaryOf } from '../lib/translate.js';
import { publish, hotelGroup, stayGroup, guestsGroup } from '../lib/realtime.js';
import { pushToHotel, pushText, inLang } from '../lib/push.js';
import { translateInfo } from './info.js';
import { GUEST_LANGS, publicRequest } from './guest.js';

const MAX_PRODUCTS = 40;
const MAX_LINES = 10;
const MAX_QTY = 10;
const MAX_PRICE = 1_000_000;
export const PRODUCT_ICONS = ['cup', 'utensils', 'bottle', 'shop', 'sparkle', 'bath', 'star'];

function publicProduct(p) {
  return {
    id: p.rowKey,
    name: p.name,
    text: p.text || '',
    price: p.price,
    icon: p.icon || 'shop',
    active: p.active !== false,
    order: p.order ?? 0,
    lang: p.lang || null,
    tr: p.tr ? JSON.parse(p.tr) : {},
  };
}
const byOrder = (a, b) => a.order - b.order || a.name.localeCompare(b.name);

function readProduct(body, current = {}) {
  const name = body.name !== undefined ? str(need(body.name), 60) : current.name;
  if (!name) throw new HttpError(400, 'bad_request');
  const text = body.text !== undefined ? str(body.text, 200) : current.text || '';
  const price = body.price !== undefined ? Number(body.price) : current.price;
  if (!Number.isInteger(price) || price < 0 || price > MAX_PRICE) throw new HttpError(400, 'bad_price');
  const icon = PRODUCT_ICONS.includes(body.icon) ? body.icon : current.icon || 'shop';
  const active = body.active !== undefined ? !!body.active : current.active !== false;
  return { name, text, price, icon, active };
}

const signal = (hotelId, log) => Promise.all([publish(hotelGroup(hotelId), { type: 'catalog' }, log), publish(guestsGroup(hotelId), { type: 'catalog' }, log)]);

/* ------------------------------ Staff ------------------------------ */

route('products-list', ['GET'], 'hotels/{hotelId}/products', async ({ request, params }) => {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  requireRight(user, 'requests');
  return { products: (await list('products', hotel.rowKey)).map(publicProduct).sort(byOrder), max: MAX_PRODUCTS };
});

route('products-create', ['POST'], 'hotels/{hotelId}/products', async ({ request, context, params, body }) => {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  requireRight(user, 'manage');
  const existing = await list('products', hotel.rowKey);
  if (existing.length >= MAX_PRODUCTS) throw new HttpError(400, 'too_many_products');
  const fields = readProduct(body);
  const { lang, tr } = await translateInfo(fields.name, fields.text, context.log, glossaryOf(hotel));
  const item = {
    partitionKey: hotel.rowKey,
    rowKey: newId('p'),
    ...fields,
    lang: lang || '',
    tr: JSON.stringify(tr),
    order: existing.reduce((m, e) => Math.max(m, e.order ?? 0), 0) + 1,
  };
  await insert('products', item);
  await signal(hotel.rowKey, context.log);
  return { product: publicProduct(item) };
});

// Modifier un produit (prix, disponibilité…). Les commandes déjà passées gardent leur prix.
route('products-update', ['PATCH'], 'hotels/{hotelId}/products/{id}', async ({ request, context, params, body }) => {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  requireRight(user, 'manage');
  const current = await get('products', hotel.rowKey, params.id);
  if (!current) throw new HttpError(404, 'not_found');
  const fields = readProduct(body, current);
  const patch = { partitionKey: hotel.rowKey, rowKey: current.rowKey, ...fields };
  if (body.order !== undefined && Number.isFinite(Number(body.order))) patch.order = Number(body.order);
  if (fields.name !== current.name || fields.text !== (current.text || '')) {
    const { lang, tr } = await translateInfo(fields.name, fields.text, context.log, glossaryOf(hotel));
    patch.lang = lang || '';
    patch.tr = JSON.stringify(tr);
  }
  await merge('products', patch);
  await signal(hotel.rowKey, context.log);
  return { product: publicProduct({ ...current, ...patch }) };
});

route('products-delete', ['DELETE'], 'hotels/{hotelId}/products/{id}', async ({ request, context, params }) => {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  requireRight(user, 'manage');
  await remove('products', hotel.rowKey, params.id);
  await signal(hotel.rowKey, context.log);
  return { ok: true };
});

/* ------------------------------ Client ------------------------------ */

route('guest-products', ['GET'], 'r/{code}/products', async ({ request, params }) => {
  const { hotel } = await guestStay(request, params.code);
  if (!has(hotel, 'shop')) return { products: [] };
  const products = (await list('products', hotel.rowKey)).map(publicProduct).filter((p) => p.active).sort(byOrder);
  return { products };
});

route('guest-order', ['POST'], 'r/{code}/orders', async ({ request, context, params, body }) => {
  const { room, hotel, stayId } = await guestStay(request, params.code);
  if (!has(hotel, 'shop')) throw new HttpError(409, 'feature_off');
  const wanted = Array.isArray(body.items) ? body.items.slice(0, MAX_LINES) : [];
  const products = new Map((await list('products', hotel.rowKey)).map((p) => [p.rowKey, p]));
  const items = [];
  for (const w of wanted) {
    const p = products.get(String(w?.id));
    const qty = Number(w?.qty);
    if (!p || p.active === false) throw new HttpError(409, 'product_unavailable');
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) throw new HttpError(400, 'bad_request');
    const same = items.find((i) => i.id === p.rowKey);
    if (same) same.qty = Math.min(MAX_QTY, same.qty + qty);
    else items.push({ id: p.rowKey, name: p.name, price: p.price, qty });
  }
  if (!items.length) throw new HttpError(400, 'bad_request');
  const total = items.reduce((s, i) => s + i.price * i.qty, 0);
  const text = str(body.text, 300);
  const lang = GUEST_LANGS.includes(body.lang) ? body.lang : '';
  const { from, tr } = text ? await translate(text, staffLangsOf(hotel), { log: context.log, glossary: glossaryOf(hotel) }) : { from: null, tr: {} };
  const req = {
    partitionKey: hotel.rowKey,
    rowKey: recentKey(),
    roomId: room.rowKey,
    roomNumber: room.number,
    stayId,
    kind: 'order',
    items: JSON.stringify(items),
    total,
    text,
    lang: from || lang,
    tr: JSON.stringify(tr),
    status: 'open',
    at: new Date().toISOString(),
  };
  await insert('requests', req);
  await publish(hotelGroup(hotel.rowKey), { type: 'request', new: true, roomId: room.rowKey, roomNumber: room.number, kind: 'order' }, context.log);
  await publish(stayGroup(stayId), { type: 'request' }, context.log);
  await pushToHotel(
    hotel.rowKey,
    'requests',
    (l) => ({
      title: `${pushText(l).room(room.number)} · ${pushText(l).kinds.order}`,
      body: [items.map((i) => `${i.name} ×${i.qty}`).join(', '), `¥${total.toLocaleString('ja-JP')}`, text ? inLang(l, text, from, tr) : ''].filter(Boolean).join(' · ').slice(0, 180),
      url: `/r/${String(params.code).toUpperCase()}`,
      tag: `request-${req.rowKey}`,
    }),
    { log: context.log },
  );
  return { request: publicRequest(req) };
});

/* ------------------------- Note du séjour ------------------------- */

// Note du séjour en cours : commandes non annulées et total. Pour le client du séjour et pour la réception.
route('stay-bill', ['GET'], 'r/{code}/bill', async ({ request, params }) => {
  const user = await currentUser(request);
  let hotel, stayId;
  if (user) {
    const r = await roomByCode(params.code);
    if (!canAccessHotel(user, r.hotel)) throw new HttpError(403, 'forbidden');
    requireRight(user, 'requests');
    hotel = r.hotel;
    stayId = r.room.stayId;
    if (!stayId) return { orders: [], total: 0 };
  } else {
    ({ hotel, stayId } = await guestStay(request, params.code));
  }
  const orders = (await list('requests', hotel.rowKey, { limit: 500 }))
    .filter((r) => r.stayId === stayId && r.kind === 'order' && r.status !== 'cancelled')
    .map(publicRequest)
    .sort((a, b) => a.at.localeCompare(b.at));
  return { orders, total: orders.reduce((s, o) => s + (o.total || 0), 0) };
});
