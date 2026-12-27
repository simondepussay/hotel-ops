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
import { pushToHotel, pushText, inLang } from '../lib/push.js';
import { savePhoto, readPhoto, stayPhotoPrefix } from '../lib/photos.js';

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
  };
}

route('chat-list', ['GET'], 'r/{code}/messages', async ({ request, context, params }) => {
  const { who, room, hotel, stayId } = await chatAccess(request, params.code);
  const messages = (await list('messages', stayId, { limit: 500 })).map(publicMessage);
  // Le staff a lu : on efface le compteur de messages non lus de la chambre.
  if (who === 'staff' && room.chatUnread) {
    await merge('rooms', { partitionKey: room.partitionKey, rowKey: room.rowKey, chatUnread: 0 });
    await publish(hotelGroup(hotel.rowKey), { type: 'room', roomId: room.rowKey }, context.log);
  }
  return { messages, guestLang: room.guestLang || null };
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
  return { message: publicMessage(msg) };
});

// Photo d'un message, pour le client du séjour ou le staff de la réception.
route('chat-photo', ['GET'], 'r/{code}/messages/{id}/photo', async ({ request, params }) => {
  const { stayId } = await chatAccess(request, params.code);
  const msg = await get('messages', stayId, params.id);
  if (!msg?.photo) throw new HttpError(404, 'not_found');
  const { buf, type } = await readPhoto(msg.photo);
  return { raw: { status: 200, body: buf, headers: { 'content-type': type, 'cache-control': 'private, max-age=86400' } } };
});
