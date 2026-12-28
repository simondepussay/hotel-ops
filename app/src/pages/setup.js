// Assistant d'installation d'un nouvel hôtel : hôtel, chambres, fonctions, infos, QR codes.
// Chaque étape enregistre tout de suite : on peut s'arrêter et reprendre plus tard.
import { h, fill, mount, formData } from '../dom.js';
import { icon } from '../icons.js';
import { t, errText } from '../i18n/staff.js';
import { st } from '../i18n/setup.js';
import { api, session } from '../api.js';
import { navigate } from '../main.js';
import { topBar, loading, errorBox, showError, parseRoomNumbers } from './common.js';
import { featurePicker } from './features.js';
import { enter } from '../motion.js';

const STEPS = ['hotel', 'rooms', 'mode', 'info', 'done'];

export async function setupPage(hotelId) {
  if (session.user?.role !== 'director') return navigate(`/h/${hotelId}`, true);
  mount(topBar(st('wizard'), { back: '/' }), loading());
  let data, infos;
  try {
    [data, { items: infos }] = await Promise.all([api(`hotels/${hotelId}`), api(`hotels/${hotelId}/info`)]);
  } catch (e) {
    if (e.status === 401) return navigate('/login', true);
    return mount(topBar(st('wizard'), { back: '/' }), h('p', { class: 'error page' }, errText(e)));
  }
  const wanted = STEPS.indexOf(new URLSearchParams(location.search).get('step'));
  let step = wanted >= 0 ? wanted : 0;
  const box = h('section', { class: 'page narrow stack setup' });

  function go(n) {
    box.classList.toggle('backward', n < step);
    step = n;
    history.replaceState(null, '', `/h/${hotelId}/setup?step=${STEPS[n]}`);
    enter(box);
    draw();
    window.scrollTo(0, 0);
    box.querySelector('h2')?.focus();
  }

  // Une étape : titre, contenu, puis « retour » et « suivant ». `save` peut lancer une erreur.
  function form(title, lead, content, save, { skip = false } = {}) {
    const err = errorBox();
    const next = h('button', { class: 'btn-big btn-primary', type: 'submit' }, st('next'), icon('next', 20));
    const f = h(
      'form',
      {
        class: 'card stack step',
        onSubmit: async (e) => {
          e.preventDefault();
          err.hidden = true;
          next.disabled = true;
          try {
            await save(formData(f));
            go(step + 1);
          } catch (ex) {
            showError(err, errText(ex));
            next.disabled = false;
          }
        },
      },
      h('h2', { tabindex: -1 }, title),
      h('p', null, lead),
      content,
      err,
      h(
        'div',
        { class: 'setup-nav' },
        step > 0 ? h('button', { class: 'btn-big btn-neutral', type: 'button', onClick: () => go(step - 1) }, st('back')) : null,
        skip ? h('button', { class: 'btn-big btn-neutral', type: 'button', onClick: () => go(step + 1) }, st('skip')) : null,
        next,
      ),
    );
    return f;
  }

  const views = {
    hotel: () =>
      form(
        st('hotelTitle'),
        st('hotelLead'),
        [
          h('label', null, t('hotelName'), h('input', { name: 'name', required: true, maxlength: 80, value: data.hotel.name })),
          h('label', null, t('phoneNumber'), h('input', { name: 'phone', type: 'tel', autocomplete: 'off', maxlength: 24, placeholder: t('phonePlaceholder'), value: data.hotel.phone || '' })),
          h('label', null, t('phoneExtension'), h('input', { name: 'extension', inputmode: 'tel', autocomplete: 'off', maxlength: 8, placeholder: t('extensionPlaceholder'), value: data.hotel.extension || '' })),
        ],
        async (body) => {
          ({ hotel: data.hotel } = await api(`hotels/${hotelId}`, { method: 'PATCH', body }));
        },
      ),

    rooms: () => {
      const num = (name, label, value, min, max) => h('label', null, label, h('input', { name, type: 'number', inputmode: 'numeric', min, max, value }));
      const first = num('first', st('firstFloor'), 1, 1, 60);
      const floors = num('floors', st('floors'), 2, 1, 30);
      const per = num('per', st('perFloor'), 5, 1, 60);
      const numbers = h('textarea', { name: 'numbers', rows: 2, onInput: preview });
      const chips = h('div', { class: 'room-preview', 'aria-live': 'polite' });
      const has = data.rooms.length;
      const clamp = (el, d) => {
        const i = el.querySelector('input');
        return Math.min(Number(i.max), Math.max(Number(i.min), Math.floor(Number(i.value)) || d));
      };
      function build() {
        const out = [];
        for (let f = clamp(first, 1), n = clamp(floors, 1); n > 0; n--, f++) out.push(`${f}01-${f}${String(clamp(per, 1)).padStart(2, '0')}`);
        numbers.value = out.join(', ');
        preview();
      }
      function preview() {
        const list = [...new Set(parseRoomNumbers(numbers.value))];
        fill(chips, h('strong', null, st('total').replace('{n}', list.length)), list.slice(0, 40).map((n) => h('span', null, n)), list.length > 40 ? h('span', null, '…') : null);
      }
      for (const el of [first, floors, per]) el.addEventListener('input', build);
      if (!has) build();
      else preview();
      return form(
        st('roomsTitle'),
        st('roomsLead'),
        [
          has ? h('p', { class: 'ok with-icon' }, icon('check', 18), st('existing').replace('{n}', has)) : null,
          h('div', { class: 'setup-numbers' }, first, floors, per),
          h('label', null, st('numbers'), numbers, h('small', null, st('numbersHelp'))),
          chips,
        ],
        async () => {
          const list = parseRoomNumbers(numbers.value);
          if (list.length || !has) await api(`hotels/${hotelId}/rooms`, { method: 'POST', body: { numbers: list } });
          data = await api(`hotels/${hotelId}`);
        },
      );
    },

    mode: () => form(st('modeTitle'), st('modeLead'), featurePicker(data.hotel, (hotel) => (data.hotel = hotel), { title: false }), async () => {}),

    // Seulement ce qui n'est pas déjà dans les infos : revenir à cette étape ne crée pas de doublon.
    info: () => {
      const missing = (ic) => !infos.some((i) => i.icon === ic);
      const input = (name, label, placeholder) => h('label', null, label, h('input', { name, maxlength: 200, autocomplete: 'off', placeholder }));
      return form(
        st('infoTitle'),
        st('infoLead'),
        [
          missing('wifi') ? [input('wifi', st('wifiName')), input('pass', st('wifiPass'))] : null,
          missing('utensils') ? input('breakfast', st('breakfast'), st('breakfastPh')) : null,
          missing('door') ? input('checkout', st('checkout'), st('checkoutPh')) : null,
          infos.length ? h('ul', { class: 'setup-infos' }, infos.map((i) => h('li', { class: 'with-icon' }, icon('check', 18), i.title))) : null,
        ],
        async ({ wifi, pass, breakfast, checkout }) => {
          // Textes en japonais, comme le reste des infos : l'API les traduit pour les clients.
          const add = [
            wifi && { icon: 'wifi', title: 'Wi-Fi', text: `ネットワーク名：${wifi}${pass ? `\nパスワード：${pass}` : ''}` },
            breakfast && { icon: 'utensils', title: '朝食', text: breakfast },
            checkout && { icon: 'door', title: 'チェックアウト', text: checkout },
          ].filter(Boolean);
          for (const body of add) infos.push((await api(`hotels/${hotelId}/info`, { method: 'POST', body })).item);
        },
        { skip: true },
      );
    },

    done: () => {
      const free = data.rooms.find((r) => !r.occupied);
      const err = errorBox();
      const trial = h('div', { class: 'card stack' });
      const tryIt = async (e) => {
        e.currentTarget.disabled = true;
        try {
          const { room } = await api(`r/${free.code}/checkin`, { method: 'POST' });
          fill(
            trial,
            h('p', null, st('tryPin')),
            h('p', { class: 'setup-pin' }, room.stayPin),
            h('a', { class: 'btn-big btn-primary', href: `/r/${free.code}?guest`, target: '_blank', rel: 'noopener' }, icon('user', 20), st('tryOpen')),
            h('a', { class: 'btn-big btn-neutral', href: `/r/${free.code}`, 'data-link': true }, icon('door', 20), `${t('room')} ${free.number}`),
          );
        } catch (ex) {
          showError(err, errText(ex));
        }
      };
      if (free)
        fill(
          trial,
          h('p', null, st('tryHelp').replace('{room}', free.number)),
          h('button', { class: 'btn-big btn-neutral', type: 'button', onClick: tryIt }, icon('user', 20), st('tryGuest')),
          err,
        );
      return h(
        'div',
        { class: 'stack step' },
        h(
          'div',
          { class: 'card stack center setup-done' },
          h('span', { class: 'done-mark' }, icon('check', 40)),
          h('h2', { tabindex: -1 }, st('doneTitle')),
          h('p', null, st('doneLead').replace('{n}', data.rooms.length)),
          h('a', { class: 'btn-big btn-primary', href: `/h/${hotelId}/qr`, 'data-link': true }, icon('printer', 22), t('printQr')),
        ),
        free ? trial : null,
        h('a', { class: 'btn-big btn-tile', href: `/h/${hotelId}?tab=team`, 'data-link': true }, icon('users', 22), st('addStaff')),
        h('a', { class: 'btn-big btn-tile', href: `/h/${hotelId}`, 'data-link': true }, icon('building', 22), st('openHotel')),
      );
    },
  };

  function draw() {
    const label = st('step').replace('{n}', step + 1).replace('{total}', STEPS.length);
    fill(
      box,
      h('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': 1, 'aria-valuemax': STEPS.length, 'aria-valuenow': step + 1, 'aria-label': label }, STEPS.map((_, i) => h('span', { class: i < step ? 'on' : i === step ? 'on now' : '' }))),
      h('small', null, label),
      views[STEPS[step]](),
    );
  }

  mount(topBar(st('wizard'), { back: '/' }), box);
  draw();
}
