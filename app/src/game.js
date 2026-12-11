/**
 * Mini-jeu pour patienter : « paires » sur le thème de la chambre d'hôtel.
 * 16 cartes face cachée, 8 paires d'objets (clé, serviette, thé…). On retourne deux cartes :
 * si elles sont pareilles, elles restent visibles ; sinon, elles se recachent.
 * Tout se passe dans le navigateur : aucun appel à l'API, rien n'est envoyé à l'hôtel.
 * Le meilleur score (le moins de coups) est gardé dans le navigateur du client.
 */
import { h, fill, store } from './dom.js';
import { icon } from './icons.js';

// Les 8 objets, dans le même ordre que la liste `gameItems` des textes (i18n/guest.js).
const ITEMS = ['key', 'towel', 'cup', 'bath', 'bed', 'bell', 'utensils', 'wifi'];
const BEST = 'hotelops.game.best';

// Mélange de Fisher-Yates : chaque ordre a la même chance de sortir.
function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Dessine le jeu dans `box`. `gt(clé)` est la fonction de traduction du client.
 * Renvoie une fonction `stop()` qui annule un retournement en attente (quand le client quitte l'écran).
 */
export function pairsGame(box, gt) {
  const names = gt('gameItems').split('|');
  let cards, open, moves, found, lock, waiting;

  function start() {
    cards = shuffle([...ITEMS, ...ITEMS]).map((item, i) => ({ id: i, item, shown: false, done: false }));
    open = []; // cartes retournées dans ce coup (0, 1 ou 2)
    moves = 0;
    found = 0;
    lock = false;
    draw();
  }

  function flip(card) {
    if (lock || card.shown || card.done) return;
    card.shown = true;
    open.push(card);
    if (open.length === 2) {
      moves++;
      const [a, b] = open;
      if (a.item === b.item) {
        a.done = b.done = true;
        found++;
        open = [];
        if (found === ITEMS.length) {
          const best = Number(store(BEST)) || 0;
          if (!best || moves < best) store(BEST, String(moves));
        }
      } else {
        // On laisse voir les deux cartes un instant avant de les recacher.
        lock = true;
        waiting = setTimeout(() => {
          a.shown = b.shown = false;
          open = [];
          lock = false;
          draw();
        }, 900);
      }
    }
    draw();
  }

  function draw() {
    const best = Number(store(BEST)) || 0;
    const won = found === ITEMS.length;
    fill(
      box,
      h('p', { class: 'g-game-how' }, gt('gameHow')),
      h(
        'p',
        { class: 'g-game-score', role: 'status' },
        h('span', null, `${gt('gameMoves')} : ${moves}`),
        h('span', null, `${gt('gamePairs')} : ${found} / ${ITEMS.length}`),
        best ? h('span', null, `${gt('gameBest')} : ${best}`) : null,
      ),
      h(
        'div',
        { class: 'g-game-grid' },
        cards.map((c, i) => {
          const visible = c.shown || c.done;
          const name = names[ITEMS.indexOf(c.item)] || c.item;
          return h(
            'button',
            {
              type: 'button',
              class: 'g-game-card' + (visible ? ' shown' : '') + (c.done ? ' done' : ''),
              'aria-label': visible ? name : `${gt('gameCard')} ${i + 1}`,
              'aria-pressed': String(visible),
              disabled: c.done,
              onClick: () => flip(c),
            },
            visible ? icon(c.item, 30) : icon('sparkle', 22),
          );
        }),
      ),
      won
        ? h(
            'div',
            { class: 'g-card g-game-win', role: 'status' },
            h('strong', null, gt('gameWin').replace('{n}', moves)),
            h('button', { type: 'button', class: 'g-primary', onClick: start }, icon('undo', 18), gt('gameAgain')),
          )
        : null,
    );
  }

  start();
  return () => clearTimeout(waiting);
}
