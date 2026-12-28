// Animations : elles montrent ce qui vient de changer, jamais un simple rafraîchissement.
// L'app redessine souvent ses listes (temps réel, toutes les 15 à 20 secondes) : sans ce contrôle,
// tout rebougerait à chaque fois. Le style est dans style.css (« Animations »), qui coupe tout
// quand la personne a demandé moins de mouvement dans les réglages de son appareil.

const ENTER_MS = 900;
const timers = new WeakMap();

/** Le contenu de `el` arrive en douceur : à appeler quand on change d'écran ou d'onglet. */
export function enter(el) {
  el.classList.remove('enter');
  void el.offsetWidth; // oblige le navigateur à relancer l'animation
  el.classList.add('enter');
  clearTimeout(timers.get(el));
  timers.set(el, setTimeout(() => el.classList.remove('enter'), ENTER_MS));
}

/**
 * Suit des valeurs d'un dessin à l'autre. `changed(clé, valeur)` renvoie vrai si la clé est nouvelle
 * ou si sa valeur a changé depuis le dessin précédent ; toujours faux pendant le tout premier dessin.
 * Pour une liste qui peut être vide, appeler aussi `changed('')` à chaque dessin.
 */
export function changes() {
  const seen = new Map();
  let ready = false;
  return (key, value = true) => {
    const is = ready && seen.get(key) !== value;
    seen.set(key, value);
    if (!ready) setTimeout(() => (ready = true), 0);
    return is;
  };
}

/** Fait sortir un élément avant qu'il disparaisse de la liste. */
export function leave(el) {
  if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return Promise.resolve();
  el.classList.add('leaving');
  return new Promise((done) => setTimeout(done, 220));
}

/** Vrai la première fois qu'on montre cette valeur (une confirmation, une annonce), faux ensuite. */
export function once() {
  let last = null;
  return (value) => {
    const is = !!value && value !== last;
    last = value;
    return is;
  };
}
