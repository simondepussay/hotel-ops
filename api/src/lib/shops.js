// Commerces voisins qui offrent un coupon aux clients (lieux du modèle « 周辺観光 »).
// Table `shops` : PartitionKey 'shop' (pour retrouver un commerce par son lien sans connaître l'hôtel),
// RowKey = shopId. Champs : hotelId, name, pin (4 chiffres, en clair : l'hôtel le donne au commerçant
// et la page du commerçant l'affiche), key (secret du lien de la page commerçant).
// Le lieu (dans hotelinfo.places) garde seulement shopId ; le code PIN n'est jamais envoyé aux clients.
import { randomBytes } from 'node:crypto';
import { get, put, merge, listWhere } from './db.js';
import { HttpError } from './http.js';

export const newShopKey = () => randomBytes(18).toString('base64url');

// '' (pas de validation) ou 4 chiffres.
export function readPin(raw) {
  const pin = String(raw ?? '').trim();
  if (pin && !/^\d{4}$/.test(pin)) throw new HttpError(400, 'bad_pin_format');
  return pin;
}

export async function getShop(shopId) {
  return shopId ? get('shops', 'shop', shopId) : null;
}

/**
 * Après l'enregistrement des lieux : crée ou met à jour le commerce de chaque lieu qui a un coupon.
 * `p.shopPin` (transitoire, pas enregistré dans le lieu) : undefined = inchangé, '' = validation désactivée.
 * Un commerce d'un autre hôtel n'est jamais repris (shopId recopié par erreur ou volontairement).
 */
export async function syncShops(hotelId, places) {
  for (const p of places) {
    const pin = p.shopPin;
    delete p.shopPin;
    let shop = await getShop(p.shopId);
    if (shop && shop.hotelId !== hotelId) shop = null;
    if (!p.coupon) {
      if (!shop) delete p.shopId;
      continue;
    }
    if (!shop) {
      if (!pin) {
        delete p.shopId;
        continue;
      }
      const shopId = 's' + randomBytes(6).toString('hex');
      await put('shops', { partitionKey: 'shop', rowKey: shopId, hotelId, name: p.name, pin, key: newShopKey(), createdAt: new Date().toISOString() });
      p.shopId = shopId;
      continue;
    }
    p.shopId = shop.rowKey;
    const patch = { partitionKey: 'shop', rowKey: shop.rowKey, name: p.name };
    if (pin !== undefined) patch.pin = pin;
    await merge('shops', patch);
  }
  return places;
}

// Commerces d'un hôtel (peu nombreux : un par lieu avec coupon).
export async function listShops(hotelId) {
  return listWhere('shops', 'shop', 'hotelId', hotelId);
}
