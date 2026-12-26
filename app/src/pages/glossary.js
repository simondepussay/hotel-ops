// Réglage du director : dictionnaire de noms propres pour la traduction (voir api/src/lib/translate.js).
// Une ligne par nom : le nom tel qu'il est écrit à l'hôtel, et sa forme en alphabet latin (facultative).
// Un essai montre ce que reçoit un client anglais, taïwanais ou coréen, avant d'enregistrer.
import { h, fill } from '../dom.js';
import { icon } from '../icons.js';
import { t, errText } from '../i18n/staff.js';
import { api } from '../api.js';
import { errorBox, showError } from './common.js';

const MAX = 40;

export function glossarySettings(data, hotelId) {
  const msg = errorBox();
  const ok = h('p', { class: 'ok', hidden: true }, t('saved'));
  const rows = h('ul', { class: 'glossary-rows' });
  const addBtn = h('button', { type: 'button', class: 'btn-small btn-neutral', onClick: () => addRow() }, icon('plus', 18), t('glossaryAdd'));

  function addRow(g = {}) {
    if (rows.children.length >= MAX) return;
    const li = h(
      'li',
      { class: 'glossary-row' },
      h('input', { name: 'term', maxlength: 40, placeholder: t('glossaryTermPlaceholder'), 'aria-label': t('glossaryTerm'), value: g.term || '', lang: 'ja' }),
      h('input', { name: 'latin', maxlength: 60, placeholder: t('glossaryLatinPlaceholder'), 'aria-label': t('glossaryLatin'), value: g.latin || '', lang: 'en' }),
      h('button', { type: 'button', class: 'btn-icon', 'aria-label': t('delete'), onClick: () => (li.remove(), (addBtn.disabled = false)) }, icon('trash', 18)),
    );
    rows.append(li);
    addBtn.disabled = rows.children.length >= MAX;
    return li;
  }
  const current = () =>
    [...rows.children]
      .map((li) => ({ term: li.querySelector('[name=term]').value.trim(), latin: li.querySelector('[name=latin]').value.trim() }))
      .filter((g) => g.term);

  (data.hotel.glossary || []).forEach((g) => addRow(g));
  if (!rows.children.length) addRow();

  // Essai
  const sample = h('input', { maxlength: 300, placeholder: t('glossaryTestPlaceholder'), 'aria-label': t('glossaryTest') });
  const result = h('div', { class: 'glossary-result', 'aria-live': 'polite' });
  const testBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn-small btn-neutral',
      onClick: async () => {
        if (!sample.value.trim()) return sample.focus();
        testBtn.disabled = true;
        msg.hidden = true;
        try {
          const { tr } = await api(`hotels/${hotelId}/glossary-test`, { method: 'POST', body: { text: sample.value, glossary: current() } });
          const lines = [['English', tr.en], ['繁體中文', tr['zh-Hant']], ['한국어', tr.ko]].filter(([, v]) => v);
          fill(result, lines.length ? h('dl', null, lines.flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)])) : h('p', { class: 'muted' }, t('glossaryNoTranslator')));
        } catch (ex) {
          showError(msg, errText(ex));
        } finally {
          testBtn.disabled = false;
        }
      },
    },
    icon('globe', 18),
    t('glossaryTry'),
  );

  return h(
    'form',
    {
      class: 'card stack',
      onSubmit: async (e) => {
        e.preventDefault();
        msg.hidden = true;
        ok.hidden = true;
        try {
          const { hotel } = await api(`hotels/${hotelId}`, { method: 'PATCH', body: { glossary: current() } });
          data.hotel = hotel;
          rows.replaceChildren();
          (hotel.glossary || []).forEach((g) => addRow(g));
          if (!rows.children.length) addRow();
          ok.hidden = false;
        } catch (ex) {
          showError(msg, errText(ex));
        }
      },
    },
    h('h2', null, t('glossary')),
    h('p', null, t('glossaryHelp')),
    h('div', { class: 'glossary-head', 'aria-hidden': 'true' }, h('span', null, t('glossaryTerm')), h('span', null, t('glossaryLatin'))),
    rows,
    addBtn,
    h('div', { class: 'glossary-test' }, h('strong', null, t('glossaryTest')), h('div', { class: 'glossary-test-row' }, sample, testBtn), result),
    msg,
    ok,
    h('button', { class: 'btn-big btn-primary', type: 'submit' }, icon('check'), t('save')),
  );
}
