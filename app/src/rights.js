// Ce que chaque métier du staff peut faire. Même table que l'API (api/src/lib/auth.js) :
// l'app s'en sert seulement pour cacher ce qui est inutile, c'est l'API qui refuse vraiment.
export const JOBS = {
  front: ['clean', 'requests', 'front'],
  housekeeping: ['clean', 'requests'],
  manager: ['clean', 'requests', 'front', 'manage'],
};
export const JOB_ICONS = { front: 'bell', housekeeping: 'broom', manager: 'badge' };

// `me` = { role, job } tel que renvoyé par l'API.
export function can(me, right) {
  if (!me) return false;
  if (me.role === 'director') return true;
  return (JOBS[me.job] || JOBS.front).includes(right);
}
