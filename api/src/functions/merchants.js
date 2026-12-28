// Coupons validés par le commerçant, et page du commerçant.
// - Le client montre le coupon ; le commerçant tape son code PIN (4 chiffres) sur le téléphone du client :
//   le coupon devient « utilisé », une seule fois par séjour (table `couponuses`, RowKey shopId|stayId).
//   5 essais faux par jour et par séjour au plus (table `couponfails`).
// - Page du commerçant (/m/{shopId}.{secret}, sans compte) : son coupon, son code PIN, combien de clients
//   l'ont ouvert et utilisé. Aucune donnée sur les clients à part la langue et l'heure.
// Hotel Ops ne touche jamais l'argent : le client paie le commerçant comme d'habitude.
import { timingSafeEqual } from 'node:crypto';
import { route, need, str, HttpError } from '../lib/http.js';
import { get, put, merge, insert, list } from '../lib/db.js';
import { requireUser, requireRight } from '../lib/auth.js';
import { loadHotel, guestStay } from '../lib/model.js';
import { local } from '../lib/time.js';
import { getShop, newShopKey } from '../lib/shops.js';

const MAX_FAILS = 5;

// Le lieu (et son commerce) désigné par { info, i } dans les infos de l'hôtel.
async function couponPlace(hotelId, body) {
  const info = await get('hotelinfo', hotelId, str(need(body.info), 40));
  const place = info?.places ? JSON.parse(info.places)[Number(body.i)] : null;
  if (!place?.coupon) throw new HttpError(404, 'not_found');
  if (place.couponUntil && place.couponUntil < local().date) throw new HttpError(410, 'coupon_expired');
  const shop = await getShop(place.shopId);
  if (!shop?.pin || shop.hotelId !== hotelId) throw new HttpError(409, 'no_validation');
  return { info, place, shop };
}

const samePin = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

route('guest-coupon-use', ['POST'], 'r/{code}/coupon-use', async ({ request, params, body }) => {
  const { room, hotel, stayId } = await guestStay(request, params.code);
  const { info, place, shop } = await couponPlace(hotel.rowKey, body);
  const useKey = `${shop.rowKey}|${stayId}`;
  const used = await get('couponuses', hotel.rowKey, useKey);
  if (used) throw new HttpError(409, 'already_used', { usedAt: used.at });
  const date = local().date;
  const failKey = `${date}|${shop.rowKey}|${stayId}`;
  const fails = await get('couponfails', hotel.rowKey, failKey);
  if ((fails?.n || 0) >= MAX_FAILS) throw new HttpError(429, 'too_many_attempts');
  if (!samePin(String(body.pin ?? ''), shop.pin)) {
    await put('couponfails', { partitionKey: hotel.rowKey, rowKey: failKey, n: (fails?.n || 0) + 1 });
    throw new HttpError(400, 'bad_pin', { left: MAX_FAILS - (fails?.n || 0) - 1 });
  }
  const at = new Date().toISOString();
  await insert('couponuses', { partitionKey: hotel.rowKey, rowKey: useKey, shopId: shop.rowKey, stayId, date, at, info: info.rowKey, name: place.name, lang: room.guestLang || '' });
  return { usedAt: at };
});

// Page du commerçant. Le lien contient l'identifiant du commerce et son secret.
route('merchant-get', ['GET'], 'm/{key}', async ({ params }) => {
  const [shopId, secret = ''] = String(params.key).split('.');
  const shop = await getShop(/^s[0-9a-f]{12}$/.test(shopId) ? shopId : null);
  if (!shop || !shop.key || !samePin(secret, shop.key)) throw new HttpError(404, 'not_found');
  const hotel = await get('hotels', 'hotel', shop.hotelId);
  const infos = await list('hotelinfo', shop.hotelId);
  const place = infos.flatMap((i) => (i.places ? JSON.parse(i.places) : [])).find((p) => p.shopId === shop.rowKey) || null;
  const today = local().date;
  const since = local(Date.now() - 30 * 864e5).date;
  const views = (await list('couponviews', shop.hotelId)).filter((v) => v.date >= since && (v.shopId === shop.rowKey || (!v.shopId && v.name === shop.name)));
  const uses = (await list('couponuses', shop.hotelId)).filter((u) => u.shopId === shop.rowKey).sort((a, b) => (a.at < b.at ? 1 : -1));
  const byDay = {};
  for (let d = 13; d >= 0; d--) byDay[local(Date.now() - d * 864e5).date] = 0;
  for (const u of uses) if (u.date in byDay) byDay[u.date]++;
  return {
    hotel: hotel?.name || '',
    shop: { name: shop.name, pin: shop.pin || '' },
    coupon: place ? { text: place.coupon || '', until: place.couponUntil || '', expired: !!(place.couponUntil && place.couponUntil < today) } : null,
    days: 30,
    views: views.length,
    used: uses.filter((u) => u.date >= since).length,
    usedTotal: uses.length,
    byDay: Object.entries(byDay).map(([date, n]) => ({ date, n })),
    recent: uses.slice(0, 20).map((u) => ({ at: u.at, lang: u.lang || '' })),
  };
});

// Nouveau lien pour la page du commerçant (l'ancien ne marche plus), par exemple après un changement d'équipe.
route('shop-rotate', ['POST'], 'hotels/{hotelId}/shops/{shopId}/rotate', async ({ request, params }) => {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  requireRight(user, 'manage');
  const shop = await getShop(params.shopId);
  if (!shop || shop.hotelId !== hotel.rowKey) throw new HttpError(404, 'not_found');
  const key = newShopKey();
  await merge('shops', { partitionKey: 'shop', rowKey: shop.rowKey, key });
  return { key: `${shop.rowKey}.${key}` };
});
