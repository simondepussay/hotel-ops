// Fonctions facultatives de l'hôtel (voir api/src/lib/features.js) et modes prêts à l'emploi.
// `timing`, `inspection` et `survey` ont leur propre champ sur l'hôtel ; ici tout se présente pareil.
export const GROUPS = [
  ['clean', [['arrivals', 'bell'], ['inspection', 'check'], ['timing', 'clock'], ['repairs', 'wrench'], ['lost', 'box']]],
  ['guest', [['bookings', 'bath'], ['shop', 'shop'], ['crowd', 'users'], ['map', 'map'], ['survey', 'star'], ['ai', 'sparkle'], ['game', 'play']]],
  ['manage', [['stats', 'chart']]],
];
export const ALL = GROUPS.flatMap(([, list]) => list.map(([k]) => k));
export const PRESETS = {
  simple: [],
  standard: ['arrivals', 'inspection', 'repairs', 'lost', 'survey', 'stats'],
  full: ALL,
};
const FIELDS = { timing: 'timingMode', inspection: 'inspection', survey: 'survey' };

export const enabled = (hotel) => ALL.filter((k) => (FIELDS[k] ? hotel[FIELDS[k]] : hotel.features.includes(k)));
export const uses = (hotel, feature) => hotel.features.includes(feature);

/** Mode correspondant à une liste de fonctions, ou « custom ». */
export function presetOf(list) {
  const same = (a) => a.length === list.length && a.every((k) => list.includes(k));
  return Object.keys(PRESETS).find((p) => same(PRESETS[p])) || 'custom';
}

/** Corps du PATCH hotels/{id} pour cette liste de fonctions. */
export function toPatch(list) {
  const patch = { features: list.filter((k) => !FIELDS[k]) };
  for (const [k, field] of Object.entries(FIELDS)) patch[field] = list.includes(k);
  return patch;
}
