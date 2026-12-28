// Garde-fous des hôtels de démo (functions/demo.js) : fin après 24 h, et un nombre limité d'écritures,
// car chaque message coûte une traduction. Sans effet sur un vrai hôtel ou un vrai compte.
import { merge } from './db.js';
import { HttpError } from './http.js';

export const DEMO_WRITES = 80;

/** `e` : le compte (staff) ou l'hôtel (client) de démo, tel que lu dans la base. */
export async function demoGuard(table, e, method) {
  if (!e?.demoUntil) return;
  if (e.demoUntil < Date.now()) throw new HttpError(401, 'demo_over');
  if (method === 'GET') return;
  if ((e.writes || 0) >= DEMO_WRITES) throw new HttpError(429, 'demo_limit');
  await merge(table, { partitionKey: e.partitionKey, rowKey: e.rowKey, writes: (e.writes || 0) + 1 });
}
