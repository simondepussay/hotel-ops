// Crée (ou recrée) le compte de démonstration : un director, 3 hôtels fictifs, ~90 chambres,
// du staff, des séjours en cours, des demandes, des chats, des réservations, des cartes et 45 jours de statistiques.
//
//   npm run seed:demo                  base locale (Azurite), lancer `npm run dev` avant
//   npm run seed:demo -- --no-translate   sans appeler Translator (traductions de translations.json seulement)
//   npm run seed:demo -- --remote      autorise une base distante (Azure) : à éviter, voir README
//
// Relançable : tout ce qui appartient à la démo est d'abord effacé, puis recréé. Les dates suivent l'heure
// actuelle (séjours en cours, ménages du jour, réservations d'aujourd'hui et de demain) : relancer juste avant une démo.
// Identifiants : scripts/seed-demo/README.md.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { HOTELS, SHOWCASE } from './hotels.mjs';
import { REQUESTS, THREADS, COMMENTS, SURVEY_COMMENTS } from './phrases.mjs';

const args = new Set(process.argv.slice(2));

/* ------------------------------ Réglages ------------------------------ */

// Mêmes réglages que l'API : api/local.settings.json, sauf si la variable est déjà dans l'environnement.
const settingsFile = new URL('../../api/local.settings.json', import.meta.url);
if (existsSync(settingsFile)) {
  for (const [k, v] of Object.entries(JSON.parse(readFileSync(settingsFile, 'utf8')).Values || {})) {
    if (process.env[k] === undefined) process.env[k] = v;
  }
}
if (args.has('--no-translate')) process.env.TRANSLATOR_KEY = '';
process.env.AUTH_SECRET ||= 'seed-demo'; // lib/auth.js l'exige au chargement ; le hachage des mots de passe ne s'en sert pas

const CONN = process.env.TABLES_CONNECTION || 'UseDevelopmentStorage=true';
const IS_LOCAL = CONN.includes('UseDevelopmentStorage') || CONN.includes('127.0.0.1') || CONN.includes('localhost');
if (!IS_LOCAL && !args.has('--remote')) {
  const account = /AccountName=([^;]+)/.exec(CONN)?.[1] || '?';
  console.error(`TABLES_CONNECTION pointe vers un compte Azure (${account}), pas vers Azurite.`);
  console.error('Pour écrire la démo dans cette base, relancer avec --remote (et choisir DEMO_PASSWORD / DEMO_STAFF_PASSWORD).');
  process.exit(1);
}

const DIRECTOR = 'demo';
const DIRECTOR_PASSWORD = process.env.DEMO_PASSWORD || 'demo-hotel-2026';
const STAFF_PASSWORD = process.env.DEMO_STAFF_PASSWORD || 'demo-staff-2026';
const BASE_URL = process.env.DEMO_BASE_URL || 'http://localhost:5180';

/* -------------------------- Code de l'API réutilisé -------------------------- */

// Importer les fonctions de l'API enregistre leurs routes : hors de l'hôte Functions, @azure/functions
// l'ignore en écrivant un avertissement par route. On coupe ces avertissements pendant l'import.
const warn = console.warn;
console.warn = (...a) => (String(a[0]).includes('test mode') ? null : warn(...a));
const requireApi = createRequire(new URL('../../api/package.json', import.meta.url));
const { TableClient, odata } = requireApi('@azure/data-tables');
const { BlobServiceClient } = requireApi('@azure/storage-blob');
const { hashPassword } = await import('../../api/src/lib/auth.js');
const { translationEnabled } = await import('../../api/src/lib/translate.js');
const { local, bookableDays, toMin, toHHMM } = await import('../../api/src/lib/time.js');
const { translateInfo } = await import('../../api/src/functions/info.js');
const { cleanPlan, translateLabels } = await import('../../api/src/functions/map.js');
console.warn = warn;

/* ---------------------------- Table Storage ---------------------------- */

const clients = new Map();
async function table(name) {
  if (!clients.has(name)) {
    const client = TableClient.fromConnectionString(CONN, name, { allowInsecureConnection: IS_LOCAL });
    await client.createTable().catch((e) => {
      if (e.statusCode !== 409) throw e;
    });
    clients.set(name, client);
  }
  return clients.get(name);
}

async function listAll(name, filter, select) {
  const out = [];
  const queryOptions = { ...(filter ? { filter } : {}), ...(select ? { select } : {}) };
  for await (const e of (await table(name)).listEntities({ queryOptions })) out.push(e);
  return out;
}

async function getOne(name, pk, rk) {
  try {
    return await (await table(name)).getEntity(pk, rk);
  } catch (e) {
    if (e.statusCode === 404) return null;
    throw e;
  }
}

// Écrit ou efface par lots de 100 (une transaction Table Storage = une seule partition, 100 opérations au plus).
async function batch(name, entities, action) {
  const byPk = new Map();
  for (const e of entities) {
    if (!byPk.has(e.partitionKey)) byPk.set(e.partitionKey, []);
    byPk.get(e.partitionKey).push(e);
  }
  const client = await table(name);
  for (const list of byPk.values()) {
    for (let i = 0; i < list.length; i += 100) {
      const ops = list.slice(i, i + 100).map((e) =>
        action === 'delete' ? ['delete', { partitionKey: e.partitionKey, rowKey: e.rowKey }] : ['upsert', e, 'Replace'],
      );
      await client.submitTransaction(ops);
    }
  }
}
const save = (name, entities) => batch(name, entities, 'upsert');
const wipe = async (name, filter) => batch(name, await listAll(name, filter, ['PartitionKey', 'RowKey']), 'delete');

/* --------------------------- Hasard reproductible --------------------------- */

// Même graine → mêmes chambres, mêmes codes, mêmes statuts : la démo est identique d'une fois sur l'autre.
function rng(seed) {
  let a = createHash('sha256').update(seed).digest().readUInt32LE(0);
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.int = (min, max) => min + Math.floor(next() * (max - min + 1));
  next.pick = (xs) => xs[Math.floor(next() * xs.length)];
  next.chance = (p) => next() < p;
  next.weighted = (pairs) => {
    let x = next() * pairs.reduce((s, [, w]) => s + w, 0);
    for (const [v, w] of pairs) if ((x -= w) < 0) return v;
    return pairs[pairs.length - 1][0];
  };
  next.salt = () => Math.floor(next() * 36 ** 6).toString(36).padStart(6, '0');
  return next;
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // comme functions/rooms.js
function roomCode(hotelId, number) {
  const bytes = createHash('sha256').update(`hotel-ops-demo:${hotelId}:${number}`).digest();
  let c = '';
  for (let i = 0; i < 8; i++) c += CODE_CHARS[bytes[i] % CODE_CHARS.length];
  return c;
}

/* --------------------------------- Temps --------------------------------- */

const NOW = Date.now();
const MIN = 60e3;
const TODAY = local(NOW).date;
// Instant correspondant à hh:mm (heure du Japon), `daysAgo` jours avant aujourd'hui.
function jst(daysAgo, hh, mm = 0) {
  const [y, m, d] = TODAY.split('-').map(Number);
  return Date.UTC(y, m - 1, d, hh - 9, mm) - daysAgo * 864e5;
}
const iso = (ts) => new Date(ts).toISOString();
const recentKey = (ts, salt) => String(9999999999999 - ts).padStart(13, '0') + '_' + salt;
const timeKey = (ts, salt) => String(ts).padStart(13, '0') + '_' + salt;
// Dernier moment « de journée » : maintenant entre 10 h et 22 h, sinon 21 h la veille.
// Les demandes et les chats y sont calés, pour ne pas lire « bonne soirée » à 3 h du matin.
const DAYTIME = local(NOW).min >= 10 * 60 ? Math.min(NOW, jst(0, 22)) : jst(1, 21);

/* ----------------------------- Effacement ----------------------------- */

async function wipeHotel(hotelId) {
  const rooms = await listAll('rooms', odata`PartitionKey eq ${hotelId}`);
  for (const r of rooms) {
    await wipe('events', odata`PartitionKey eq ${r.rowKey}`);
    if (r.stayId) await wipe('messages', odata`PartitionKey eq ${r.stayId}`);
    const link = r.code && (await getOne('roomcodes', 'code', r.code));
    if (link && link.hotelId === hotelId) await batch('roomcodes', [link], 'delete');
  }
  await batch('rooms', rooms, 'delete');
  for (const t of ['requests', 'cleanings', 'hotelinfo', 'facilities', 'lostfound', 'arrivals', 'surveys', 'repairs', 'products', 'couponviews', 'couponuses', 'couponfails']) await wipe(t, odata`PartitionKey eq ${hotelId}`);
  await wipe('shops', odata`PartitionKey eq ${'shop'} and hotelId eq ${hotelId}`);
  // Photos des objets trouvés (conteneur « photos », dossier de l'hôtel).
  const photos = BlobServiceClient.fromConnectionString(CONN).getContainerClient('photos');
  if (await photos.exists()) {
    for await (const b of photos.listBlobsFlat({ prefix: `${hotelId}/` })) await photos.deleteBlob(b.name);
  }
  // Réservations : une partition par jour (`hotelId_AAAA-MM-JJ`), donc toutes celles qui commencent par `hotelId_`.
  await wipe('bookings', odata`PartitionKey ge ${hotelId + '_'} and PartitionKey lt ${hotelId + '`'}`);
  const h = await getOne('hotels', 'hotel', hotelId);
  if (h) await batch('hotels', [h], 'delete');
}

/* ------------------------------ Traductions ------------------------------ */

// Les traductions de Translator sont gardées dans translations.json (versionné) : la démo est identique
// sur toutes les machines, et une relance n'appelle pas Translator (le plan gratuit répond vite « 429 »).
// Seuls les textes nouveaux ou modifiés sont envoyés à Translator, puis ajoutés au fichier.
const CACHE_FILE = new URL('./translations.json', import.meta.url);
const cache = existsSync(CACHE_FILE) ? JSON.parse(readFileSync(CACHE_FILE, 'utf8')) : { info: {}, labels: {} };
let cacheChanged = false;
const COMPLETE = 5; // au moins 5 des 6 langues hors japonais (une traduction ratée ne va pas dans le cache)
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function cachedInfo(title, text, glossary) {
  const key = `${title}\n---\n${text}`;
  if (!cache.info[key] && translationEnabled()) {
    const { tr } = await translateInfo(title, text, console.warn, glossary);
    delete tr.ja;
    if (Object.keys(tr).length >= COMPLETE) {
      cache.info[key] = tr;
      cacheChanged = true;
    }
    await pause(1500);
  }
  return structuredClone(cache.info[key] || {});
}

// Noms libres de la carte : translateLabels reprend les traductions déjà connues de « l'ancienne carte ».
async function cachedLabels(planJson) {
  const known = { floors: [{ cells: Object.entries(cache.labels).map(([label, tr]) => ({ label, tr })) }] };
  const out = await translateLabels(planJson, JSON.stringify(known), console.warn);
  for (const c of JSON.parse(out).floors.flatMap((f) => f.cells)) {
    if (c.label && !cache.labels[c.label] && Object.keys(c.tr || {}).length >= COMPLETE) {
      cache.labels[c.label] = c.tr;
      cacheChanged = true;
    }
  }
  return out;
}

/* ------------------------------- Un hôtel ------------------------------- */

const GUEST_LANG_WEIGHTS = [['ja', 40], ['en', 20], ['zh', 14], ['ko', 10], ['fr', 6], ['es', 5], ['de', 5]];
const STAFF_LANGS = ['ja', 'en', 'fr'];

// Traductions d'un texte multilingue de phrases.mjs vers `langs`, sans la langue d'origine.
const trOf = (texts, from, langs) => Object.fromEntries(langs.filter((l) => l !== from).map((l) => [l, texts[l]]));

async function seedHotel(H, staffHash) {
  const R = rng(H.id);
  const show = SHOWCASE[H.id];
  const staff = H.staff.map((s) => ({ ...s }));
  const front = staff.filter((s) => s.job !== 'housekeeping');
  const cleaners = [
    ...staff.filter((s) => s.job === 'housekeeping').map((s) => [s, 6]),
    ...front.map((s) => [s, 1]),
  ];

  // Comptes staff.
  await save(
    'users',
    staff.map((s) => ({
      partitionKey: 'user',
      rowKey: s.username,
      name: s.name,
      role: 'staff',
      job: s.job,
      hotelId: H.id,
      hash: staffHash,
      createdAt: iso(NOW - 60 * 864e5),
      demo: true,
    })),
  );

  // Chambres et séjours.
  const rooms = H.rooms.map(({ number, floor }) => {
    const isShow = number === show.number;
    const occupied = isShow || R.chance(0.62);
    const room = {
      partitionKey: H.id,
      rowKey: `rdemo-${H.slug}-${number}`,
      number,
      floor,
      code: roomCode(H.id, number),
      createdAt: iso(NOW - 60 * 864e5),
      demo: true,
    };
    if (occupied) {
      let daysAgo = R.pick([0, 1, 1, 2, 2, 3]);
      let start = jst(daysAgo, 15, R.int(0, 180));
      if (start > NOW - 30 * MIN) start = jst(++daysAgo, 15, R.int(0, 180));
      Object.assign(room, {
        stayId: `sdemo-${H.slug}-${number}`,
        stayPin: isShow ? show.pin : String(R.int(0, 9999)).padStart(4, '0'),
        stayStartedAt: iso(start),
        guestLang: isShow ? show.lang : R.chance(0.75) ? R.weighted(GUEST_LANG_WEIGHTS) : '',
        pinFails: 0,
        pinLockedUntil: '',
        chatUnread: 0,
      });
    }
    room.status = isShow
      ? 'done'
      : R.weighted(occupied ? [['done', 45], ['todo', 40], ['cleaning', 15]] : [['done', 60], ['todo', 28], ['cleaning', 12]]);
    return room;
  });
  const occupied = rooms.filter((r) => r.stayId);
  const showRoom = rooms.find((r) => r.number === show.number);

  // Les codes QR ne doivent pas tomber sur la chambre d'un autre hôtel (collision très improbable).
  for (const r of rooms) {
    const link = await getOne('roomcodes', 'code', r.code);
    if (link && link.hotelId !== H.id) throw new Error(`code ${r.code} déjà utilisé par un autre hôtel`);
  }
  await save('roomcodes', rooms.map((r) => ({ partitionKey: 'code', rowKey: r.code, hotelId: H.id, roomId: r.rowKey })));

  // Ménages : 45 jours d'historique (statistiques), plus ceux d'aujourd'hui pour les chambres « faites ».
  const [minM, maxM] = H.cleanMinutes;
  const cleanings = [];
  const events = [];
  const addCleaning = (room, ts) => {
    const who = R.weighted(cleaners);
    let min = R.int(minM, maxM);
    if (R.chance(0.06)) min += R.int(10, 25); // chambre laissée en mauvais état
    const durationSec = min * 60 + R.int(0, 59);
    const difficulty = H.timingMode ? (min > maxM ? 'hard' : min < minM + (maxM - minM) * 0.25 ? 'easy' : 'normal') : null;
    const c = { roomId: room.rowKey, roomNumber: room.number, by: who.username, byName: who.name, durationSec, difficulty, at: iso(ts) };
    cleanings.push({ partitionKey: H.id, rowKey: recentKey(ts, R.salt()), ...c });
    if (ts > NOW - 7 * 864e5) {
      events.push({ partitionKey: room.rowKey, rowKey: recentKey(ts, R.salt()), at: iso(ts), by: who.username, byName: who.name, kind: 'cleaning_done', durationSec, ...(difficulty ? { difficulty } : {}) });
    }
    room.lastCleanedAt = iso(ts);
    room.lastCleanedBy = who.name;
  };
  for (let d = 45; d >= 1; d--) {
    for (const room of rooms) if (R.chance(0.72)) addCleaning(room, jst(d, 10, R.int(0, 300)));
  }
  const morning = jst(0, 9, 30);
  for (const room of rooms) {
    if (room.status === 'done' && NOW - 15 * MIN > morning) addCleaning(room, R.int(morning, NOW - 15 * MIN));
    if (room.status === 'cleaning') {
      const who = R.weighted(cleaners);
      const ts = NOW - R.int(4, 25) * MIN;
      room.cleaningStartedAt = iso(ts);
      room.cleaningBy = who.username;
      events.push({ partitionKey: room.rowKey, rowKey: recentKey(ts, R.salt()), at: iso(ts), by: who.username, byName: who.name, kind: 'cleaning_start' });
    }
  }

  // Arrivées, départs et commentaires dans l'historique des chambres.
  for (const room of rooms) {
    const by = R.pick(front);
    if (room.stayId) {
      const ts = Date.parse(room.stayStartedAt);
      events.push({ partitionKey: room.rowKey, rowKey: recentKey(ts, R.salt()), at: iso(ts), by: by.username, byName: by.name, kind: 'checkin' });
    } else if (R.chance(0.6)) {
      const ts = jst(R.pick([0, 1, 2]), 9, R.int(30, 90));
      if (ts < NOW) events.push({ partitionKey: room.rowKey, rowKey: recentKey(ts, R.salt()), at: iso(ts), by: by.username, byName: by.name, kind: 'checkout' });
    }
    const nComments = room === showRoom ? 2 : R.chance(0.35) ? 1 : 0;
    for (let i = 0; i < nComments; i++) {
      const category = R.pick(Object.keys(COMMENTS));
      const who = R.weighted(cleaners);
      const ts = NOW - R.int(30, 4 * 24 * 60) * MIN;
      events.push({ partitionKey: room.rowKey, rowKey: recentKey(ts, R.salt()), at: iso(ts), by: who.username, byName: who.name, kind: 'comment', category, text: R.pick(COMMENTS[category]) });
    }
  }

  // Demandes des clients : surtout traitées, les plus récentes encore ouvertes.
  const requests = [];
  const addRequest = (room, tpl, ts, open, lang = room.guestLang || 'ja') => {
    const text = tpl.text ? tpl.text[lang] : '';
    const doneBy = open ? '' : R.pick(staff).name;
    // Temps de réponse : souvent 5 à 20 min, parfois plus long (tableau de bord des demandes).
    const respMin = R.chance(0.8) ? R.int(4, 20) : R.int(21, 75);
    requests.push({
      partitionKey: H.id,
      rowKey: recentKey(ts, R.salt()),
      roomId: room.rowKey,
      roomNumber: room.number,
      stayId: room.stayId,
      kind: tpl.kind,
      text,
      lang,
      tr: JSON.stringify(tpl.text ? trOf(tpl.text, lang, STAFF_LANGS) : {}),
      status: open ? 'open' : 'done',
      at: iso(ts),
      doneBy,
      doneAt: open ? '' : iso(Math.min(ts + respMin * MIN, NOW)),
    });
  };
  // 45 jours d'historique pour le tableau de bord : plus de demandes le soir (après l'arrivée) et le matin.
  const HOUR_WEIGHTS = [[7, 3], [8, 5], [9, 3], [10, 2], [11, 1], [13, 1], [15, 2], [16, 3], [17, 4], [18, 5], [19, 6], [20, 7], [21, 6], [22, 4], [23, 2]];
  const KIND_WEIGHTS = [[0, 40], [1, 25], [2, 15], [3, 12], [4, 8]]; // index dans REQUESTS
  for (let d = 45; d >= 1; d--) {
    const n = Math.round(rooms.length * (0.05 + R.int(0, 6) / 100));
    for (let i = 0; i < n; i++) {
      const room = R.pick(rooms);
      const tpl = REQUESTS[Math.min(R.weighted(KIND_WEIGHTS), REQUESTS.length - 1)];
      addRequest({ ...room, stayId: '' }, tpl, jst(d, R.weighted(HOUR_WEIGHTS), R.int(0, 59)), false, R.weighted(GUEST_LANG_WEIGHTS));
    }
  }
  for (const room of occupied) {
    if (room === showRoom) continue;
    if (!R.chance(0.35)) continue;
    const start = Date.parse(room.stayStartedAt);
    addRequest(room, R.pick(REQUESTS), R.int(start, Math.max(start, DAYTIME - 5 * MIN)), false);
  }
  // Commandes du catalogue (« sur la note ») : un peu chaque soir, pour les ventes du tableau de bord.
  const productIds = (H.products || []).map((p, i) => ({ ...p, id: `pdemo-${H.slug}-${i + 1}` }));
  const addOrder = (room, ts, open, picks) => {
    const items = picks.map(([p, qty]) => ({ id: p.id, name: p.name, price: p.price, qty }));
    requests.push({
      partitionKey: H.id,
      rowKey: recentKey(ts, R.salt()),
      roomId: room.rowKey,
      roomNumber: room.number,
      stayId: room.stayId,
      kind: 'order',
      items: JSON.stringify(items),
      total: items.reduce((n, i) => n + i.price * i.qty, 0),
      text: '',
      lang: room.guestLang || 'ja',
      tr: '{}',
      status: open ? 'open' : 'done',
      at: iso(ts),
      doneBy: open ? '' : R.pick(staff).name,
      doneAt: open ? '' : iso(Math.min(ts + R.int(5, 25) * MIN, NOW)),
    });
  };
  if (productIds.length) {
    for (let d = 45; d >= 1; d--) {
      for (let i = 0, n = R.int(0, 3); i < n; i++) {
        const picks = [[R.pick(productIds), R.int(1, 3)]];
        if (R.chance(0.3)) picks.push([R.pick(productIds), 1]);
        addOrder({ ...R.pick(rooms), stayId: '' }, jst(d, R.pick([17, 18, 19, 20, 21, 22]), R.int(0, 59)), false, picks);
      }
    }
  }
  requests.sort((a, b) => b.at.localeCompare(a.at));
  requests.slice(0, 3).forEach((r) => Object.assign(r, { status: 'open', doneBy: '' }));
  // Chambre vitrine : une commande déjà livrée (note de la chambre non vide).
  if (productIds.length) addOrder(showRoom, Math.max(Date.parse(showRoom.stayStartedAt) + 90 * MIN, DAYTIME - 18 * 60 * MIN), false, [[productIds[0], 2], [productIds[2], 1]]);
  addRequest(showRoom, REQUESTS[1], Math.max(Date.parse(showRoom.stayStartedAt) + 40 * MIN, DAYTIME - 20 * 60 * MIN), false);
  addRequest(showRoom, REQUESTS[0], DAYTIME - 12 * MIN, true);

  // Chats : la chambre vitrine, plus deux ou trois chambres de clients étrangers (dont une avec un message non lu).
  const messages = [];
  const chatRooms = [[showRoom, show.thread]];
  const foreign = occupied.filter((r) => r !== showRoom && r.guestLang && r.guestLang !== 'ja');
  ['TAXI', 'LATE_CHECKOUT', 'RAMEN'].forEach((thread, i) => foreign[i * 3] && chatRooms.push([foreign[i * 3], thread]));
  for (const [room, thread] of chatRooms) {
    const lines = THREADS[thread];
    const gl = room.guestLang;
    const staffer = R.pick(front);
    let ts = Math.max(Date.parse(room.stayStartedAt) + 30 * MIN, DAYTIME - R.int(60, 240) * MIN);
    for (const [who, texts] of lines) {
      const guest = who === 'g';
      messages.push({
        partitionKey: room.stayId,
        rowKey: timeKey(ts, R.salt()),
        from: guest ? 'guest' : 'staff',
        byName: guest ? '' : staffer.name,
        text: guest ? texts[gl] : texts.ja,
        lang: guest ? gl : 'ja',
        tr: JSON.stringify(guest ? trOf(texts, gl, STAFF_LANGS) : trOf(texts, 'ja', [gl, ...STAFF_LANGS])),
        at: iso(ts),
        roomId: room.rowKey,
        roomNumber: room.number,
      });
      ts += R.int(2, 9) * MIN;
    }
    // Messages du client arrivés après la dernière réponse du staff : non lus.
    let unread = 0;
    for (let i = lines.length - 1; i >= 0 && lines[i][0] === 'g'; i--) unread++;
    room.chatUnread = unread;
  }

  // Infos de l'hôtel : écrites en japonais, traduites comme dans l'app ; l'anglais écrit à la main est gardé.
  const info = [];
  const shops = [];
  for (const [i, [icon, title, text, enTitle, enText, places, qa]] of H.info.entries()) {
    const tr = await cachedInfo(title, text);
    tr.en = { title: enTitle, text: enText };
    // Lieux des alentours (周辺観光) : même cache de traductions, anglais écrit à la main.
    const placeRows = [];
    for (const p of places || []) {
      // Seule la phrase est traduite (le nom ne l'est jamais, comme dans l'app) : on la met en « titre » du cache.
      const ptr = Object.fromEntries(Object.entries(await cachedInfo(p.text, '')).map(([l, v]) => [l, { text: v.title }]));
      ptr.en = { text: p.en[1] };
      // Coupon du commerce : traduit de la même façon, anglais écrit à la main.
      if (p.coupon) {
        for (const [l, v] of Object.entries(await cachedInfo(p.coupon[0], '', H.glossary))) (ptr[l] ||= {}).coupon = v.title;
        ptr.en.coupon = p.coupon[1];
      }
      // Commerce du coupon : code PIN et lien de démo fixes (la démo ne tourne que sur Azurite).
      let shopId;
      if (p.coupon && p.shopPin) {
        shopId = 's' + createHash('sha256').update(`${H.id}|${p.name}`).digest('hex').slice(0, 12);
        shops.push({ partitionKey: 'shop', rowKey: shopId, hotelId: H.id, name: p.name, pin: p.shopPin, key: `demo${shopId.slice(1, 9)}`, createdAt: iso(NOW - 40 * 864e5) });
      }
      placeRows.push({ name: p.name, nameEn: p.en[0], text: p.text, minutes: p.minutes, url: '', lang: 'ja', tr: ptr, coupon: p.coupon?.[0] || '', couponUntil: p.couponUntil || '', ...(shopId ? { shopId } : {}) });
    }
    // Questions fréquentes (よくある質問) : question et réponse traduites ensemble, anglais écrit à la main.
    const qaRows = [];
    for (const x of qa || []) {
      const qtr = Object.fromEntries(Object.entries(await cachedInfo(x.q, x.a)).map(([l, v]) => [l, { q: v.title, a: v.text }]));
      qtr.en = { q: x.en[0], a: x.en[1] };
      qaRows.push({ q: x.q, a: x.a, lang: 'ja', tr: qtr });
    }
    info.push({ partitionKey: H.id, rowKey: `idemo-${H.slug}-${i + 1}`, icon, title, text, lang: 'ja', tr: JSON.stringify(tr), places: JSON.stringify(placeRows), qa: JSON.stringify(qaRows), order: i + 1, updatedAt: iso(NOW) });
  }

  // Installations réservables et réservations d'aujourd'hui et de demain.
  const facilities = [];
  for (const [i, f] of H.facilities.entries()) {
    const tr = await cachedInfo(f.name, f.text);
    tr.en = { title: f.en[0], text: f.en[1] };
    facilities.push({
      partitionKey: H.id,
      rowKey: `fdemo-${H.slug}-${i + 1}`,
      icon: f.icon,
      name: f.name,
      text: f.text,
      from: f.from,
      to: f.to,
      slotMin: f.slotMin,
      capacity: f.capacity,
      lang: 'ja',
      tr: JSON.stringify(tr),
      order: i + 1,
      updatedAt: iso(NOW),
    });
  }
  // Catalogue : mêmes traductions en cache que les infos, anglais écrit à la main.
  const products = [];
  for (const [i, p] of productIds.entries()) {
    const tr = await cachedInfo(p.name, p.text, H.glossary); // noms propres de l'hôtel, comme dans l'app
    tr.en = { title: p.en[0], text: p.en[1] };
    products.push({ partitionKey: H.id, rowKey: p.id, icon: p.icon, name: p.name, text: p.text, price: p.price, active: true, lang: 'ja', tr: JSON.stringify(tr), order: i + 1 });
  }
  const bookings = [];
  const now = local(NOW);
  for (const date of bookableDays(NOW)) {
    for (const f of facilities) {
      const used = new Set(); // un créneau par installation et par jour pour un même séjour
      const book = (room, start, place) => {
        used.add(room.stayId);
        bookings.push({
          partitionKey: `${H.id}_${date}`,
          rowKey: `${f.rowKey}_${toHHMM(start).replace(':', '')}_${place}`,
          date,
          facilityId: f.rowKey,
          start: toHHMM(start),
          end: toHHMM(start + f.slotMin),
          roomId: room.rowKey,
          roomNumber: room.number,
          stayId: room.stayId,
          by: R.chance(0.7) ? 'guest' : 'staff',
          at: iso(NOW - R.int(10, 600) * MIN),
        });
      };
      const slots = [];
      for (let s = toMin(f.from); s + f.slotMin <= toMin(f.to); s += f.slotMin) slots.push(s);
      // La chambre vitrine a un créneau demain dans la première installation.
      const showSlot = date !== now.date && f === facilities[0] ? slots[Math.floor(slots.length / 2)] : null;
      for (const s of slots) {
        let places = f.capacity === 1 ? (R.chance(0.45) ? 1 : 0) : R.chance(0.6) ? R.int(1, f.capacity - 1) : 0;
        let place = 0;
        if (s === showSlot) {
          book(showRoom, s, place++);
          places = Math.max(0, places - 1);
        }
        for (let k = 0; k < places; k++) {
          const room = R.pick(occupied.filter((r) => !used.has(r.stayId) && r !== showRoom));
          if (room) book(room, s, place++);
        }
      }
    }
  }

  // Carte : numéros de chambre → identifiants, puis le même contrôle et les mêmes traductions que l'API.
  const idByNumber = new Map(rooms.map((r) => [r.number, r.rowKey]));
  const plan = {
    floors: H.plan.map((f, i) => ({
      id: `f${i}`,
      ...f,
      cells: f.cells.map(({ n, ...c }) => (c.t === 'room' ? { ...c, r: idByNumber.get(n) } : c)),
    })),
  };
  const planJson = await cachedLabels(cleanPlan(plan, new Set(rooms.map((r) => r.rowKey))));

  // Pannes : une chambre libre hors service (climatisation), une réparation en cours, quelques réparées.
  const repairs = [];
  const free = rooms.filter((r) => !r.stayId && r !== showRoom);
  const someone = () => R.pick(staff).name;
  const addRepair = (room, text, place, status, daysAgo, { oos = false, notes = [] } = {}) => {
    const at = NOW - daysAgo * 864e5 - R.int(0, 300) * MIN;
    const by = someone();
    const history = [{ status: 'open', at: iso(at), by }];
    notes.forEach(([st, note, h], i) => history.push({ status: st, at: iso(at + (i + 1) * h * 3600e3), by: someone(), note }));
    repairs.push({
      partitionKey: H.id,
      rowKey: recentKey(at, R.salt()),
      text,
      roomId: room?.rowKey || '',
      roomNumber: room?.number || '',
      place,
      photo: '',
      status,
      outOfService: !!room && oos,
      reportedAt: iso(at),
      reportedBy: by,
      requestId: '',
      history: JSON.stringify(history),
    });
    if (room && oos && status !== 'done') room.outOfService = true;
  };
  if (free.length) addRepair(free[0], 'エアコンが冷えない（異音あり）', '', 'doing', 1, { oos: true, notes: [['doing', '業者に連絡済。明日10時に点検予定', 2]] });
  addRepair(R.pick(rooms), 'シャワーの水圧が弱い', '', 'open', 0);
  addRepair(null, '廊下の電球が切れている', '3階廊下', 'open', 2);
  addRepair(R.pick(rooms), 'テレビのリモコンが反応しない', '', 'done', 6, { notes: [['done', '電池交換で解決', 3]] });
  addRepair(R.pick(rooms), '洗面台の排水が遅い', '', 'done', 12, { notes: [['doing', '業者手配', 4], ['done', 'パイプ清掃済', 26]] });

  await save('rooms', rooms);
  await save('events', events);
  await save('cleanings', cleanings);
  await save('requests', requests);
  await save('messages', messages);
  await save('hotelinfo', info);
  // Coupons : ouvertures et utilisations des 30 derniers jours (une par séjour et par jour, comme dans l'app).
  const views = [];
  const uses = [];
  const LANGS = ['en', 'en', 'zh', 'zh-Hant', 'ko', 'fr', 'th', 'en', 'es', 'de'];
  for (const it of info) {
    for (const p of JSON.parse(it.places)) {
      if (!p.coupon) continue;
      for (let d = 29; d >= 0; d--) {
        for (let k = R.int(0, 5); k > 0; k--) {
          const stayId = `demo-${R.int(100000, 999999)}`;
          const at = jst(d, R.int(9, 20), R.int(0, 59));
          if (at > NOW) continue;
          const date = local(at).date;
          views.push({ partitionKey: H.id, rowKey: `${date}|${stayId}|${it.rowKey}|${p.name}`, date, info: it.rowKey, name: p.name, shopId: p.shopId || '' });
          if (p.shopId && R.chance(0.45)) uses.push({ partitionKey: H.id, rowKey: `${p.shopId}|${stayId}`, shopId: p.shopId, stayId, date, at: iso(at + R.int(5, 90) * 60e3), info: it.rowKey, name: p.name, lang: LANGS[R.int(0, LANGS.length - 1)] });
        }
      }
    }
  }
  await save('shops', shops);
  await save('couponviews', views);
  await save('couponuses', uses);
  merchantLinks.push(...shops.map((sh) => `${sh.name} (PIN ${sh.pin}) → http://localhost:5180/m/${sh.rowKey}.${sh.key}`));
  await save('facilities', facilities);
  await save('products', products);

  // Arrivées prévues (comme un import CSV du PMS) : départs du jour parmi les chambres occupées,
  // arrivées du jour dans les chambres libres. Sans nom de client.
  const today = local(NOW).date;
  const dayAfter = (n) => local(NOW + n * 864e5).date;
  const NOTES = ['', '', '', '夕食 18:30', '誕生日', '到着 21時ごろ', 'ベビーベッド', '禁煙希望'];
  const arrivals = [];
  for (const room of rooms) {
    const lang = R.chance(0.6) ? R.weighted(GUEST_LANG_WEIGHTS) : '';
    const base = { partitionKey: H.id, roomId: room.rowKey, roomNumber: room.number, lang, note: R.pick(NOTES), importedAt: iso(NOW - 3 * 3600e3), importedBy: R.pick(front).name };
    if (room.stayId) {
      const arrival = local(Date.parse(room.stayStartedAt)).date;
      const departure = R.chance(0.35) ? today : dayAfter(R.int(1, 3));
      if (departure > arrival) arrivals.push({ ...base, rowKey: `${arrival}_${room.rowKey}`, arrival, departure, guests: R.int(1, 3), lang: room.guestLang || lang });
    } else if (R.chance(0.4)) {
      arrivals.push({ ...base, rowKey: `${today}_${room.rowKey}`, arrival: today, departure: dayAfter(R.int(1, 3)), guests: R.int(1, 4) });
    }
  }
  await save('arrivals', arrivals);

  // Enquête de fin de séjour : environ un client sur trois répond, sur 45 jours. Notes surtout bonnes,
  // propreté et accueil proches de la note du séjour ; un commentaire une fois sur deux.
  const surveys = [];
  const near = (n) => Math.max(1, Math.min(5, n + R.pick([-1, 0, 0, 0, 1])));
  for (let d = 45; d >= 1; d--) {
    const n = Math.round(rooms.length * (0.04 + R.int(0, 6) / 100));
    for (let i = 0; i < n; i++) {
      const room = R.pick(rooms);
      const lang = R.weighted(GUEST_LANG_WEIGHTS);
      // Le commentaire négatif est plus rare que les autres.
      const c = R.chance(0.5) ? SURVEY_COMMENTS[R.weighted([[0, 3], [1, 3], [2, 3], [3, 3], [4, 2], [5, 1]])] : null;
      const overall = c ? c.overall : R.weighted([[5, 45], [4, 35], [3, 13], [2, 5], [1, 2]]);
      const at = iso(jst(d, R.int(7, 10), R.int(0, 59)));
      surveys.push({
        partitionKey: H.id,
        rowKey: `s_demo_${d}_${i}_${R.salt()}`,
        roomId: room.rowKey,
        roomNumber: room.number,
        overall,
        clean: near(overall),
        ...(R.chance(0.9) ? { staff: near(overall) } : {}),
        comment: c ? c.text[lang] : '',
        lang,
        tr: JSON.stringify(c ? trOf(c.text, lang, STAFF_LANGS) : {}),
        firstAt: at,
        at,
      });
    }
  }
  await save('surveys', surveys);
  await save('repairs', repairs);

  // Affluence déclarée par le staff (大浴場…) : quelques lieux mis à jour il y a peu, un autre trop ancien.
  const CROWD = {
    'hdemo-asakusa': [['bath_m', 'some', 25], ['bath_f', 'free', 40], ['laundry', 'busy', 10], ['breakfast', 'free', 300]],
    'hdemo-komorebi': [['bath', 'free', 15]],
  };
  const crowd = (CROWD[H.id] || [['bath_m', 'free', 20], ['bath_f', 'some', 35], ['outdoor', 'busy', 12], ['sauna', 'closed', 90]]).map(
    ([kind, status, minAgo]) => ({ kind, status, at: iso(NOW - minAgo * MIN), by: R.pick(staff).name }),
  );
  await save('bookings', bookings);
  await save('hotels', [
    { partitionKey: 'hotel', rowKey: H.id, name: H.name, ownerId: DIRECTOR, timingMode: H.timingMode, survey: true, glossary: JSON.stringify(H.glossary || []), crowd: JSON.stringify(crowd), phone: H.phone || '', extension: H.extension || '', plan: planJson, createdAt: iso(NOW - 60 * 864e5), demo: true },
  ]);

  return {
    name: H.name,
    rooms: rooms.length,
    occupied: occupied.length,
    staff: staff.length,
    cleanings: cleanings.length,
    requests: requests.length,
    open: requests.filter((r) => r.status === 'open').length,
    messages: messages.length,
    bookings: bookings.length,
    show: { number: showRoom.number, url: `${BASE_URL}/r/${showRoom.code}`, pin: showRoom.stayPin },
  };
}

/* --------------------------------- Main --------------------------------- */

const existing = await getOne('users', 'user', DIRECTOR);
if (existing && !existing.demo) {
  console.error(`Le compte « ${DIRECTOR} » existe déjà et n'est pas un compte de démo : rien n'a été modifié.`);
  process.exit(1);
}

console.log(`Base : ${IS_LOCAL ? 'Azurite (local)' : 'Azure (distante)'} · nouvelles traductions : ${translationEnabled() ? 'Translator' : 'non'}`);

// 1. Effacer l'ancienne démo : les hôtels fictifs, et ceux créés à la main avec le compte de démo.
const owned = (await listAll('hotels', odata`PartitionKey eq 'hotel'`)).filter((h) => h.ownerId === DIRECTOR).map((h) => h.rowKey);
const hotelIds = new Set([...HOTELS.map((h) => h.id), ...owned]);
for (const id of hotelIds) await wipeHotel(id);
const oldStaff = (await listAll('users', odata`PartitionKey eq 'user'`)).filter((u) => u.role === 'staff' && (hotelIds.has(u.hotelId) || u.demo));
await batch('users', oldStaff, 'delete');

// 2. Recréer.
await save('users', [
  { partitionKey: 'user', rowKey: DIRECTOR, name: 'デモ 支配人', role: 'director', hash: hashPassword(DIRECTOR_PASSWORD), createdAt: iso(NOW - 60 * 864e5), demo: true },
]);
const staffHash = hashPassword(STAFF_PASSWORD);
const results = [];
const merchantLinks = [];
for (const H of HOTELS) results.push(await seedHotel(H, staffHash));

if (cacheChanged) writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 2) + '\n');

console.log('');
for (const r of results) {
  console.log(`${r.name}`);
  console.log(`  ${r.rooms} chambres (${r.occupied} occupées), ${r.staff} employés, ${r.cleanings} ménages en historique`);
  console.log(`  ${r.requests} demandes (${r.open} ouvertes), ${r.messages} messages, ${r.bookings} réservations`);
  console.log(`  vue client : chambre ${r.show.number} → ${r.show.url} (code séjour ${r.show.pin})`);
}
if (merchantLinks.length) console.log(`\nPages commerçant :\n  ${merchantLinks.join('\n  ')}`);
console.log('\nDémo prête. Identifiants : scripts/seed-demo/README.md');
