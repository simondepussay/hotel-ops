// Enquête de fin de séjour : 3 notes de 1 à 5 (séjour, propreté, accueil) et un commentaire libre.
// Le director l'active dans 設定 (`hotel.survey`). Le client y répond pendant son séjour, avant que le
// départ coupe son accès ; une réponse par séjour (clé = stayId), qu'il peut corriger jusqu'au départ.
// Aucun nom de client : seulement la chambre, la langue et la date. Les réponses restent après le départ
// (c'est leur intérêt) ; le responsable peut en supprimer une (commentaire déplacé, donnée personnelle).
import { route, str, HttpError } from '../lib/http.js';
import { list, get, put, remove } from '../lib/db.js';
import { requireUser, requireRight } from '../lib/auth.js';
import { loadHotel, guestStay } from '../lib/model.js';
import { translate, staffLangsOf, glossaryOf } from '../lib/translate.js';
import { pushToHotel, pushText, inLang } from '../lib/push.js';
import { departsToday } from './arrivals.js';
import { GUEST_LANGS } from './guest.js';

export const QUESTIONS = ['overall', 'clean', 'staff'];
const TIME_ZONE = 'Asia/Tokyo';
// Une note basse prévient le responsable par notification, pendant que le client est encore là.
const LOW = 2;

const score = (v) => (Number.isInteger(v) && v >= 1 && v <= 5 ? v : null);
const dayKey = (iso) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: TIME_ZONE });

function publicAnswer(s) {
  return {
    id: s.rowKey,
    roomNumber: s.roomNumber,
    overall: s.overall ?? null,
    clean: s.clean ?? null,
    staff: s.staff ?? null,
    comment: s.comment || '',
    lang: s.lang || null,
    tr: s.tr ? JSON.parse(s.tr) : {},
    at: s.at,
  };
}

// Vue client : l'enquête est-elle proposée, la réponse déjà donnée, et le client part-il aujourd'hui ?
route('guest-survey-get', ['GET'], 'r/{code}/survey', async ({ request, params }) => {
  const { room, hotel, stayId } = await guestStay(request, params.code);
  if (!hotel.survey) return { enabled: false };
  const mine = await get('surveys', hotel.rowKey, stayId);
  return { enabled: true, answer: mine ? publicAnswer(mine) : null, departToday: await departsToday(hotel.rowKey, room.rowKey) };
});

route('guest-survey-put', ['PUT'], 'r/{code}/survey', async ({ request, context, params, body }) => {
  const { room, hotel, stayId } = await guestStay(request, params.code);
  if (!hotel.survey) throw new HttpError(409, 'survey_off');
  const overall = score(body.overall);
  if (!overall) throw new HttpError(400, 'bad_score');
  // Les deux autres notes sont facultatives, mais une valeur donnée doit être valable.
  const clean = score(body.clean);
  const staff = score(body.staff);
  if ((body.clean != null && !clean) || (body.staff != null && !staff)) throw new HttpError(400, 'bad_score');
  const comment = str(body.comment, 500);
  const before = await get('surveys', hotel.rowKey, stayId);
  const lang = GUEST_LANGS.includes(body.lang) ? body.lang : room.guestLang || '';
  // Le commentaire est traduit pour le staff ; inutile de le refaire s'il n'a pas changé.
  let from = before?.lang || lang || null;
  let tr = before?.tr ? JSON.parse(before.tr) : {};
  if (comment && comment !== before?.comment) ({ from, tr } = await translate(comment, staffLangsOf(hotel), { log: context.log, glossary: glossaryOf(hotel) }));
  if (!comment) tr = {};
  const entity = {
    partitionKey: hotel.rowKey,
    rowKey: stayId,
    roomId: room.rowKey,
    roomNumber: room.number,
    overall,
    // Table Storage n'enregistre pas null : une note non donnée est simplement absente.
    ...(clean ? { clean } : {}),
    ...(staff ? { staff } : {}),
    comment,
    lang: from || lang,
    tr: JSON.stringify(tr),
    firstAt: before?.firstAt || before?.at || new Date().toISOString(),
    at: new Date().toISOString(),
  };
  await put('surveys', entity);
  // Prévenir une seule fois par séjour, quand la note devient basse.
  if (overall <= LOW && !(before?.overall <= LOW)) {
    await pushToHotel(
      hotel.rowKey,
      'manage',
      (l) => ({
        title: `${pushText(l).room(room.number)} · ${pushText(l).survey(overall)}`,
        body: comment ? inLang(l, comment, entity.lang, tr) : '',
        url: `/h/${hotel.rowKey}?tab=stats&stats=survey`,
        tag: `survey-${stayId}`,
      }),
      { log: context.log },
    );
  }
  return { answer: publicAnswer(entity) };
});

async function load(request, params) {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  requireRight(user, 'manage');
  const days = [7, 30, 90].includes(Number(request.query.get('days'))) ? Number(request.query.get('days')) : 30;
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const all = await list('surveys', hotel.rowKey, { limit: 20000 });
  const items = all.filter((s) => (s.firstAt || s.at) >= since).sort((a, b) => (b.firstAt || b.at).localeCompare(a.firstAt || a.at));
  return { hotel, days, items };
}

const avg = (xs) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);

// Résultats (onglet 統計 → アンケート), pour le responsable et le director.
route('hotel-surveys-stats', ['GET'], 'hotels/{hotelId}/surveys', async ({ request, params }) => {
  const { hotel, days, items } = await load(request, params);
  const averages = Object.fromEntries(QUESTIONS.map((q) => [q, avg(items.map((s) => s[q]).filter((v) => v != null))]));
  const stars = [5, 4, 3, 2, 1].map((n) => ({ n, count: items.filter((s) => s.overall === n).length }));
  const langs = new Map();
  for (const s of items) langs.set(s.lang || '?', (langs.get(s.lang || '?') || 0) + 1);
  return {
    enabled: !!hotel.survey,
    days,
    total: items.length,
    averages,
    stars,
    byLang: [...langs].map(([lang, count]) => ({ lang, count })).sort((a, b) => b.count - a.count),
    // Les commentaires d'abord : c'est ce que le responsable lit. Les plus récents en haut.
    answers: items.slice(0, 100).map((s) => ({ ...publicAnswer(s), at: s.firstAt || s.at })),
  };
});

route('hotel-surveys-delete', ['DELETE'], 'hotels/{hotelId}/surveys/{id}', async ({ request, params }) => {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  requireRight(user, 'manage');
  if (!(await get('surveys', hotel.rowKey, params.id))) throw new HttpError(404, 'not_found');
  await remove('surveys', hotel.rowKey, params.id);
  return { ok: true };
});

// Export CSV de la période (une ligne par réponse), avec BOM UTF-8 pour Excel.
const cell = (v) => {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const localDateTime = (iso) => (iso ? new Date(iso).toLocaleString('sv-SE', { timeZone: TIME_ZONE }).slice(0, 16) : '');

route('hotel-surveys-export', ['GET'], 'hotels/{hotelId}/surveys-export', async ({ request, params }) => {
  const { days, items } = await load(request, params);
  const head = ['日時', 'お部屋', '総合', '清潔さ', 'スタッフ', 'コメント（原文）', 'コメント（日本語）', '言語'];
  const rows = [...items].reverse().map((s) => {
    const tr = s.tr ? JSON.parse(s.tr) : {};
    return [localDateTime(s.firstAt || s.at), s.roomNumber, s.overall, s.clean ?? '', s.staff ?? '', s.comment, s.lang === 'ja' ? s.comment : tr.ja || '', s.lang || ''];
  });
  const csv = '﻿' + [head, ...rows].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
  const name = `survey-${dayKey(new Date().toISOString())}-${days}d.csv`;
  return {
    raw: {
      status: 200,
      body: csv,
      headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${name}"`, 'cache-control': 'no-store' },
    },
  };
});
