// Page du commerçant (lien /m/{shopId}.{secret} donné par l'hôtel, sans compte).
// Il y voit son coupon, son code PIN (à taper sur le téléphone du client pour valider le coupon)
// et combien de clients de l'hôtel l'ont ouvert et utilisé. Voir api/src/functions/merchants.js.
import { h, fill, mount } from '../dom.js';
import { icon } from '../icons.js';
import { t, errText, dateTime } from '../i18n/staff.js';
import { GUEST_LANGS } from '../i18n/guest.js';
import { api } from '../api.js';
import { topBar, loading } from './common.js';

export async function merchantPage(key) {
  const main = h('main', { class: 'page merchant' });
  mount(topBar(t('shopPage')), main);
  fill(main, loading());
  let d;
  try {
    d = await api(`m/${encodeURIComponent(key)}`);
  } catch (e) {
    fill(main, h('p', { class: 'error' }, e.status === 404 ? t('shopLinkInvalid') : errText(e)));
    return;
  }
  document.title = `${d.shop.name} · Hotel Ops`;
  const max = Math.max(1, ...d.byDay.map((x) => x.n));
  fill(
    main,
    h(
      'section',
      { class: 'card merchant-head' },
      h('p', { class: 'hint' }, t('shopFromHotel').replace('{hotel}', d.hotel)),
      h('h2', null, d.shop.name),
      d.coupon?.text
        ? h(
            'p',
            { class: 'merchant-coupon' + (d.coupon.expired ? ' expired' : '') },
            icon('ticket', 18),
            h('span', null, d.coupon.text),
            d.coupon.until ? h('small', null, d.coupon.expired ? t('couponExpired') : t('couponUntil').replace('{d}', d.coupon.until)) : null,
          )
        : h('p', { class: 'hint' }, t('shopNoCoupon')),
    ),
    d.shop.pin
      ? h(
          'section',
          { class: 'card merchant-pin' },
          h('h3', null, t('shopPinTitle')),
          h('p', { class: 'merchant-pin-code', 'aria-label': d.shop.pin.split('').join(' ') }, d.shop.pin),
          h('p', { class: 'hint' }, t('shopPinHow')),
        )
      : null,
    h(
      'section',
      { class: 'merchant-stats' },
      h('div', { class: 'card stat' }, h('strong', null, String(d.views)), h('span', null, t('shopViews30'))),
      h('div', { class: 'card stat' }, h('strong', null, String(d.used)), h('span', null, t('shopUses30'))),
      h('div', { class: 'card stat' }, h('strong', null, String(d.usedTotal)), h('span', null, t('shopUsesTotal'))),
    ),
    h(
      'section',
      { class: 'card' },
      h('h3', null, t('shopByDay')),
      h(
        'ol',
        { class: 'merchant-days' },
        d.byDay.map((x) =>
          h(
            'li',
            { title: `${x.date} : ${x.n}` },
            h('span', { class: 'merchant-bar', style: `height:${Math.round((x.n / max) * 100)}%` }),
            h('small', null, x.date.slice(8)),
          ),
        ),
      ),
    ),
    h(
      'section',
      { class: 'card' },
      h('h3', null, t('shopRecent')),
      d.recent.length
        ? h(
            'ul',
            { class: 'merchant-recent' },
            d.recent.map((u) => h('li', null, h('span', null, dateTime(u.at)), h('small', null, GUEST_LANGS[u.lang] || u.lang || '—'))),
          )
        : h('p', { class: 'hint' }, t('shopNoUse')),
      h('p', { class: 'hint' }, t('shopPrivacy')),
    ),
    h('button', { type: 'button', class: 'btn-small btn-neutral', onClick: () => merchantPage(key) }, t('shopRefresh')),
  );
}
