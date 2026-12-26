import { h } from '../dom.js';
import { icon } from '../icons.js';
import { t, lang, setLang, STAFF_LANGS } from '../i18n/staff.js';
import { session } from '../api.js';
import { navigate, render } from '../main.js';
import { alertsEnabled, setAlertsEnabled, toast } from '../alerts.js';
import { enablePush, disablePush } from '../push.js';

// Barre du haut pour le staff / director.
export function topBar(title, { back } = {}) {
  const user = session.user;
  return h(
    'header',
    { class: 'topbar' },
    back ? h('a', { href: back, 'data-link': true, class: 'topbar-back', 'aria-label': t('back') }, icon('back', 26)) : null,
    h('h1', null, title),
    h(
      'div',
      { class: 'topbar-right' },
      h(
        'select',
        {
          class: 'lang-select',
          'aria-label': 'Language',
          onChange: (e) => {
            setLang(e.target.value);
            render();
          },
        },
        Object.entries(STAFF_LANGS).map(([k, v]) => h('option', { value: k, selected: k === lang }, v)),
      ),
      user
        ? h(
            'button',
            {
              class: 'btn-small btn-icon' + (alertsEnabled() ? '' : ' muted'),
              'aria-pressed': String(alertsEnabled()),
              'aria-label': alertsEnabled() ? t('alertsOn') : t('alertsOff'),
              title: alertsEnabled() ? t('alertsOn') : t('alertsOff'),
              onClick: async () => {
                const on = !alertsEnabled();
                setAlertsEnabled(on);
                render();
                // Notifications app fermée : la permission ne peut être demandée qu'après un appui.
                if (!on) return disablePush();
                const res = await enablePush();
                if (res !== 'on') toast(t('push_' + res));
              },
            },
            icon(alertsEnabled() ? 'alert' : 'alertOff', 20),
          )
        : null,
      user
        ? h(
            'button',
            {
              class: 'btn-small btn-icon',
              'aria-label': t('logout'),
              title: t('logout'),
              onClick: () => {
                session.clear();
                navigate('/login');
              },
            },
            icon('logout', 20),
          )
        : null,
    ),
  );
}

export function errorBox() {
  return h('p', { class: 'error', role: 'alert', hidden: true });
}

export function showError(box, text) {
  box.textContent = text;
  box.hidden = !text;
}

export function loading() {
  return h('p', { class: 'loading' }, '…');
}

// Découpe « 101-110, 201 » en liste de numéros.
export function parseRoomNumbers(input) {
  const out = [];
  for (const part of String(input).split(/[,\s、，]+/)) {
    if (!part) continue;
    const m = part.match(/^(\d+)-(\d+)$/);
    if (m) {
      const [a, b] = [Number(m[1]), Number(m[2])];
      for (let n = Math.min(a, b); n <= Math.max(a, b) && out.length < 300; n++) out.push(String(n));
    } else out.push(part);
  }
  return out;
}

export function formatDuration(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
