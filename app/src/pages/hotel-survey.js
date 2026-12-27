// Résultats de l'enquête de fin de séjour (onglet 統計 → アンケート) : moyennes des 3 notes,
// répartition des étoiles, langues, et les commentaires traduits. Plus l'export CSV de la période.
import { h, fill } from '../dom.js';
import { icon } from '../icons.js';
import { pickTr } from '../chat.js';
import { t, errText, lang } from '../i18n/staff.js';
import { GUEST_LANGS } from '../i18n/guest.js';
import { api } from '../api.js';
import { loading, errorBox, showError } from './common.js';
import { rows, exportCsv } from './hotel-reqstats.js';

const stars = (n) => (n == null ? '—' : '★'.repeat(n) + '☆'.repeat(5 - n));
const score = (x) => (x == null ? '—' : x.toFixed(1).replace('.', lang === 'fr' ? ',' : '.'));
const when = (iso) =>
  new Date(iso).toLocaleString(lang === 'ja' ? 'ja-JP' : lang === 'fr' ? 'fr-FR' : 'en-GB', {
    timeZone: 'Asia/Tokyo',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

function answerItem(a, onDelete) {
  const picked = a.comment ? pickTr(a.tr, a.lang, lang) : null;
  const translated = picked?.[0];
  return h(
    'li',
    { class: 'card sv-answer' + (a.overall <= 2 ? ' low' : '') },
    h(
      'div',
      { class: 'sv-answer-head' },
      h('strong', { class: 'sv-stars', 'aria-label': `${t('svOverall')} ${a.overall}/5` }, stars(a.overall)),
      h('span', null, `${t('room')} ${a.roomNumber}`),
      h('small', null, `${when(a.at)}${a.lang ? ' · ' + (GUEST_LANGS[a.lang] || a.lang) : ''}`),
    ),
    h('small', { class: 'sv-sub' }, `${t('svClean')} ${stars(a.clean)} · ${t('svStaff')} ${stars(a.staff)}`),
    a.comment
      ? h(
          'div',
          { class: 'sv-comment' },
          h('p', { lang: translated ? picked[1] : a.lang || undefined }, translated || a.comment),
          translated ? h('small', { class: 'request-original', lang: a.lang }, `${t('showOriginal')} (${a.lang}) : ${a.comment}`) : null,
        )
      : null,
    h('button', { class: 'btn-small btn-neutral sv-delete', onClick: onDelete }, icon('trash', 16), t('svDelete')),
  );
}

// Par défaut, seulement les réponses avec un commentaire : c'est ce que le responsable veut lire.
let onlyComments = true;

export async function drawSurveyStats(body, { hotelId, days, header, isCurrent }) {
  fill(body, header, loading());
  let st;
  try {
    st = await api(`hotels/${hotelId}/surveys?days=${days}`);
  } catch (e) {
    if (isCurrent()) fill(body, header, h('p', { class: 'error' }, errText(e)));
    return;
  }
  if (!isCurrent()) return;
  const msg = errorBox();
  const redraw = () => drawSurveyStats(body, { hotelId, days, header, isCurrent });
  const remove = async (a) => {
    if (!confirm(t('svDeleteConfirm'))) return;
    try {
      await api(`hotels/${hotelId}/surveys/${encodeURIComponent(a.id)}`, { method: 'DELETE' });
      redraw();
    } catch (e) {
      showError(msg, errText(e));
    }
  };
  const card = (value, label) => h('div', { class: 'card stat' }, h('span', { class: 'stat-value' }, value), h('span', null, label));
  const commented = st.answers.filter((a) => a.comment);
  fill(
    body,
    header,
    st.enabled ? null : h('p', { class: 'notice-info' }, icon('info', 18), t('svOff')),
    h(
      'div',
      { class: 'stat-cards four' },
      card(String(st.total), t('svTotal')),
      card(`★ ${score(st.averages.overall)}`, t('svOverall')),
      card(`★ ${score(st.averages.clean)}`, t('svClean')),
      card(`★ ${score(st.averages.staff)}`, t('svStaff')),
    ),
    h(
      'div',
      { class: 'rq-export' },
      h('button', { class: 'btn-small btn-neutral', onClick: () => exportCsv(hotelId, days, msg, 'surveys-export') }, icon('down', 16), t('svExport')),
      msg,
    ),
    st.total === 0
      ? h('p', { class: 'empty' }, t('svNone'))
      : [
          h(
            'div',
            { class: 'rq-grid' },
            h('section', { class: 'card stack' }, h('h2', null, t('svStars')), rows(st.stars, { label: (x) => h('span', { class: 'sv-stars' }, stars(x.n)) })),
            h('section', { class: 'card stack' }, h('h2', null, t('rqByLang')), rows(st.byLang, { label: (x) => GUEST_LANGS[x.lang] || x.lang })),
          ),
          h(
            'section',
            { class: 'stack' },
            h(
              'div',
              { class: 'sv-list-head' },
              h('h2', null, onlyComments ? `${t('svComments')} (${commented.length})` : `${t('svAnswers')} (${st.answers.length}${st.total > st.answers.length ? ' / ' + st.total : ''})`),
              h(
                'button',
                {
                  class: 'btn-small btn-neutral',
                  onClick: () => {
                    onlyComments = !onlyComments;
                    redraw();
                  },
                },
                onlyComments ? t('svShowAll') : t('svShowComments'),
              ),
            ),
            onlyComments && !commented.length ? h('p', { class: 'empty' }, t('svNoComment')) : null,
            h('ul', { class: 'sv-answers' }, (onlyComments ? commented : st.answers).map((a) => answerItem(a, () => remove(a)))),
          ),
        ],
  );
}
