// Tableau de bord des demandes des clients (onglet 統計 → リクエスト) :
// combien, quand, de quel type, en quelle langue, et en combien de temps le staff y répond.
// Plus l'export CSV de la période (pour Excel, rapport au propriétaire…).
import { yen } from './shop.js';
import { h, fill } from '../dom.js';
import { icon } from '../icons.js';
import { t, errText, lang } from '../i18n/staff.js';
import { kindLabel, GUEST_LANGS } from '../i18n/guest.js';
import { KIND_ICONS } from './room.js';
import { api, session } from '../api.js';
import { loading, showError, errorBox } from './common.js';

// Temps de réponse en minutes (« 18分 », « 1 h 05 ») : « 17:57 » se lirait comme une heure de la journée.
function dur(sec) {
  if (sec == null) return '—';
  const m = Math.max(1, Math.round(sec / 60));
  if (m < 60) return lang === 'ja' ? `${m}分` : `${m} ${t('min')}`;
  const hh = Math.floor(m / 60);
  const mm = String(m % 60).padStart(2, '0');
  return lang === 'ja' ? `${hh}時間${Number(mm)}分` : `${hh} h ${mm}`;
}

function dayLabel(iso) {
  const [, m, d] = iso.split('-');
  return lang === 'en' ? `${m}/${d}` : lang === 'ja' ? `${Number(m)}/${Number(d)}` : `${d}/${m}`;
}

// Barres verticales (une par jour, ou par heure).
function bars(points, { label, axis }) {
  const max = Math.max(1, ...points.map((p) => p.count));
  return [
    h(
      'div',
      { class: 'bars', role: 'img', 'aria-label': points.map((p) => `${label(p)}: ${p.count}`).join(', ') },
      points.map((p) => h('div', { class: 'bar', title: `${label(p)} : ${p.count}` }, h('span', { class: 'bar-fill', style: `height:${(p.count / max) * 100}%` }))),
    ),
    h('div', { class: 'bars-axis' }, axis(max).map((x) => h('small', null, x))),
  ];
}

// Barres horizontales avec libellé et nombre (types, langues, chambres).
export function rows(items, { label, extra }) {
  const max = Math.max(1, ...items.map((x) => x.count));
  return h(
    'ul',
    { class: 'hbars' },
    items.map((x) =>
      h(
        'li',
        null,
        h('span', { class: 'hbar-label' }, label(x)),
        h('span', { class: 'hbar-track' }, h('span', { class: 'hbar-fill', style: `width:${(x.count / max) * 100}%` })),
        h('span', { class: 'hbar-count' }, String(x.count)),
        extra ? h('small', { class: 'hbar-extra' }, extra(x)) : null,
      ),
    ),
  );
}

// Télécharge le CSV renvoyé par `/api/hotels/{id}/{path}?days=` (demandes ou enquête).
export async function exportCsv(hotelId, days, msg, path = 'requests-export') {
  msg.hidden = true;
  try {
    const res = await fetch(`/api/hotels/${hotelId}/${path}?days=${days}`, { headers: { 'x-hotel-token': session.token || '' } });
    if (!res.ok) throw Object.assign(new Error('server_error'), { code: (await res.json().catch(() => ({}))).error || 'server_error' });
    const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] || 'export.csv';
    const url = URL.createObjectURL(await res.blob());
    const a = h('a', { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  } catch (e) {
    showError(msg, errText(e));
  }
}

export async function drawRequestStats(body, { hotelId, days, header, isCurrent }) {
  fill(body, header, loading());
  let st;
  try {
    st = await api(`hotels/${hotelId}/requests-stats?days=${days}`);
  } catch (e) {
    if (isCurrent()) fill(body, header, h('p', { class: 'error' }, errText(e)));
    return;
  }
  if (!isCurrent()) return;
  const msg = errorBox();
  fill(
    body,
    header,
    h(
      'div',
      { class: 'stat-cards three' },
      h('div', { class: 'card stat' }, h('span', { class: 'stat-value' }, String(st.total)), h('span', null, t('rqTotal'))),
      h('div', { class: 'card stat' + (st.openNow ? ' warn' : '') }, h('span', { class: 'stat-value' }, String(st.openNow)), h('span', null, t('rqOpen'))),
      h(
        'div',
        { class: 'card stat' },
        h('span', { class: 'stat-value' }, dur(st.avgSec)),
        h('span', null, t('rqAvg')),
        st.timedCount
          ? h('small', null, `${t('rqMedian').replace('{x}', dur(st.medianSec))} · ${t('rqWithin15')} ${st.within15} %`)
          : null,
      ),
    ),
    h(
      'div',
      { class: 'rq-export' },
      h('button', { class: 'btn-small btn-neutral', onClick: () => exportCsv(hotelId, days, msg) }, icon('down', 16), t('rqExport')),
      msg,
    ),
    st.total === 0
      ? h('p', { class: 'empty' }, t('rqNone'))
      : [
          h(
            'section',
            { class: 'card stack' },
            h('h2', null, t('rqPerDay')),
            bars(st.byDay, { label: (p) => p.date, axis: (max) => [dayLabel(st.byDay[0].date), `max ${max}`, dayLabel(st.byDay[st.byDay.length - 1].date)] }),
          ),
          h(
            'section',
            { class: 'card stack' },
            h('h2', null, t('rqByHour')),
            bars(st.byHour, { label: (p) => `${p.hour}:00`, axis: (max) => ['0:00', '6:00', '12:00', '18:00', `max ${max}`] }),
          ),
          h(
            'div',
            { class: 'rq-grid' },
            h(
              'section',
              { class: 'card stack' },
              h('h2', null, t('rqByKind')),
              rows(st.byKind, {
                label: (x) => h('span', { class: 'with-icon' }, icon(KIND_ICONS[x.kind] || 'chat', 16), kindLabel(x.kind, lang)),
                extra: (x) => (x.avgSec != null ? `${t('rqAvgShort')} ${dur(x.avgSec)}` : ''),
              }),
            ),
            h(
              'section',
              { class: 'card stack' },
              h('h2', null, t('rqByLang')),
              rows(st.byLang, { label: (x) => GUEST_LANGS[x.lang] || x.lang }),
            ),
            h(
              'section',
              { class: 'card stack' },
              h('h2', null, t('rqByRoom')),
              rows(st.byRoom, { label: (x) => `${t('room')} ${x.number}` }),
            ),
            // Ventes du catalogue (« sur la note ») : nombre de commandes, montant, produits les plus commandés.
            st.orders?.count
              ? h(
                  'section',
                  { class: 'card stack' },
                  h('h2', null, t('ordersStats')),
                  h('p', { class: 'orders-sum' }, h('strong', null, yen(st.orders.total)), ` · ${t('ordersCount').replace('{n}', st.orders.count)}`),
                  rows(st.orders.top.map((x) => ({ ...x, count: x.qty })), { label: (x) => h('span', { lang: 'ja' }, x.name) }),
                )
              : null,
          ),
        ],
  );
}
