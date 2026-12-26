// Affluence des lieux partagés (大浴場, sauna, laverie…), déclarée par le staff d'un bouton.
// Les concurrents utilisent des caméras ; ici un employé qui passe devant suffit.
// Lieux prédéfinis (noms écrits à la main dans les 11 langues, pas de traduction automatique) :
// le director choisit ceux de son hôtel dans 設定. Rangé sur l'hôtel (`crowd`, JSON).
export const CROWD_PLACES = ['bath', 'bath_m', 'bath_f', 'outdoor', 'sauna', 'laundry', 'breakfast'];
export const CROWD_STATUS = ['free', 'some', 'busy', 'closed'];

export function readCrowd(h) {
  try {
    const c = JSON.parse(h.crowd || '[]');
    return Array.isArray(c) ? c.filter((p) => CROWD_PLACES.includes(p.kind)) : [];
  } catch {
    return [];
  }
}

// Nouvelle liste de lieux : garde l'état déjà déclaré des lieux conservés, dans l'ordre choisi.
export function setPlaces(h, kinds) {
  const old = new Map(readCrowd(h).map((p) => [p.kind, p]));
  const list = [...new Set((Array.isArray(kinds) ? kinds : []).filter((k) => CROWD_PLACES.includes(k)))];
  return list.map((kind) => old.get(kind) || { kind, status: '', at: '', by: '' });
}

// Le client ne voit pas qui a mis à jour.
export const guestCrowd = (h) => readCrowd(h).map(({ kind, status, at }) => ({ kind, status, at }));
