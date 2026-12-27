// Chat entre le client et le staff, un fil par séjour.
// Chaque message est traduit à l'envoi : celui du client dans les langues du staff (ja, en, fr),
// celui du staff dans la langue du client. Les deux côtés voient aussi le texte d'origine.
import { route, need, str, HttpError } from '../lib/http.js';
import { list, merge, insert, get, timeKey } from '../lib/db.js';
import { currentUser, canAccessHotel, requireRight } from '../lib/auth.js';
import { roomByCode, guestStay } from '../lib/model.js';
import { translate, staffLangsOf, glossaryOf } from '../lib/translate.js';
import { publish, hotelGroup, stayGroup } from '../lib/realtime.js';
import { GUEST_LANGS } from './guest.js';
import { protectCodes } from './info.js';
import { pushToHotel, pushText, inLang } from '../lib/push.js';
import { savePhoto, readPhoto, stayPhotoPrefix } from '../lib/photos.js';
import { aiAvailable, aiReply, readAi, isNight, AI_MAX_PER_STAY } from '../lib/ai.js';

// Le même chemin sert au client (jeton séjour) et au staff (jeton de compte).
async function chatAccess(request, code) {
  const user = await currentUser(request);
  if (user) {
    const { room, hotel } = await roomByCode(code);
    if (canAccessHotel(user, hotel)) {
      // Le chat avec le client fait partie du travail « front » (réception), pas du ménage.
      requireRight(user, 'front');
      if (!room.stayId) throw new HttpError(409, 'no_stay');
      return { who: 'staff', user, room, hotel, stayId: room.stayId };
    }
  }
  const { room, hotel, stayId } = await guestStay(request, code);
  return { who: 'guest', user: null, room, hotel, stayId };
}

function publicMessage(m) {
  return {
    id: m.rowKey,
    from: m.from,
    byName: m.byName || null,
    text: m.text,
    hasPhoto: !!m.photo,
    lang: m.lang || null,
    tr: m.tr ? JSON.parse(m.tr) : {},
    at: m.at,
    ai: !!m.ai,
  };
}

// État de l'IA pour une chambre : en pause (le staff a repris la main) ou en attente du staff (handoff).
const aiCountOf = (room, stayId) => (room.aiStay === stayId ? room.aiCount || 0 : 0);
function aiState(hotel, room, stayId) {
  const cfg = readAi(hotel);
  return {
    mode: aiAvailable() ? cfg.mode : 'off',
    paused: room.aiPaused === stayId,
    handoff: room.aiHandoff === stayId,
  };
}

// Délai (secondes) après lequel l'app du client demande une réponse automatique, ou null.
// La nuit : tout de suite. Le jour : si personne n'a répondu après le délai choisi par le director.
function aiDelay(hotel, room, stayId) {
  const cfg = readAi(hotel);
  if (!aiAvailable() || cfg.mode !== 'auto' || room.aiPaused === stayId || aiCountOf(room, stayId) >= AI_MAX_PER_STAY) return null;
  return isNight(cfg) ? 0 : cfg.afterMin * 60;
}

route('chat-list', ['GET'], 'r/{code}/messages', async ({ request, context, params }) => {
  const { who, room, hotel, stayId } = await chatAccess(request, params.code);
  const messages = (await list('messages', stayId, { limit: 500 })).map(publicMessage);
  // Le staff a lu : on efface le compteur de messages non lus de la chambre.
  if (who === 'staff' && room.chatUnread) {
    await merge('rooms', { partitionKey: room.partitionKey, rowKey: room.rowKey, chatUnread: 0 });
    await publish(hotelGroup(hotel.rowKey), { type: 'room', roomId: room.rowKey }, context.log);
  }
  return { messages, guestLang: room.guestLang || null, ai: who === 'staff' ? aiState(hotel, room, stayId) : undefined };
});

route('chat-send', ['POST'], 'r/{code}/messages', async ({ request, context, params, body }) => {
  const { who, user, room, hotel, stayId } = await chatAccess(request, params.code);
  // Un message peut être une photo seule (ce qui est cassé, ce qu'on cherche…), un texte, ou les deux.
  const text = str(body.text, 1000);
  if (!text && !body.photo) throw new HttpError(400, 'bad_request');

  const declared = GUEST_LANGS.includes(body.lang) ? body.lang : null;
  const guestLang = (who === 'guest' ? declared : null) || room.guestLang || 'en';
  // Translator détecte la langue réellement écrite ; on traduit vers les langues de l'autre côté.
  const targets = who === 'guest' ? staffLangsOf(hotel) : [guestLang, ...staffLangsOf(hotel)];
  const { from, tr } = text ? await translate(text, targets, { log: context.log, glossary: glossaryOf(hotel) }) : { from: null, tr: {} };

  const rowKey = timeKey();
  const msg = {
    partitionKey: stayId,
    rowKey,
    photo: body.photo ? await savePhoto(`${stayPhotoPrefix(hotel.rowKey, stayId)}msg-${rowKey}`, body.photo) : '',
    from: who,
    byName: who === 'staff' ? user.name || user.sub : '',
    text,
    lang: from || (who === 'guest' ? guestLang : ''),
    tr: JSON.stringify(tr),
    at: new Date().toISOString(),
    roomId: room.rowKey,
    roomNumber: room.number,
  };
  await insert('messages', msg);

  if (who === 'guest') {
    await merge('rooms', {
      partitionKey: room.partitionKey,
      rowKey: room.rowKey,
      chatUnread: (room.chatUnread || 0) + 1,
      guestLang,
    });
  } else if (room.aiHandoff === stayId) {
    // Le staff a répondu : la demande transmise par l'IA est prise en charge.
    await merge('rooms', { partitionKey: room.partitionKey, rowKey: room.rowKey, aiHandoff: '' });
  }
  const signal = { type: 'message', roomId: room.rowKey, roomNumber: room.number, from: who };
  await publish(stayGroup(stayId), signal, context.log);
  await publish(hotelGroup(hotel.rowKey), signal, context.log);
  if (who === 'guest') {
    await pushToHotel(
      hotel.rowKey,
      'front', // le chat n'est visible qu'avec le droit « front »
      (l) => ({
        title: `${pushText(l).room(room.number)} · ${pushText(l).message}`,
        body: text ? inLang(l, text, msg.lang, tr).slice(0, 180) : pushText(l).photo,
        url: `/r/${String(params.code).toUpperCase()}`,
        tag: `chat-${room.rowKey}`, // un seul bandeau par chambre : le dernier message remplace le précédent
      }),
      { log: context.log },
    );
  }
  return { message: publicMessage(msg), aiAfterSec: who === 'guest' && text ? aiDelay(hotel, room, stayId) : null };
});

// Réponse automatique de l'IA, demandée par l'app du client après le délai (voir aiDelay).
// Tout est revérifié ici : le staff a peut-être répondu entre-temps, ou mis l'IA en pause.
route('chat-ai-reply', ['POST'], 'r/{code}/ai-reply', async ({ request, context, params }) => {
  const { who, room, hotel, stayId } = await chatAccess(request, params.code);
  if (who !== 'guest') throw new HttpError(403, 'forbidden');
  const delay = aiDelay(hotel, room, stayId);
  if (delay === null) return { skipped: 'off' };
  const all = await list('messages', stayId, { limit: 500 });
  const last = all[all.length - 1];
  if (!last || last.from !== 'guest' || !last.text) return { skipped: 'answered' };
  if (Date.now() - new Date(last.at).getTime() < delay * 1000 - 15000) return { skipped: 'early' };

  const lang = room.guestLang || last.lang || 'en';
  const notifyStaff = () =>
    pushToHotel(
      hotel.rowKey,
      'front',
      (l) => ({
        title: `${pushText(l).room(room.number)} · ${pushText(l).aiHandoff}`,
        body: inLang(l, last.text, last.lang, last.tr ? JSON.parse(last.tr) : {}).slice(0, 180),
        url: `/r/${String(params.code).toUpperCase()}`,
        tag: `chat-${room.rowKey}`,
      }),
      { log: context.log },
    );
  let out;
  try {
    out = await aiReply(hotel, all, lang, { log: context.log });
  } catch (e) {
    // Message refusé par le filtre de contenu : pas de réponse automatique, la réception est prévenue.
    if (e.code !== 'ai_filtered') throw e;
    await merge('rooms', { partitionKey: room.partitionKey, rowKey: room.rowKey, aiHandoff: stayId });
    await publish(hotelGroup(hotel.rowKey), { type: 'room', roomId: room.rowKey }, context.log);
    await notifyStaff();
    return { skipped: 'filtered' };
  }
  const { reply, handoff, reason } = out;
  // Encore la dernière ? (le staff a pu répondre pendant que l'IA écrivait)
  const again = await list('messages', stayId, { limit: 500 });
  if (again[again.length - 1]?.rowKey !== last.rowKey) return { skipped: 'answered' };

  // Les codes (nom du Wi-Fi, mot de passe, numéros) restent tels quels dans la traduction pour le staff.
  const { from, tr } = await translate(protectCodes(reply), staffLangsOf(hotel), { from: lang, log: context.log, glossary: glossaryOf(hotel) });
  const msg = {
    partitionKey: stayId,
    rowKey: timeKey(),
    photo: '',
    from: 'staff',
    ai: true,
    byName: 'AI',
    text: reply,
    lang: from || lang,
    tr: JSON.stringify(tr),
    at: new Date().toISOString(),
    roomId: room.rowKey,
    roomNumber: room.number,
    aiReason: reason,
  };
  await insert('messages', msg);
  await merge('rooms', {
    partitionKey: room.partitionKey,
    rowKey: room.rowKey,
    aiStay: stayId,
    aiCount: aiCountOf(room, stayId) + 1,
    ...(handoff ? { aiHandoff: stayId } : {}),
  });
  const signal = { type: 'message', roomId: room.rowKey, roomNumber: room.number, from: 'staff' };
  await publish(stayGroup(stayId), signal, context.log);
  await publish(hotelGroup(hotel.rowKey), signal, context.log);
  if (handoff) await notifyStaff();
  return { message: publicMessage(msg) };
});

// Brouillon de l'IA pour le staff, dans sa langue : il le relit, le corrige et l'envoie lui-même.
route('chat-ai-draft', ['POST'], 'r/{code}/ai-draft', async ({ request, context, params, body }) => {
  const { who, room, hotel, stayId } = await chatAccess(request, params.code);
  if (who !== 'staff') throw new HttpError(403, 'forbidden');
  if (aiState(hotel, room, stayId).mode === 'off') throw new HttpError(409, 'ai_off');
  const lang = staffLangsOf(hotel).includes(body.lang) ? body.lang : 'ja';
  const all = await list('messages', stayId, { limit: 500 });
  if (!all.some((m) => m.from === 'guest' && m.text)) throw new HttpError(409, 'nothing_to_answer');
  const { reply, handoff, reason } = await aiReply(hotel, all, lang, { log: context.log });
  return { text: reply, handoff, reason };
});

// Le staff reprend la main (pause) ou rend la main à l'IA, pour ce séjour seulement.
route('chat-ai-pause', ['POST'], 'r/{code}/ai-pause', async ({ request, context, params, body }) => {
  const { who, room, hotel, stayId } = await chatAccess(request, params.code);
  if (who !== 'staff') throw new HttpError(403, 'forbidden');
  const paused = !!body.paused;
  await merge('rooms', { partitionKey: room.partitionKey, rowKey: room.rowKey, aiPaused: paused ? stayId : '', ...(paused ? {} : { aiHandoff: '' }) });
  await publish(hotelGroup(hotel.rowKey), { type: 'room', roomId: room.rowKey }, context.log);
  return { ai: aiState(hotel, { ...room, aiPaused: paused ? stayId : '', aiHandoff: paused ? room.aiHandoff : '' }, stayId) };
});

// Photo d'un message, pour le client du séjour ou le staff de la réception.
route('chat-photo', ['GET'], 'r/{code}/messages/{id}/photo', async ({ request, params }) => {
  const { stayId } = await chatAccess(request, params.code);
  const msg = await get('messages', stayId, params.id);
  if (!msg?.photo) throw new HttpError(404, 'not_found');
  const { buf, type } = await readPhoto(msg.photo);
  return { raw: { status: 200, body: buf, headers: { 'content-type': type, 'cache-control': 'private, max-age=86400' } } };
});
