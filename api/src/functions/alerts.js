// Annonces d'urgence (séisme, incendie, évacuation, coupure…) pour tous les clients de l'hôtel.
// La réception (droit « front ») l'envoie ; chaque client la voit tout de suite en haut de l'écran,
// même avant d'avoir tapé son code séjour. Une seule annonce à la fois, rangée sur l'hôtel.
// Le texte type de chaque sorte est déjà écrit dans les 8 langues (app/src/i18n/guest.js) :
// l'annonce reste lisible même si la traduction automatique ne répond pas. Seul le message
// ajouté par le staff passe par Translator.
import { route, need, str, HttpError } from '../lib/http.js';
import { merge } from '../lib/db.js';
import { requireUser, requireRight } from '../lib/auth.js';
import { loadHotel, publicAlert } from '../lib/model.js';
import { hotelGroup, guestsGroup, publish } from '../lib/realtime.js';
import { translate } from '../lib/translate.js';
import { GUEST_LANGS } from './guest.js';

export const ALERT_KINDS = ['earthquake', 'fire', 'evacuate', 'outage', 'other'];

async function announce(hotelId, log) {
  await Promise.all([
    publish(hotelGroup(hotelId), { type: 'alert' }, log),
    publish(guestsGroup(hotelId), { type: 'alert' }, log),
  ]);
}

route('alert-send', ['PUT'], 'hotels/{hotelId}/alert', async ({ request, context, params, body }) => {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  requireRight(user, 'front');
  const kind = need(body.kind);
  if (!ALERT_KINDS.includes(kind)) throw new HttpError(400, 'bad_request');
  const text = str(body.text, 400);
  if (kind === 'other' && !text) throw new HttpError(400, 'alert_text_needed');
  const { from, tr } = text ? await translate(text, GUEST_LANGS, { log: context.log }) : { from: null, tr: {} };
  const alert = {
    id: Date.now().toString(36),
    kind,
    text,
    lang: from,
    tr,
    at: new Date().toISOString(),
    by: user.name || user.sub,
  };
  await merge('hotels', { partitionKey: 'hotel', rowKey: hotel.rowKey, alert: JSON.stringify(alert) });
  await announce(hotel.rowKey, context.log);
  return { alert: publicAlert({ alert: JSON.stringify(alert) }) };
});

route('alert-end', ['DELETE'], 'hotels/{hotelId}/alert', async ({ request, context, params }) => {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  requireRight(user, 'front');
  await merge('hotels', { partitionKey: 'hotel', rowKey: hotel.rowKey, alert: '' });
  await announce(hotel.rowKey, context.log);
  return { alert: null };
});
