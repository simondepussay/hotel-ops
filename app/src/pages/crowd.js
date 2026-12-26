// Affluence des lieux partagés (大浴場, sauna…) : panneau du staff, réglage du director, carte du client.
// Voir api/src/lib/crowd.js. Au bout de 3 h sans mise à jour, le client voit « pas d'information ».
import { h, fill, store } from '../dom.js';
import { icon } from '../icons.js';
import { t, errText, lang } from '../i18n/staff.js';
import { gt } from '../i18n/guest.js';
import { api } from '../api.js';
import { errorBox, showError } from './common.js';

export const CROWD_PLACES = ['bath', 'bath_m', 'bath_f', 'outdoor', 'sauna', 'laundry', 'breakfast'];
const STATUS = ['free', 'some', 'busy', 'closed'];
const STALE_MIN = 180;
const minutesSince = (iso) => (iso ? Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000)) : null);

function since(min) {
  if (min == null) return '';
  if (min < 1) return t('crowdJustNow');
  const hrs = Math.floor(min / 60);
  const x = lang === 'ja' ? (min < 60 ? `${min}分` : `${hrs}時間`) : min < 60 ? `${min} min` : `${hrs} h`;
  return t('crowdAgo').replace('{t}', x);
}

// Staff (onglet 客室) : une ligne par lieu, quatre boutons. Tout le staff peut le changer.
export function crowdPanel(data, hotelId, onChange) {
  const places = data.hotel.crowd || [];
  if (!places.length) return null;
  const msg = errorBox();
  // Repliable (au-dessus de la liste des chambres) ; replié, une ligne résume l'état de chaque lieu.
  const summary = places
    .map((p) => {
      const min = minutesSince(p.at);
      return `${t('crowdPlaces')[p.kind]} ${p.status && min <= STALE_MIN ? t('crowdStatus')[p.status] : '—'}`;
    })
    .join(' · ');
  return h(
    'details',
    {
      class: 'card crowd-panel',
      open: store('hotelops.crowdOpen') !== '0',
      onToggle: (e) => store('hotelops.crowdOpen', e.target.open ? '1' : '0'),
    },
    h('summary', null, h('strong', { class: 'with-icon' }, icon('bath', 18), t('crowdTitle')), h('small', { class: 'crowd-summary' }, summary)),
    h('p', { class: 'muted small' }, t('crowdHelp')),
    places.map((p) => {
      const min = minutesSince(p.at);
      const stale = min == null || min > STALE_MIN;
      return h(
        'div',
        { class: 'crowd-row' },
        h(
          'div',
          { class: 'crowd-name' },
          h('strong', null, t('crowdPlaces')[p.kind] || p.kind),
          h('small', { class: stale ? 'stale' : '' }, p.status ? `${since(min)}${p.by ? ' · ' + p.by : ''}` : t('crowdNone')),
        ),
        h(
          'div',
          { class: 'crowd-buttons', role: 'group', 'aria-label': t('crowdPlaces')[p.kind] },
          STATUS.map((s) =>
            h(
              'button',
              {
                class: `crowd-btn ${s}` + (p.status === s && !stale ? ' active' : ''),
                'aria-pressed': String(p.status === s && !stale),
                onClick: async () => {
                  msg.hidden = true;
                  try {
                    const res = await api(`hotels/${hotelId}/crowd/${p.kind}`, { method: 'PUT', body: { status: s } });
                    data.hotel.crowd = res.crowd;
                    onChange();
                  } catch (e) {
                    showError(msg, errText(e));
                  }
                },
              },
              t('crowdStatus')[s],
            ),
          ),
        ),
      );
    }),
    msg,
  );
}

// Director (設定) : choisir les lieux affichés.
export function crowdSettings(data, hotelId, onSaved) {
  const chosen = new Set((data.hotel.crowd || []).map((p) => p.kind));
  const msg = errorBox();
  const ok = h('p', { class: 'ok', hidden: true }, t('saved'));
  return h(
    'form',
    {
      class: 'card stack',
      onSubmit: async (e) => {
        e.preventDefault();
        msg.hidden = true;
        ok.hidden = true;
        const kinds = CROWD_PLACES.filter((k) => e.target.querySelector(`input[value="${k}"]`).checked);
        try {
          const { hotel } = await api(`hotels/${hotelId}`, { method: 'PATCH', body: { crowdPlaces: kinds } });
          data.hotel = hotel;
          onSaved();
        } catch (ex) {
          showError(msg, errText(ex));
        }
      },
    },
    h('h2', null, t('crowdSettings')),
    h('p', null, t('crowdSettingsHelp')),
    h(
      'div',
      { class: 'crowd-choices' },
      CROWD_PLACES.map((k) => h('label', { class: 'check' }, h('input', { type: 'checkbox', value: k, checked: chosen.has(k) }), t('crowdPlaces')[k])),
    ),
    msg,
    ok,
    h('button', { class: 'btn-big btn-primary', type: 'submit' }, icon('check'), t('save')),
  );
}

// Client : carte sur l'accueil. `slot` est rempli de nouveau quand le staff change un état.
export function fillGuestCrowd(slot, crowd) {
  const places = crowd || [];
  if (!places.length) return fill(slot, null);
  fill(
    slot,
    h(
      'section',
      { class: 'g-card g-crowd' },
      h('h2', { class: 'g-with-icon' }, icon('bath', 20), gt('crowdTitle')),
      h(
        'ul',
        null,
        places.map((p) => {
          const min = minutesSince(p.at);
          const known = p.status && min != null && min <= STALE_MIN;
          const ago = !known ? '' : min < 60 ? gt('crowdAgo').replace('{n}', Math.max(1, min)) : gt('crowdAgoH').replace('{n}', Math.floor(min / 60));
          return h(
            'li',
            null,
            h('span', { class: 'g-crowd-name' }, gt('crowdPlaces')[p.kind] || p.kind),
            h('span', { class: 'g-crowd-status ' + (known ? p.status : 'unknown') }, known ? gt('crowdStatus')[p.status] : gt('crowdStale')),
            ago ? h('small', null, ago) : null,
          );
        }),
      ),
    ),
  );
}
