// Arrivées prévues (import CSV depuis un PMS ou un tableur) : badges des chambres, carte de la chambre,
// et panneau d'import avec aperçu avant d'enregistrer.
import { h, fill } from '../dom.js';
import { icon } from '../icons.js';
import { t, errText, lang } from '../i18n/staff.js';
import { GUEST_LANGS } from '../i18n/guest.js';
import { api } from '../api.js';
import { errorBox, showError } from './common.js';

const shortDate = (iso) => {
  const [, m, d] = iso.split('-');
  return lang === 'en' ? `${m}/${d}` : lang === 'ja' ? `${Number(m)}/${Number(d)}` : `${d}/${m}`;
};
const guestsText = (n) => (n ? t('planGuests').replace('{n}', String(n)) : '');

// Petits badges sur la tuile d'une chambre : « 着 2名 », « 発 ». Arrivée dans une chambre pas encore
// faite : badge rouge (à préparer en priorité).
export function planBadges(plan, status) {
  if (!plan) return null;
  return [
    plan.depart ? h('span', { class: 'plan-badge depart', title: t('planDepartToday') }, icon('door', 14), t('planDepartShort')) : null,
    plan.arrive
      ? h('span', { class: 'plan-badge arrive' + (status && status !== 'done' ? ' urgent' : ''), title: t('planArriveToday') }, icon('bell', 14), [t('planArriveShort'), guestsText(plan.arrive.guests)].filter(Boolean).join(' '))
      : null,
  ];
}

// Carte « 本日の予定 » de la page chambre.
export function planCard(plan) {
  if (!plan || (!plan.arrive && !plan.depart && !plan.stay)) return null;
  const line = (cls, ic, title, a) =>
    h(
      'div',
      { class: 'plan-line ' + cls },
      h('strong', { class: 'with-icon' }, icon(ic, 18), title),
      h(
        'span',
        null,
        [
          `${shortDate(a.arrival)} → ${shortDate(a.departure)}`,
          guestsText(a.guests),
          a.lang ? GUEST_LANGS[a.lang] || a.lang : '',
        ]
          .filter(Boolean)
          .join(' · '),
      ),
      a.note ? h('p', { class: 'plan-note' }, a.note) : null,
    );
  return h(
    'section',
    { class: 'card stack plan-card' },
    h('h2', { class: 'with-icon' }, icon('clock', 20), t('planToday')),
    plan.depart ? line('depart', 'door', t('planDepartToday'), plan.depart) : null,
    plan.arrive ? line('arrive', 'bell', t('planArriveToday'), plan.arrive) : null,
    plan.stay ? line('stay', 'user', t('planStaying'), plan.stay) : null,
  );
}

// Les PMS japonais exportent souvent en Shift_JIS (Excel) : on essaie l'UTF-8, sinon Shift_JIS.
async function readText(file) {
  const buf = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('shift_jis').decode(buf);
  }
}

const TEMPLATE = '﻿部屋,到着日,出発日,人数,言語,備考\r\n201,2026/12/27,2026/12/29,2,英語,夕食18:30\r\n305,2026/12/27,2026/12/28,1,繁體中文,\r\n';

function downloadTemplate() {
  const url = URL.createObjectURL(new Blob([TEMPLATE], { type: 'text/csv;charset=utf-8' }));
  const a = h('a', { href: url, download: 'arrivals-template.csv' });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** Panneau d'import. `onClose(imported)` est appelé à la fermeture (imported = true après un import). */
export function importPanel(hotelId, onClose) {
  let csv = null;
  const msg = errorBox();
  const result = h('div', { class: 'stack' });
  const file = h('input', {
    type: 'file',
    accept: '.csv,.txt,text/csv',
    class: 'visually-hidden',
    onChange: async () => {
      const f = file.files?.[0];
      if (!f) return;
      msg.hidden = true;
      fill(result);
      fileName.textContent = f.name;
      try {
        csv = await readText(f);
        preview(await api(`hotels/${hotelId}/arrivals/import`, { method: 'POST', body: { csv, dryRun: true } }));
      } catch (e) {
        csv = null;
        showError(msg, csvError(e));
      }
    },
  });
  const fileName = h('span', null, t('importChoose'));

  function csvError(e) {
    if (e.code === 'csv_columns') return t('err_csv_columns').replace('{cols}', (e.data?.missing || []).map((c) => t('importCol_' + c)).join('、'));
    return errText(e);
  }

  function preview(p) {
    const ok = p.count > 0;
    fill(
      result,
      h(
        'p',
        { class: 'import-summary' + (ok ? '' : ' error') },
        ok
          ? t('importSummary')
              .replace('{n}', p.count)
              .replace('{dates}', p.dates.length === 1 ? shortDate(p.dates[0]) : `${shortDate(p.dates[0])}–${shortDate(p.dates[p.dates.length - 1])}`)
              .replace('{g}', p.guests)
          : t('importNothing'),
      ),
      ok
        ? h(
            'table',
            { class: 'stats-table import-preview' },
            h('thead', null, h('tr', null, ['room', 'arrival', 'departure', 'guests', 'lang'].map((c) => h('th', null, t('importCol_' + c))))),
            h(
              'tbody',
              null,
              p.preview.map((a) =>
                h(
                  'tr',
                  null,
                  h('td', null, a.roomNumber),
                  h('td', null, shortDate(a.arrival)),
                  h('td', null, shortDate(a.departure)),
                  h('td', { class: 'num' }, a.guests ? String(a.guests) : '—'),
                  h('td', null, a.lang ? GUEST_LANGS[a.lang] || a.lang : '—'),
                ),
              ),
            ),
          )
        : null,
      p.count > p.preview.length ? h('small', null, t('importMore').replace('{n}', p.count - p.preview.length)) : null,
      p.errors.length
        ? h(
            'details',
            { class: 'import-errors', open: p.errors.length <= 5 },
            h('summary', null, t('importErrors').replace('{n}', p.errors.length)),
            h(
              'ul',
              null,
              p.errors.slice(0, 50).map((e) => h('li', null, `${t('importLine').replace('{n}', e.line)} : ${t('importErr_' + e.error)}${e.value ? ` (${e.value})` : ''}`)),
            ),
          )
        : null,
      ok ? h('p', { class: 'hint' }, t('importReplace')) : null,
      ok
        ? h(
            'button',
            {
              class: 'btn-big btn-primary',
              onClick: async (ev) => {
                ev.currentTarget.disabled = true;
                try {
                  await api(`hotels/${hotelId}/arrivals/import`, { method: 'POST', body: { csv } });
                  onClose(true);
                } catch (e) {
                  ev.currentTarget.disabled = false;
                  showError(msg, csvError(e));
                }
              },
            },
            icon('check'),
            t('importDo').replace('{n}', p.count),
          )
        : null,
    );
  }

  return h(
    'section',
    { class: 'card stack import-panel' },
    h('h2', { class: 'with-icon' }, icon('bell', 20), t('importTitle')),
    h('p', { class: 'hint' }, t('importHelp')),
    h(
      'div',
      { class: 'import-actions' },
      h('label', { class: 'btn-big btn-tile' }, icon('plus', 20), fileName, file),
      h('button', { class: 'btn-small btn-neutral', type: 'button', onClick: downloadTemplate }, t('importTemplate')),
    ),
    msg,
    result,
    h('button', { class: 'btn-small btn-neutral', type: 'button', onClick: () => onClose(false) }, t('cancel')),
  );
}
