// Arrivées prévues, importées depuis le CSV d'un PMS (ou d'un tableur) : pour coexister avec un PMS
// sans l'intégrer. Le staff voit sur chaque chambre « 本日到着 » / « 本日出発 », le nombre de personnes
// et la langue ; à l'arrivée, la langue prévue est déjà choisie pour l'écran du client.
// Pas de nom de client : ni dans le modèle, ni dans l'import (moins de données personnelles à garder).
//
// Table `arrivals` : partition = hotelId, clé = `AAAA-MM-JJ_roomId` (date d'arrivée).
import { route, HttpError } from '../lib/http.js';
import { list, insert, remove } from '../lib/db.js';
import { requireUser, requireRight } from '../lib/auth.js';
import { loadHotel } from '../lib/model.js';
import { publish, hotelGroup } from '../lib/realtime.js';
import { local } from '../lib/time.js';
import { GUEST_LANGS } from './guest.js';

const MAX_ROWS = 2000;
const KEEP_DAYS = 30; // les arrivées dont le départ date de plus de 30 jours sont effacées à l'import

// Noms de colonnes acceptés (export PMS japonais, tableur en anglais ou en français).
const COLUMNS = {
  room: ['部屋', '部屋番号', '客室', '客室番号', 'ルーム', 'room', 'room number', 'room no', 'chambre'],
  arrival: ['到着日', '到着', 'チェックイン', 'チェックイン日', 'イン', 'arrival', 'check-in', 'checkin', 'arrivée', 'arrivee'],
  departure: ['出発日', '出発', 'チェックアウト', 'チェックアウト日', 'アウト', 'departure', 'check-out', 'checkout', 'départ', 'depart'],
  guests: ['人数', '宿泊人数', '大人', 'guests', 'pax', 'persons', 'personnes'],
  lang: ['言語', '使用言語', 'language', 'lang', 'langue'],
  note: ['備考', 'メモ', 'note', 'notes', 'remarks', 'remarques'],
};

// Langue : code (en, zh-Hant…) ou nom courant en japonais, anglais ou français.
const LANG_NAMES = {
  ja: ['ja', 'jp', '日本語', 'japanese', 'japonais'],
  en: ['en', '英語', 'english', 'anglais'],
  zh: ['zh', 'zh-hans', 'zh-cn', '中国語', '簡体字', '简体中文', 'chinese', 'chinois'],
  'zh-Hant': ['zh-hant', 'zh-tw', 'zh-hk', '繁体字', '繁體中文', '台湾', 'traditional chinese', 'chinois traditionnel'],
  ko: ['ko', 'kr', '韓国語', '한국어', 'korean', 'coréen', 'coreen'],
  fr: ['fr', 'フランス語', 'français', 'francais', 'french'],
  es: ['es', 'スペイン語', 'español', 'espanol', 'spanish', 'espagnol'],
  de: ['de', 'ドイツ語', 'deutsch', 'german', 'allemand'],
  th: ['th', 'タイ語', 'ไทย', 'thai', 'thaï', 'thailandais', 'thaïlandais'],
  vi: ['vi', 'vn', 'ベトナム語', 'tiếng việt', 'tieng viet', 'vietnamese', 'vietnamien'],
  id: ['id', 'インドネシア語', 'bahasa indonesia', 'indonesian', 'indonésien', 'indonesien'],
};
const norm = (s) => String(s ?? '').normalize('NFKC').trim().toLowerCase();
const langOf = (v) => {
  const n = norm(v);
  if (!n) return '';
  for (const [code, names] of Object.entries(LANG_NAMES)) if (names.includes(n)) return code;
  return null; // inconnue
};

// Lecture CSV (guillemets, virgules et retours à la ligne dans les champs). Accepte aussi la tabulation.
export function parseCsv(text) {
  const src = String(text || '').replace(/^﻿/, '');
  const firstLine = src.split(/\r?\n/, 1)[0];
  const sep = firstLine.includes('\t') && !firstLine.includes(',') ? '\t' : ',';
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') (cell += '"'), i++;
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) row.push(cell), (cell = '');
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      (row = []), (cell = '');
    } else cell += c;
  }
  if (cell !== '' || row.length) row.push(cell), rows.push(row);
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}

// '2026-12-27', '2026/12/27', '2026年12月27日', '20261227' → '2026-12-27' ; sinon null.
function dateOf(v) {
  const s = String(v ?? '').normalize('NFKC').trim();
  const m = /^(\d{4})[-/.年]\s*(\d{1,2})[-/.月]\s*(\d{1,2})日?(?:\s.*)?$/.exec(s) || /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// Lit le fichier et renvoie les lignes valides et les erreurs (numéro de ligne du fichier, code d'erreur).
function readArrivals(text, rooms) {
  const rows = parseCsv(text);
  if (!rows.length) throw new HttpError(400, 'csv_empty');
  if (rows.length > MAX_ROWS + 1) throw new HttpError(400, 'csv_too_big');
  const head = rows[0].map(norm);
  const col = {};
  for (const [key, names] of Object.entries(COLUMNS)) {
    const i = head.findIndex((x) => names.includes(x));
    if (i >= 0) col[key] = i;
  }
  const missing = ['room', 'arrival', 'departure'].filter((k) => col[k] === undefined);
  if (missing.length) throw new HttpError(400, 'csv_columns', { missing });
  const byNumber = new Map(rooms.map((r) => [norm(r.number), r]));
  const items = [];
  const errors = [];
  const seen = new Set();
  rows.slice(1).forEach((r, i) => {
    const line = i + 2;
    const get = (k) => (col[k] === undefined ? '' : r[col[k]] ?? '');
    const room = byNumber.get(norm(get('room')).replace(/号室$|号$/, ''));
    const arrival = dateOf(get('arrival'));
    const departure = dateOf(get('departure'));
    const g = norm(get('guests')).replace(/名|人$/, '');
    const guests = g === '' ? null : Number(g);
    const lang = langOf(get('lang'));
    let error = null;
    if (!room) error = 'unknown_room';
    else if (!arrival || !departure) error = 'bad_date';
    else if (departure <= arrival) error = 'departure_before_arrival';
    else if (guests !== null && !(Number.isInteger(guests) && guests >= 1 && guests <= 20)) error = 'bad_guests';
    else if (lang === null) error = 'unknown_lang';
    else if (seen.has(`${arrival}_${room.rowKey}`)) error = 'duplicate';
    if (error) {
      errors.push({ line, error, value: error === 'unknown_room' ? get('room') : error === 'unknown_lang' ? get('lang') : '' });
      return;
    }
    seen.add(`${arrival}_${room.rowKey}`);
    items.push({
      roomId: room.rowKey,
      roomNumber: room.number,
      arrival,
      departure,
      guests,
      lang: GUEST_LANGS.includes(lang) ? lang : '',
      note: String(get('note')).trim().slice(0, 200),
    });
  });
  return { items, errors };
}

const publicArrival = (a) => ({
  roomId: a.roomId,
  roomNumber: a.roomNumber,
  arrival: a.arrival,
  departure: a.departure,
  guests: a.guests || null,
  lang: a.lang || null,
  note: a.note || '',
});

// Ce que chaque chambre attend aujourd'hui : arrivée, départ, ou client qui reste. Utilisé par `hotels-get`.
export async function todayPlans(hotelId) {
  const today = local().date;
  const all = await list('arrivals', hotelId, { limit: 5000 });
  const plans = {};
  const of = (id) => (plans[id] ||= {});
  for (const a of all) {
    if (a.arrival === today) of(a.roomId).arrive = publicArrival(a);
    else if (a.departure === today) of(a.roomId).depart = publicArrival(a);
    else if (a.arrival < today && a.departure > today) of(a.roomId).stay = publicArrival(a);
  }
  return plans;
}

// L'arrivée prévue aujourd'hui pour cette chambre (pour la langue du client au check-in), ou null.
export async function arrivalToday(hotelId, roomId) {
  const today = local().date;
  const all = await list('arrivals', hotelId, { limit: 5000 });
  return all.find((a) => a.roomId === roomId && a.arrival === today) || null;
}

// Le client de cette chambre part-il aujourd'hui ? (pour mettre l'enquête en avant), d'après l'import.
export async function departsToday(hotelId, roomId) {
  const today = local().date;
  const all = await list('arrivals', hotelId, { limit: 5000 });
  return all.some((a) => a.roomId === roomId && a.departure === today);
}

// Import : `dryRun` renvoie l'aperçu sans rien enregistrer. Sinon, les arrivées des dates présentes
// dans le fichier remplacent celles déjà importées pour ces dates (un nouvel export corrige l'ancien).
route('arrivals-import', ['POST'], 'hotels/{hotelId}/arrivals/import', async ({ request, context, params, body }) => {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  requireRight(user, 'front');
  if (typeof body.csv !== 'string' || body.csv.length > 500_000) throw new HttpError(400, 'csv_too_big');
  const rooms = await list('rooms', hotel.rowKey);
  const { items, errors } = readArrivals(body.csv, rooms);
  const dates = [...new Set(items.map((a) => a.arrival))].sort();
  const summary = {
    count: items.length,
    errors,
    dates,
    rooms: new Set(items.map((a) => a.roomId)).size,
    guests: items.reduce((n, a) => n + (a.guests || 0), 0),
    preview: items.slice(0, 8).map(publicArrival),
  };
  if (body.dryRun) return summary;
  if (!items.length) throw new HttpError(400, 'csv_no_valid_rows');

  const existing = await list('arrivals', hotel.rowKey, { limit: 5000 });
  const cutoff = local(Date.now() - KEEP_DAYS * 864e5).date;
  const dateSet = new Set(dates);
  for (const a of existing) {
    if (dateSet.has(a.arrival) || a.departure < cutoff) await remove('arrivals', a.partitionKey, a.rowKey);
  }
  const at = new Date().toISOString();
  for (const a of items) {
    await insert('arrivals', {
      partitionKey: hotel.rowKey,
      rowKey: `${a.arrival}_${a.roomId}`,
      ...a,
      guests: a.guests ?? 0, // 0 = non indiqué
      importedAt: at,
      importedBy: user.name || user.sub,
    });
  }
  await publish(hotelGroup(hotel.rowKey), { type: 'room' }, context.log);
  return { ...summary, imported: items.length };
});

// Arrivées à venir (à partir d'aujourd'hui), pour vérifier ce qui a été importé.
route('arrivals-list', ['GET'], 'hotels/{hotelId}/arrivals', async ({ request, params }) => {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  requireRight(user, 'front');
  const today = local().date;
  const all = await list('arrivals', hotel.rowKey, { limit: 5000 });
  const items = all.filter((a) => a.departure >= today).map(publicArrival);
  items.sort((a, b) => a.arrival.localeCompare(b.arrival) || a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true }));
  return { items };
});

// Tout effacer (erreur d'import, changement de PMS…).
route('arrivals-clear', ['DELETE'], 'hotels/{hotelId}/arrivals', async ({ request, context, params }) => {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  requireRight(user, 'front');
  for (const a of await list('arrivals', hotel.rowKey, { limit: 5000 })) await remove('arrivals', a.partitionKey, a.rowKey);
  await publish(hotelGroup(hotel.rowKey), { type: 'room' }, context.log);
  return { ok: true };
});
