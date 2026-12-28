// Choix des fonctions de l'hôtel : trois modes prêts, puis un interrupteur par fonction.
// Utilisé dans 設定 et dans l'assistant d'installation.
import { h, fill } from '../dom.js';
import { icon } from '../icons.js';
import { st } from '../i18n/setup.js';
import { errText } from '../i18n/staff.js';
import { GROUPS, PRESETS, enabled, presetOf, toPatch } from '../features.js';
import { api } from '../api.js';
import { errorBox, showError } from './common.js';

/** `onChange(hotel)` : appelé après chaque enregistrement réussi. */
export function featurePicker(hotel, onChange, { title = true } = {}) {
  let list = enabled(hotel);
  let saved = list;
  let turn = 0; // seule la réponse au dernier appui compte
  const err = errorBox();
  const help = h('p', { class: 'hint' });

  const presets = Object.keys(PRESETS).map((p) =>
    h('button', { type: 'button', 'data-preset': p, onClick: () => save([...PRESETS[p]]) }, st(p)),
  );
  const rows = GROUPS.flatMap(([, items]) => items).map(([k, ic]) =>
    h(
      'button',
      { type: 'button', role: 'switch', class: 'feature', 'data-feature': k, onClick: () => save(list.includes(k) ? list.filter((x) => x !== k) : [...list, k]) },
      h('span', { class: 'feature-icon' }, icon(ic, 22)),
      h('span', { class: 'feature-text' }, h('strong', null, st('f')[k][0]), h('small', null, st('f')[k][1])),
      h('span', { class: 'switch', 'aria-hidden': 'true' }),
    ),
  );

  function show() {
    const preset = presetOf(list);
    for (const b of presets) {
      b.classList.toggle('active', b.dataset.preset === preset);
      b.setAttribute('aria-pressed', String(b.dataset.preset === preset));
    }
    for (const r of rows) r.setAttribute('aria-checked', String(list.includes(r.dataset.feature)));
    help.textContent = preset === 'custom' ? st('custom') : st(preset + 'Help');
  }

  // L'interrupteur bouge tout de suite ; si l'enregistrement échoue, il revient en arrière.
  async function save(next) {
    const mine = ++turn;
    list = next;
    err.hidden = true;
    show();
    try {
      const { hotel: h2 } = await api(`hotels/${hotel.id}`, { method: 'PATCH', body: toPatch(next) });
      if (mine !== turn) return;
      saved = next;
      onChange(h2);
    } catch (e) {
      if (mine !== turn) return;
      list = saved;
      show();
      showError(err, errText(e));
    }
  }

  const box = h('section', { class: 'card stack features' });
  let i = 0;
  fill(
    box,
    title ? h('h2', null, st('title')) : null,
    title ? h('p', null, st('lead')) : null,
    h('div', { class: 'segmented' }, presets),
    help,
    GROUPS.map(([g, items]) => h('div', { class: 'feature-group' }, h('h3', null, st(g)), items.map(() => rows[i++]))),
    h('p', { class: 'hint' }, st('always')),
    err,
  );
  show();
  return box;
}
