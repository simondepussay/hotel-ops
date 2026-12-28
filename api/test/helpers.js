// Outils des tests : la vraie API (mêmes routes, même base) sur un Azurite jetable.
// Rien ne sort de la machine : pas de traduction, d'IA, de temps réel ni de notification (clés vidées).
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { connect } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = { blob: 11000, queue: 11001, table: 11002 }; // pas ceux du développement (10000 à 10002)
const KEY = 'Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw=='; // clé publique d'Azurite
const here = fileURLToPath(new URL('.', import.meta.url));

for (const k of Object.keys(process.env)) if (/^(TRANSLATOR|AI|WEBPUBSUB|WEB_PUBSUB|VAPID|ALERT)_/.test(k)) delete process.env[k];
process.env.AUTH_SECRET = 'secret-des-tests';
process.env.DEMO_KEY = 'cle-de-demo-pour-les-tests';
process.env.TABLES_CONNECTION =
  `DefaultEndpointsProtocol=http;AccountName=devstoreaccount1;AccountKey=${KEY};` +
  `BlobEndpoint=http://127.0.0.1:${PORT.blob}/devstoreaccount1;TableEndpoint=http://127.0.0.1:${PORT.table}/devstoreaccount1;`;

const opens = (port) =>
  new Promise((ok) => {
    const s = connect(port, '127.0.0.1');
    s.once('connect', () => (s.destroy(), ok(true)));
    s.once('error', () => ok(false));
  });

let routes;

/** Démarre la base et charge toutes les routes. Renvoie la fonction qui arrête tout. */
export async function start() {
  if (await opens(PORT.table)) throw new Error(`Le port ${PORT.table} est déjà pris : un Azurite de test tourne encore ?`);
  const bin = join(here, '../../node_modules/.bin/azurite');
  const db = spawn(bin, ['--silent', '--inMemoryPersistence', '--skipApiVersionCheck', '--blobPort', PORT.blob, '--queuePort', PORT.queue, '--tablePort', PORT.table], { stdio: 'ignore' });
  for (let i = 0; !((await opens(PORT.table)) && (await opens(PORT.blob))); i++) {
    if (i > 150) throw new Error('Azurite ne démarre pas');
    await new Promise((r) => setTimeout(r, 100));
  }
  // Hors d'Azure, @azure/functions affiche un avertissement par route : inutile ici.
  const warn = console.warn;
  console.warn = () => {};
  for (const f of readdirSync(join(here, '../src/functions'))) if (f.endsWith('.js')) await import(`../src/functions/${f}`);
  console.warn = warn;
  ({ routes } = await import('../src/lib/http.js'));
  return () => db.kill();
}

function match(method, path) {
  const parts = path.split('/');
  for (const r of routes) {
    const want = r.route.split('/');
    if (!r.methods.includes(method) || want.length !== parts.length) continue;
    const params = {};
    if (want.every((w, i) => (w.startsWith('{') ? ((params[w.slice(1, -1)] = decodeURIComponent(parts[i])), true) : w === parts[i]))) return { r, params };
  }
  throw new Error(`Aucune route pour ${method} ${path}`);
}

/** Appelle une route comme le ferait le navigateur. `as` : jeton staff ; `guest` : jeton client. */
export async function call(method, url, { as, guest, body } = {}) {
  const [path, query] = url.split('?');
  const { r, params } = match(method, path);
  const headers = new Headers();
  if (as) headers.set('x-hotel-token', as);
  if (guest) headers.set('x-guest-token', guest);
  const errors = [];
  const request = { method, url: `http://test/api/${url}`, headers, params, query: new URLSearchParams(query), json: async () => JSON.parse(JSON.stringify(body ?? {})) };
  const res = await r.handler(request, { log() {}, error: (e) => errors.push(e) });
  if (errors.length) throw errors[0]; // une erreur 500 fait toujours échouer le test
  return { status: res.status, body: res.jsonBody, raw: res.body, headers: res.headers };
}

/** Appel qui doit réussir : renvoie directement les données. */
export async function ok(...args) {
  const res = await call(...args);
  if (res.status !== 200) throw new Error(`${args[0]} ${args[1]} → ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}

let n = 0;
/** Un hôtel complet : director, trois métiers, deux chambres, un client installé dans la première. */
export async function hotel() {
  const id = `t${++n}`;
  const password = 'mot-de-passe-de-test';
  const director = (await ok('POST', 'auth/register', { body: { username: `${id}.dir`, password, name: 'Directeur' } })).token;
  const h = (await ok('POST', 'hotels', { as: director, body: { name: `Hôtel ${id}` } })).hotel;
  const staff = {};
  for (const job of ['front', 'housekeeping', 'manager']) {
    await ok('POST', `hotels/${h.id}/staff`, { as: director, body: { username: `${id}.${job}`, password, name: job, job } });
    staff[job] = (await ok('POST', 'auth/login', { body: { username: `${id}.${job}`, password } })).token;
  }
  await ok('POST', `hotels/${h.id}/rooms`, { as: director, body: { numbers: ['101', '102'] } });
  const { rooms } = await ok('GET', `hotels/${h.id}`, { as: director });
  const [room, other] = rooms;
  const { pin, guest } = await checkin(room, staff.front);
  return { id: h.id, prefix: id, password, director, ...staff, room, other, pin, guest };
}

/** Arrivée d'un client : renvoie son code et son jeton. */
export async function checkin(room, front) {
  const pin = (await ok('POST', `r/${room.code}/checkin`, { as: front })).room.stayPin;
  return { pin, guest: (await ok('POST', `r/${room.code}/join`, { body: { pin, lang: 'en' } })).token };
}

/** Une vraie petite image PNG (1 × 1). */
export const PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
