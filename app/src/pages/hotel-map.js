// Onglet « Carte » de la page hôtel (director) : dessiner la carte simple de l'hôtel, étage par étage.
// Le plus rapide : « Créer automatiquement » pose toutes les chambres de chaque étage le long d'un couloir.
// Ensuite, on choisit un outil (couloir, lieu, chambre, gomme) et on touche les cases.
// Chaque changement est enregistré tout seul, une seconde après le dernier appui.
import { h, fill } from '../dom.js';
import { icon } from '../icons.js';
import { t, errText } from '../i18n/staff.js';
import { api } from '../api.js';
import { mapGrid, placeContent, placeName, PLACE_ICONS } from '../map.js';

const PLACES = Object.keys(PLACE_ICONS);
const MAX_SIDE = 20;
const byNumber = (a, b) => a.number.localeCompare(b.number, undefined, { numeric: true });

// Une carte toute faite : pour chaque étage, les chambres de part et d'autre d'un couloir,
// l'ascenseur et l'escalier aux deux bouts, la réception au premier étage.
export function autoPlan(rooms) {
  const byFloor = new Map();
  for (const r of [...rooms].sort(byNumber)) {
    const f = String(r.floor ?? '') || '1';
    if (!byFloor.has(f)) byFloor.set(f, []);
    byFloor.get(f).push(r);
  }
  const floors = [...byFloor].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }));
  return {
    floors: floors.map(([name, list], i) => {
      const perRow = Math.min(MAX_SIDE - 2, Math.max(2, Math.ceil(list.length / 2)));
      const cols = perRow + 2;
      const blocks = Math.min(6, Math.ceil(list.length / (2 * perRow)));
      const cells = [];
      for (let b = 0; b < blocks; b++) {
        const y = b * 3;
        for (let x = 0; x < cols; x++) cells.push({ x, y: y + 1, t: 'hall' });
        list.slice(b * 2 * perRow, (b + 1) * 2 * perRow).forEach((r, k) => {
          cells.push({ x: 1 + (k % perRow), y: k < perRow ? y : y + 2, t: 'room', r: r.id });
        });
      }
      // L'ascenseur et l'escalier remplacent les deux bouts du premier couloir.
      const end = (x, tt) => Object.assign(cells.find((c) => c.y === 1 && c.x === x), { t: tt });
      end(0, 'elevator');
      end(cols - 1, 'stairs');
      if (i === 0) cells.push({ x: 0, y: 0, t: 'front' });
      return { id: `f${i}`, name, cols, rows: blocks * 3, cells };
    }),
  };
}

/**
 * Dessine l'éditeur dans `body`.
 * `getData()` renvoie les données de la page hôtel ({ hotel, rooms }) ; `onSaved(plan)` les met à jour.
 */
export function drawMap(body, { hotelId, getData, onSaved, isCurrent }) {
  const data = getData();
  let plan = structuredClone(data.hotel.plan || { floors: [] });
  let fi = 0; // étage affiché
  let tool = { t: 'hall' };
  let status = ''; // '', 'saving', 'saved' ou un message d'erreur
  let timer = null;

  const roomById = new Map(data.rooms.map((r) => [r.id, r]));
  const floor = () => plan.floors[fi];
  const placedIds = () => new Set(plan.floors.flatMap((f) => f.cells.filter((c) => c.t === 'room').map((c) => c.r)));

  // Chambres pas encore posées, celles de l'étage affiché en premier.
  function unplaced() {
    const placed = placedIds();
    const name = floor()?.name;
    return data.rooms
      .filter((r) => !placed.has(r.id))
      .sort((a, b) => (String(b.floor) === name) - (String(a.floor) === name) || byNumber(a, b));
  }

  // Enregistrement automatique, une seconde après le dernier changement.
  function changed() {
    status = 'saving';
    clearTimeout(timer);
    timer = setTimeout(save, 1000);
    render();
  }

  async function save() {
    try {
      const res = await api(`hotels/${hotelId}/map`, { method: 'PUT', body: { plan } });
      onSaved(res.plan);
      status = 'saved';
    } catch (e) {
      status = errText(e);
    }
    render();
  }

  function apply(x, y) {
    const f = floor();
    const i = f.cells.findIndex((c) => c.x === x && c.y === y);
    const old = i >= 0 ? f.cells[i] : null;
    if (i >= 0) f.cells.splice(i, 1);
    if (tool.t === 'erase') return changed();
    // Toucher une case qui a déjà ce type la vide (pratique pour corriger).
    if (old && old.t === tool.t && tool.t !== 'room') return changed();
    if (tool.t === 'room') {
      // Une chambre n'est posée qu'une fois : on la retire d'où elle était.
      for (const fl of plan.floors) fl.cells = fl.cells.filter((c) => !(c.t === 'room' && c.r === tool.r));
      f.cells.push({ x, y, t: 'room', r: tool.r });
      // L'outil passe tout seul à la chambre suivante : on pose une rangée en touchant les cases à la suite.
      const next = unplaced()[0];
      tool = next ? { t: 'room', r: next.id } : { t: 'hall' };
    } else if (tool.t === 'other') {
      const label = (prompt(t('mapOtherLabel')) || '').trim().slice(0, 20);
      f.cells.push({ x, y, t: 'other', ...(label ? { label } : {}) });
    } else if (tool.t === 'exitTo') {
      // « Sortie vers… » n'a de sens qu'avec sa destination : sans nom, on ne pose rien.
      const label = (prompt(t('mapExitToLabel')) || '').trim().slice(0, 20);
      if (!label) return changed();
      f.cells.push({ x, y, t: 'exitTo', label });
    } else {
      f.cells.push({ x, y, t: tool.t });
    }
    changed();
  }

  function resize(key, delta) {
    const f = floor();
    f[key] = Math.min(MAX_SIDE, Math.max(key === 'cols' ? 3 : 2, f[key] + delta));
    f.cells = f.cells.filter((c) => c.x < f.cols && c.y < f.rows);
    changed();
  }

  function toolButton(tl, content, label, extra = '') {
    const active = tool.t === tl.t && tool.r === tl.r;
    return h(
      'button',
      {
        type: 'button',
        class: 'map-tool' + (active ? ' active' : '') + extra,
        'aria-pressed': String(active),
        title: label,
        onClick: () => {
          tool = tl;
          render();
        },
      },
      content,
      h('span', null, label),
    );
  }

  function cellView(cell, x, y) {
    const r = cell?.t === 'room' ? roomById.get(cell.r) : null;
    const name = !cell ? '' : r ? `${t('room')} ${r.number}` : cell.t === 'hall' ? t('mapHall') : placeName(cell, t);
    return h(
      'button',
      {
        type: 'button',
        class: 'map-cell ' + (cell ? (cell.t === 'room' || cell.t === 'hall' ? cell.t : 'place') : 'empty'),
        'aria-label': `${x + 1}-${y + 1} ${name}`,
        onClick: () => apply(x, y),
      },
      r ? h('strong', null, r.number) : cell && cell.t !== 'hall' && cell.t !== 'room' ? placeContent(cell) : null,
    );
  }

  function render() {
    if (!isCurrent()) return;
    const f = floor();
    const rest = unplaced();
    fill(
      body,
      h('p', { class: 'hint with-icon' }, icon('map', 18), t('mapLead')),
      h(
        'div',
        { class: 'map-bar' },
        h(
          'button',
          {
            class: 'btn-big btn-primary',
            onClick: () => {
              if (plan.floors.length && !confirm(t('mapAutoConfirm'))) return;
              plan = autoPlan(data.rooms);
              fi = 0;
              tool = { t: 'hall' };
              changed();
            },
          },
          icon('sparkle'),
          t('mapAuto'),
        ),
        h(
          'span',
          { class: 'map-status', role: 'status' },
          status === 'saving' ? t('mapSaving') : status === 'saved' ? [icon('check', 16), t('mapSaved')] : status,
        ),
      ),
      h(
        'div',
        { class: 'filters' },
        plan.floors.map((fl, i) =>
          h(
            'button',
            {
              class: 'filter' + (i === fi ? ' active' : ''),
              'aria-pressed': String(i === fi),
              onClick: () => {
                fi = i;
                render();
              },
            },
            t('floorLabel').replace('{n}', fl.name),
          ),
        ),
        h(
          'button',
          {
            class: 'filter',
            onClick: () => {
              plan.floors.push({ id: `f${Date.now().toString(36)}`, name: String(plan.floors.length + 1), cols: 8, rows: 4, cells: [] });
              fi = plan.floors.length - 1;
              changed();
            },
          },
          icon('plus', 16),
          t('mapAddFloor'),
        ),
      ),
      !f
        ? h('p', { class: 'empty' }, data.rooms.length ? t('mapEmpty') : t('noRooms'))
        : [
            h(
              'div',
              { class: 'map-floor-settings' },
              h(
                'label',
                null,
                t('mapFloorName'),
                h('input', {
                  value: f.name,
                  maxlength: 20,
                  onChange: (e) => {
                    f.name = e.target.value.trim() || f.name;
                    changed();
                  },
                }),
              ),
              ['cols', 'rows'].map((key) =>
                h(
                  'div',
                  { class: 'map-size' },
                  h('span', { class: 'field-label' }, t(key === 'cols' ? 'mapCols' : 'mapRows')),
                  h('button', { class: 'btn-small btn-icon', 'aria-label': `${t(key === 'cols' ? 'mapCols' : 'mapRows')} −`, onClick: () => resize(key, -1) }, '−'),
                  h('span', { class: 'map-size-value' }, String(f[key])),
                  h('button', { class: 'btn-small btn-icon', 'aria-label': `${t(key === 'cols' ? 'mapCols' : 'mapRows')} +`, onClick: () => resize(key, 1) }, '+'),
                ),
              ),
              h(
                'button',
                {
                  class: 'btn-small',
                  onClick: () => {
                    if (!confirm(t('mapDeleteFloorConfirm'))) return;
                    plan.floors.splice(fi, 1);
                    fi = Math.max(0, fi - 1);
                    changed();
                  },
                },
                icon('trash', 16),
                t('mapDeleteFloor'),
              ),
            ),
            h(
              'div',
              { class: 'map-tools' },
              toolButton({ t: 'hall' }, h('span', { class: 'map-swatch hall' }), t('mapHall')),
              toolButton({ t: 'erase' }, icon('close', 18), t('mapErase')),
              PLACES.map((p) => toolButton({ t: p }, icon(PLACE_ICONS[p], 18), t('place_' + p))),
            ),
            h('p', { class: 'field-label' }, rest.length ? t('mapRoomsToPlace') : t('mapAllPlaced')),
            rest.length
              ? h('div', { class: 'map-tools rooms' }, rest.map((r) => toolButton({ t: 'room', r: r.id }, null, r.number, ' room')))
              : null,
            mapGrid(f, cellView, { label: t('floorLabel').replace('{n}', f.name) }),
          ],
    );
  }

  render();
}
