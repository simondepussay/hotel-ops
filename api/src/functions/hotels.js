import { cleanAi, readAi } from '../lib/ai.js';
import { glossaryOf, cleanGlossary, translate, GLOSSARY_MAX, EXTRA_STAFF_LANGS } from '../lib/translate.js';
import { setPlaces } from '../lib/crowd.js';
import { announceCrowd } from './crowd.js';
import { route, need, str, HttpError } from '../lib/http.js';
import { get, put, merge, insert, list, remove, newId } from '../lib/db.js';
import { requireUser, hashPassword, JOBS, jobOf } from '../lib/auth.js';
import { loadHotel, publicHotel, publicRoom, cleanPhone, cleanExtension } from '../lib/model.js';
import { USERNAME } from './auth.js';
import { cleanPlan, translateLabels } from './map.js';
import { todayPlans } from './arrivals.js';
import { cleanFeatures, has } from '../lib/features.js';

// Liste des hôtels visibles : ceux du director, ou l'hôtel du staff.
route('hotels-list', ['GET'], 'hotels', async ({ request }) => {
  const user = await requireUser(request);
  if (user.role === 'staff') {
    const h = await get('hotels', 'hotel', user.hotelId);
    return { hotels: h ? [publicHotel(h)] : [] };
  }
  const all = await list('hotels', 'hotel');
  return { hotels: all.filter((h) => h.ownerId === user.sub).map(publicHotel) };
});

route('hotels-create', ['POST'], 'hotels', async ({ request, body }) => {
  const user = await requireUser(request, 'director');
  if (user.demo) throw new HttpError(403, 'forbidden'); // une démo n'a que son hôtel
  const hotel = {
    partitionKey: 'hotel',
    rowKey: newId('h'),
    name: str(need(body.name), 80),
    ownerId: user.sub,
    timingMode: false,
    features: '[]', // « シンプル » : le director allume le reste quand il en a besoin
    createdAt: new Date().toISOString(),
  };
  await put('hotels', hotel);
  return { hotel: publicHotel(hotel) };
});

// Détail d'un hôtel avec ses chambres (et son équipe pour le director).
route('hotels-get', ['GET'], 'hotels/{hotelId}', async ({ request, params }) => {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  const plans = has(hotel, 'arrivals') ? await todayPlans(hotel.rowKey) : {}; // arrivées / départs du jour (import CSV)
  const rooms = (await list('rooms', hotel.rowKey)).map((r) => ({ ...publicRoom(r, user), plan: plans[r.rowKey] || null }));
  rooms.sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }));
  let staff;
  if (user.role === 'director') {
    const users = await list('users', 'user');
    staff = users
      .filter((u) => u.hotelId === hotel.rowKey && u.role === 'staff')
      .map((u) => ({ username: u.rowKey, name: u.name, job: jobOf(u), disabled: !!u.disabled }));
  }
  // `me` : rôle et métier relus à l'instant, pour que l'app montre les bons onglets même si le director vient de changer le métier.
  return { hotel: publicHotel(hotel), rooms, staff, me: { role: user.role, job: user.job } };
});

route('hotels-update', ['PATCH'], 'hotels/{hotelId}', async ({ request, context, params, body }) => {
  const user = await requireUser(request, 'director');
  const hotel = await loadHotel(params.hotelId, user);
  const patch = { partitionKey: 'hotel', rowKey: hotel.rowKey };
  if (body.name !== undefined) patch.name = str(body.name, 80);
  if (body.timingMode !== undefined) patch.timingMode = !!body.timingMode;
  if (body.inspection !== undefined) patch.inspection = !!body.inspection;
  if (body.survey !== undefined) patch.survey = !!body.survey;
  if (body.features !== undefined) patch.features = cleanFeatures(body.features);
  // Réponses de l'IA dans le chat (voir lib/ai.js) : mode, délai le jour, plage de nuit.
  if (body.ai !== undefined) patch.ai = cleanAi(body.ai, readAi(hotel));
  if (Array.isArray(body.staffLangs)) patch.staffLangs = JSON.stringify(EXTRA_STAFF_LANGS.filter((l) => body.staffLangs.includes(l)));
  // Noms propres de l'hôtel pour la traduction (voir lib/translate.js). Valent pour les textes traduits ensuite.
  if (body.glossary !== undefined) patch.glossary = JSON.stringify(cleanGlossary(body.glossary));
  if (body.crowdPlaces !== undefined) patch.crowd = JSON.stringify(setPlaces(hotel, body.crowdPlaces));
  // Un champ vide efface le numéro ; un numéro mal formé est refusé plutôt qu'enregistré en silence.
  if (body.phone !== undefined) {
    patch.phone = cleanPhone(body.phone);
    if (!patch.phone && String(body.phone).trim()) throw new HttpError(400, 'bad_phone');
  }
  if (body.extension !== undefined) {
    patch.extension = cleanExtension(body.extension);
    if (!patch.extension && String(body.extension).trim()) throw new HttpError(400, 'bad_phone');
  }
  // La carte passe par le même contrôle que PUT hotels/{id}/map (functions/map.js).
  if (body.plan !== undefined) {
    const roomIds = new Set((await list('rooms', hotel.rowKey)).map((r) => r.rowKey));
    patch.plan = await translateLabels(cleanPlan(body.plan, roomIds), hotel.plan, context.log, glossaryOf(hotel));
  }
  await merge('hotels', patch);
  if (patch.crowd !== undefined) await announceCrowd(hotel.rowKey, context.log);
  return { hotel: publicHotel({ ...hotel, ...patch }) };
});

// Le director crée les comptes staff (identifiant + mot de passe, sans e-mail).
route('staff-create', ['POST'], 'hotels/{hotelId}/staff', async ({ request, params, body }) => {
  const user = await requireUser(request, 'director');
  const hotel = await loadHotel(params.hotelId, user);
  const username = str(body.username, 32).toLowerCase();
  const password = String(body.password ?? '');
  if (!USERNAME.test(username)) throw new HttpError(400, 'bad_username');
  if (password.length < 6) throw new HttpError(400, 'weak_password');
  try {
    await insert('users', {
      partitionKey: 'user',
      rowKey: username,
      name: str(body.name, 60) || username,
      role: 'staff',
      job: JOBS[body.job] ? body.job : 'front',
      hotelId: hotel.rowKey,
      hash: hashPassword(password),
      createdAt: new Date().toISOString(),
    });
  } catch (e) {
    if (e.statusCode === 409) throw new HttpError(409, 'username_taken');
    throw e;
  }
  return { ok: true };
});

route('staff-delete', ['DELETE'], 'hotels/{hotelId}/staff/{username}', async ({ request, params }) => {
  const user = await requireUser(request, 'director');
  const hotel = await loadHotel(params.hotelId, user);
  const target = await get('users', 'user', params.username);
  if (!target || target.role !== 'staff' || target.hotelId !== hotel.rowKey) throw new HttpError(404, 'not_found');
  await remove('users', 'user', target.rowKey);
  return { ok: true };
});

// Le director change le métier d'un employé et/ou lui choisit un nouveau mot de passe.
// Un nouveau mot de passe augmente la version `pv`, ce qui déconnecte l'employé sur tous ses appareils.
// Le métier, lui, est relu à chaque requête (currentUser) : il compte tout de suite, sans reconnexion.
route('staff-update', ['PATCH'], 'hotels/{hotelId}/staff/{username}', async ({ request, params, body }) => {
  const user = await requireUser(request, 'director');
  const hotel = await loadHotel(params.hotelId, user);
  const target = await get('users', 'user', params.username);
  if (!target || target.role !== 'staff' || target.hotelId !== hotel.rowKey) throw new HttpError(404, 'not_found');
  const patch = { partitionKey: 'user', rowKey: target.rowKey };
  if (body.job !== undefined) {
    if (!JOBS[body.job]) throw new HttpError(400, 'bad_job');
    patch.job = body.job;
  }
  if (body.password !== undefined) {
    const password = String(body.password ?? '');
    if (password.length < 6) throw new HttpError(400, 'weak_password');
    patch.hash = hashPassword(password);
    patch.pv = (target.pv || 0) + 1;
  }
  await merge('users', patch);
  return { ok: true, job: patch.job || jobOf(target) };
});

// Essai du dictionnaire : le director écrit une phrase et voit ce que reçoivent un client anglais
// et un client taïwanais, avec le dictionnaire en cours d'édition (pas encore enregistré).
route('glossary-test', ['POST'], 'hotels/{hotelId}/glossary-test', async ({ request, context, params, body }) => {
  const user = await requireUser(request, 'director');
  await loadHotel(params.hotelId, user);
  const text = str(need(body.text), 300);
  if (!text) throw new HttpError(400, 'bad_request');
  const glossary = cleanGlossary(body.glossary);
  const { from, tr } = await translate(text, ['en', 'zh-Hant', 'ko'], { log: context.log, glossary });
  return { from, tr, max: GLOSSARY_MAX };
});
