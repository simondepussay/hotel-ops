// Dessin d'un étage de la carte : un quadrillage vu de haut, utilisé par l'éditeur du director,
// la vue des chambres du staff et l'écran du client. Chaque écran décide de ce qu'il met dans les cases.
import { h } from './dom.js';
import { icon } from './icons.js';

// Types de lieux (mêmes noms que PLACES dans api/src/functions/map.js) et leur icône.
export const PLACE_ICONS = {
  front: 'bell',
  bath: 'bath',
  restaurant: 'utensils',
  elevator: 'elevator',
  stairs: 'stairs',
  toilet: 'toilet',
  exit: 'door',
  exitTo: 'arrow', // sortie vers un autre lieu : le nom de la destination est dans `label`
  shop: 'shop',
  vending: 'cup',
  other: 'info',
};

/**
 * Quadrillage d'un étage.
 * `renderCell(cell, x, y)` renvoie l'élément d'une case (`cell` vaut undefined pour une case vide).
 * Le quadrillage défile sur le côté s'il est plus large que l'écran.
 */
export function mapGrid(floor, renderCell, { label, size = 48 } = {}) {
  const at = new Map(floor.cells.map((c) => [`${c.x},${c.y}`, c]));
  const cells = [];
  for (let y = 0; y < floor.rows; y++) {
    for (let x = 0; x < floor.cols; x++) cells.push(renderCell(at.get(`${x},${y}`), x, y));
  }
  return h(
    'div',
    { class: 'map-scroll' },
    h(
      'div',
      {
        class: 'map-grid',
        role: 'group',
        'aria-label': label || floor.name,
        style: `grid-template-columns: repeat(${floor.cols}, ${size}px); grid-auto-rows: ${size}px;`,
      },
      cells,
    ),
  );
}

// Nom d'un lieu à afficher : « Sortie vers l'annexe » pour exitTo, le nom libre pour « autre ».
// `tr(clé)` est la fonction de traduction de l'écran (staff ou client), `lang` sa langue :
// le nom libre est montré traduit (traduction faite par l'API à l'enregistrement), sinon tel quel.
export function placeName(cell, tr, lang) {
  const label = (lang && (cell.tr?.[lang] ?? (lang === 'zh-Hant' ? cell.tr?.zh : null))) || cell.label;
  if (cell.t === 'exitTo') return tr('exitToFmt').replace('{x}', label || '…');
  return label || tr('place_' + cell.t);
}

// Contenu d'une case « lieu » : son icône, et son nom libre s'il en a un (traduit dans `lang` si possible).
export function placeContent(cell, lang) {
  const label = (lang && (cell.tr?.[lang] ?? (lang === 'zh-Hant' ? cell.tr?.zh : null))) || cell.label;
  return [icon(PLACE_ICONS[cell.t] || 'info', 20), label ? h('small', null, label) : null];
}
