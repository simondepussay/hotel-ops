// Mots de passe (scrypt) et jetons signés (HMAC), sans dépendance externe.
import { scryptSync, randomBytes, timingSafeEqual, createHmac } from 'node:crypto';
import { HttpError } from './http.js';
import { get } from './db.js';
import { demoGuard } from './demo.js';

const SECRET = process.env.AUTH_SECRET;
if (!SECRET) throw new Error('AUTH_SECRET manquant');

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function checkPassword(password, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const a = Buffer.from(hash, 'hex');
  const b = scryptSync(password, salt, 64);
  return a.length === b.length && timingSafeEqual(a, b);
}

const b64 = (s) => Buffer.from(s).toString('base64url');
const sign = (data) => createHmac('sha256', SECRET).update(data).digest('base64url');

export function makeToken(payload, days = 30) {
  const body = b64(JSON.stringify({ ...payload, exp: Date.now() + days * 864e5 }));
  return `${body}.${sign(body)}`;
}

export function readToken(token) {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const expected = sign(body);
  if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    return p.exp > Date.now() ? p : null;
  } catch {
    return null;
  }
}

// Utilisateur staff/director connecté, ou null.
// Le jeton seul ne suffit pas : on relit le compte à chaque requête. Un compte supprimé ou désactivé,
// ou un mot de passe changé (version `pv` différente), coupe donc tout de suite les anciennes sessions.
export async function currentUser(request) {
  const p = readToken(request.headers.get('x-hotel-token'));
  if (!p || (p.role !== 'staff' && p.role !== 'director')) return null;
  const u = await get('users', 'user', p.sub);
  if (!u || u.disabled || u.role !== p.role || (u.pv || 0) !== (p.pv || 0)) return null;
  await demoGuard('users', u, request.method);
  return { sub: u.rowKey, demo: !!u.demo, role: u.role, job: jobOf(u), hotelId: u.hotelId || null, name: u.name, pv: u.pv || 0 };
}

/**
 * Métier d'un membre du staff, et ce qu'il a le droit de faire.
 *   clean    : changer l'état du ménage, laisser un commentaire sur une chambre
 *   requests : voir et traiter les demandes des clients (serviettes, ménage…)
 *   front    : arrivée / départ, code séjour, chat avec le client, réservations
 *   manage   : modifier les infos, les installations, la carte ; voir les statistiques
 * Le director peut tout faire. Un compte staff créé avant les métiers vaut « front » :
 * il garde exactement les droits qu'il avait.
 */
export const JOBS = {
  front: ['clean', 'requests', 'front'],
  housekeeping: ['clean', 'requests'],
  manager: ['clean', 'requests', 'front', 'manage'],
};
export const jobOf = (u) => (u.role === 'staff' ? (JOBS[u.job] ? u.job : 'front') : null);

export function can(user, right) {
  if (!user) return false;
  if (user.role === 'director') return true;
  return (JOBS[user.job] || []).includes(right);
}

export function requireRight(user, right) {
  if (!can(user, right)) throw new HttpError(403, 'forbidden');
}

export async function requireUser(request, role) {
  const u = await currentUser(request);
  if (!u) throw new HttpError(401, 'not_logged_in');
  if (role && u.role !== role) throw new HttpError(403, 'forbidden');
  return u;
}

// Le staff n'a accès qu'à son hôtel, le director qu'à ceux qu'il possède.
export function canAccessHotel(user, hotel) {
  if (!user || !hotel) return false;
  if (user.role === 'director') return hotel.ownerId === user.sub;
  return user.hotelId === hotel.rowKey;
}
