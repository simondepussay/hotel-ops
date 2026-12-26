// Abonnement d'un navigateur du staff aux notifications push (voir lib/push.js).
import { route, HttpError } from '../lib/http.js';
import { requireUser } from '../lib/auth.js';
import { loadHotel } from '../lib/model.js';
import { pushPublicKey, saveSubscription, removeSubscription } from '../lib/push.js';

// Clé publique VAPID, dont le navigateur a besoin pour s'abonner. null si le push n'est pas configuré.
route('push-key', ['GET'], 'push/key', async ({ request }) => {
  await requireUser(request);
  return { key: pushPublicKey() };
});

route('push-subscribe', ['POST'], 'hotels/{hotelId}/push', async ({ request, params, body }) => {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  if (!pushPublicKey()) throw new HttpError(503, 'push_unavailable');
  if (!(await saveSubscription(hotel.rowKey, user, body.subscription, body.lang))) throw new HttpError(400, 'bad_request');
  return { ok: true };
});

// POST (et non DELETE) : l'adresse de l'abonnement passe dans le corps de la requête.
route('push-unsubscribe', ['POST'], 'hotels/{hotelId}/push/remove', async ({ request, params, body }) => {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  if (body?.endpoint) await removeSubscription(hotel.rowKey, String(body.endpoint));
  return { ok: true };
});
