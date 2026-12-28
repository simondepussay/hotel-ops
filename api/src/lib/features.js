// Fonctions facultatives de l'hôtel, que le director allume ou éteint dans 設定 (« シンプル » → « フル »).
// Toujours là, sans réglage : chambres et ménage, demandes, chat, infos de l'hôtel, annonces d'urgence.
// `timingMode`, `inspection` et `survey` ont leur propre champ sur l'hôtel (plus anciens que cette liste).
// Éteindre une fonction la cache (staff et client) mais n'efface rien : tout revient en la rallumant.
export const FEATURES = ['arrivals', 'bookings', 'crowd', 'shop', 'map', 'lost', 'repairs', 'stats', 'ai', 'game'];

export const cleanFeatures = (list) => JSON.stringify(FEATURES.filter((f) => Array.isArray(list) && list.includes(f)));

// Un hôtel créé avant ce réglage garde tout. Un nouvel hôtel commence en « シンプル » (liste vide).
export function featuresOf(h) {
  if (h.features === undefined || h.features === null) return [...FEATURES];
  try {
    const list = JSON.parse(h.features);
    return FEATURES.filter((f) => list.includes(f));
  } catch {
    return [...FEATURES];
  }
}
export const has = (h, feature) => featuresOf(h).includes(feature);
