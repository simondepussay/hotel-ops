// Affluence : tout le staff (droit « clean ») déclare l'état d'un lieu partagé d'un bouton.
// Les clients le voient sur leur page, avec l'heure de la dernière mise à jour (voir lib/crowd.js).
import { route, need, HttpError } from '../lib/http.js';
import { merge } from '../lib/db.js';
import { requireUser, requireRight } from '../lib/auth.js';
import { loadHotel } from '../lib/model.js';
import { readCrowd, CROWD_STATUS } from '../lib/crowd.js';
import { hotelGroup, guestsGroup, publish } from '../lib/realtime.js';

export async function announceCrowd(hotelId, log) {
  await Promise.all([publish(hotelGroup(hotelId), { type: 'crowd' }, log), publish(guestsGroup(hotelId), { type: 'crowd' }, log)]);
}

route('crowd-set', ['PUT'], 'hotels/{hotelId}/crowd/{kind}', async ({ request, context, params, body }) => {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  requireRight(user, 'clean');
  const status = need(body.status);
  if (!CROWD_STATUS.includes(status)) throw new HttpError(400, 'bad_request');
  const places = readCrowd(hotel);
  const place = places.find((p) => p.kind === params.kind);
  if (!place) throw new HttpError(404, 'not_found');
  Object.assign(place, { status, at: new Date().toISOString(), by: user.name || user.sub });
  await merge('hotels', { partitionKey: 'hotel', rowKey: hotel.rowKey, crowd: JSON.stringify(places) });
  await announceCrowd(hotel.rowKey, context.log);
  return { crowd: places };
});
