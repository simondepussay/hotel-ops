// Onglet « Infos » de la page hôtel : les informations montrées aux clients
// (petit-déjeuner, Wi-Fi, bain, départ…).
// Le director ajoute une info en partant d'un modèle (icône et titre déjà remplis), la modifie,
// la supprime ou change l'ordre. Le staff peut seulement lire, pour répondre aux clients.
import { h, fill } from '../dom.js';
import { icon } from '../icons.js';
import { t, errText, lang } from '../i18n/staff.js';
import { api } from '../api.js';
import { errorBox, showError, loading } from './common.js';

// Mêmes icônes que celles acceptées par l'API (api/src/functions/info.js).
const INFO_ICONS = ['info', 'cup', 'utensils', 'wifi', 'bath', 'clock', 'car', 'phone', 'key', 'bed', 'bell', 'door'];

// Modèles : [nom, icône]. Le titre (p_…) et l'exemple (h_…) viennent des traductions du staff.
const PRESETS = [
  ['breakfast', 'cup'],
  ['dinner', 'utensils'],
  ['wifi', 'wifi'],
  ['bath', 'bath'],
  ['checkout', 'clock'],
  ['parking', 'car'],
  ['emergency', 'phone'],
  ['other', 'info'],
];

/**
 * Dessine l'onglet dans `body`.
 * `isCurrent()` dit si l'onglet est toujours affiché (on ne dessine rien si on en est parti pendant le chargement).
 */
export async function drawInfo(body, { hotelId, isDirector, isCurrent }) {
  let items = [];
  let editing = null; // { id: null | string, icon, title, text, hint }

  fill(body, loading());
  try {
    ({ items } = await api(`hotels/${hotelId}/info`));
  } catch (e) {
    fill(body, h('p', { class: 'error' }, errText(e)));
    return;
  }
  if (!isCurrent()) return;
  render();

  // Titre et texte dans la langue du staff (traduction si elle existe).
  function shown(it) {
    const tr = it.lang && it.lang !== lang ? it.tr?.[lang] : null;
    return { title: tr?.title || it.title, text: tr ? tr.text : it.text, translated: !!tr };
  }

  function startNew(name, ic) {
    editing = { id: null, icon: ic, title: name === 'other' ? '' : t('p_' + name), text: '', hint: t('h_' + name) };
    render();
  }

  // Formulaire de création ou de modification.
  function editor() {
    const state = editing;
    const err = errorBox();
    const title = h('input', { name: 'title', value: state.title, required: true, maxlength: 60 });
    const text = h('textarea', { name: 'text', rows: 4, maxlength: 1000, placeholder: state.hint || '' });
    text.value = state.text;
    const save = h('button', { class: 'btn-big btn-primary', type: 'submit' }, icon('check'), t('save'));
    const picker = h(
      'div',
      { class: 'icon-picker', role: 'radiogroup', 'aria-label': t('infoIcon') },
      INFO_ICONS.map((ic) =>
        h(
          'button',
          {
            type: 'button',
            role: 'radio',
            'aria-checked': String(ic === state.icon),
            'aria-label': ic,
            class: ic === state.icon ? 'active' : '',
            onClick: (e) => {
              state.icon = ic;
              picker.querySelectorAll('button').forEach((b) => {
                b.classList.remove('active');
                b.setAttribute('aria-checked', 'false');
              });
              e.currentTarget.classList.add('active');
              e.currentTarget.setAttribute('aria-checked', 'true');
            },
          },
          icon(ic, 22),
        ),
      ),
    );
    const form = h(
      'form',
      {
        class: 'card stack info-editor',
        onSubmit: async (e) => {
          e.preventDefault();
          showError(err, '');
          save.disabled = true;
          save.lastChild.textContent = t('infoSaving');
          const body = { icon: state.icon, title: title.value, text: text.value };
          try {
            if (state.id) {
              const { item } = await api(`hotels/${hotelId}/info/${state.id}`, { method: 'PATCH', body });
              items = items.map((x) => (x.id === item.id ? item : x));
            } else {
              const { item } = await api(`hotels/${hotelId}/info`, { method: 'POST', body });
              items = [...items, item];
            }
            editing = null;
            render();
          } catch (ex) {
            showError(err, errText(ex));
            save.disabled = false;
            save.lastChild.textContent = t('save');
          }
        },
      },
      h('h2', null, state.id ? t('infoEditTitle') : t('infoNew')),
      h('div', { class: 'stack-tight' }, h('span', { class: 'field-label' }, t('infoIcon')), picker),
      h('label', null, t('infoTitle'), title),
      h('label', null, t('infoText'), text),
      err,
      h(
        'div',
        { class: 'editor-actions' },
        h(
          'button',
          {
            type: 'button',
            class: 'btn-big btn-neutral',
            onClick: () => {
              editing = null;
              render();
            },
          },
          t('cancel'),
        ),
        save,
      ),
    );
    // Le curseur va directement là où il reste à écrire.
    requestAnimationFrame(() => (state.title ? text : title).focus());
    return form;
  }

  async function move(index, delta) {
    const j = index + delta;
    if (j < 0 || j >= items.length) return;
    const next = items.slice();
    [next[index], next[j]] = [next[j], next[index]];
    items = next;
    render();
    try {
      await api(`hotels/${hotelId}/info-order`, { method: 'POST', body: { ids: items.map((x) => x.id) } });
    } catch {
      /* l'ordre affiché reste ; il sera relu au prochain chargement */
    }
  }

  function itemCard(it, i) {
    if (editing && editing.id === it.id) return h('li', null, editor());
    const s = shown(it);
    return h(
      'li',
      { class: 'card info-item' },
      h('span', { class: 'info-icon' }, icon(it.icon, 24)),
      h(
        'div',
        { class: 'info-main' },
        h('strong', null, s.title),
        s.text ? h('p', { class: 'info-text' }, s.text) : null,
        s.translated ? h('small', { lang: it.lang }, `${t('showOriginal')} (${it.lang}) : ${it.title}`) : null,
      ),
      isDirector
        ? h(
            'div',
            { class: 'row-actions info-actions' },
            h('button', { class: 'btn-small btn-icon', 'aria-label': t('moveUp'), title: t('moveUp'), disabled: i === 0, onClick: () => move(i, -1) }, icon('up', 18)),
            h('button', { class: 'btn-small btn-icon', 'aria-label': t('moveDown'), title: t('moveDown'), disabled: i === items.length - 1, onClick: () => move(i, 1) }, icon('down', 18)),
            h(
              'button',
              {
                class: 'btn-small btn-icon',
                'aria-label': `${t('edit')} ${it.title}`,
                title: t('edit'),
                onClick: () => {
                  editing = { id: it.id, icon: it.icon, title: it.title, text: it.text, hint: '' };
                  render();
                },
              },
              icon('pencil', 18),
            ),
            h(
              'button',
              {
                class: 'btn-small btn-icon',
                'aria-label': `${t('delete')} ${it.title}`,
                title: t('delete'),
                onClick: async () => {
                  if (!confirm(`${t('confirmDelete')} ${it.title}`)) return;
                  await api(`hotels/${hotelId}/info/${it.id}`, { method: 'DELETE' });
                  items = items.filter((x) => x.id !== it.id);
                  render();
                },
              },
              icon('trash', 18),
            ),
          )
        : null,
    );
  }

  function render() {
    if (!isCurrent()) return;
    fill(
      body,
      h('p', { class: 'hint with-icon' }, icon('globe', 18), isDirector ? t('infoLead') : t('infoStaffLead')),
      isDirector && !editing
        ? h(
            'section',
            { class: 'stack-tight' },
            h('h2', null, t('infoQuick')),
            h(
              'div',
              { class: 'preset-grid' },
              PRESETS.map(([name, ic]) =>
                h('button', { class: 'preset', onClick: () => startNew(name, ic) }, icon(ic, 24), h('span', null, t('p_' + name))),
              ),
            ),
          )
        : null,
      editing && !editing.id ? editor() : null,
      items.length
        ? h('ul', { class: 'info-list' }, items.map(itemCard))
        : h('p', { class: 'empty' }, isDirector ? t('infoEmpty') : t('infoEmptyStaff')),
    );
  }
}
