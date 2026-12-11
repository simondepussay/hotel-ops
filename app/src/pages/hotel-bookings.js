// Onglet « Réservations » de la page hôtel.
// Le director crée les installations réservables (bain privé, activité…) à partir d'un modèle.
// Tout le staff voit le planning d'aujourd'hui et de demain, peut réserver pour une chambre
// (client qui appelle la réception) et annuler une réservation.
import { h, fill } from '../dom.js';
import { icon } from '../icons.js';
import { t, errText, lang } from '../i18n/staff.js';
import { api } from '../api.js';
import { errorBox, showError, loading } from './common.js';

// Mêmes icônes que celles acceptées par l'API (api/src/functions/info.js).
const ICONS = ['bath', 'sparkle', 'utensils', 'cup', 'bed', 'car', 'key', 'bell', 'door', 'clock', 'info', 'phone'];
// Mêmes durées que l'API (SLOT_LENGTHS dans api/src/functions/bookings.js).
const SLOT_LENGTHS = [15, 20, 30, 45, 50, 60, 90, 120, 180];

// Modèles : tout est déjà rempli, le director n'a qu'à vérifier et enregistrer.
const PRESETS = [
  { key: 'privateBath', icon: 'bath', from: '15:00', to: '23:00', slotMin: 45, capacity: 1 },
  { key: 'activity', icon: 'sparkle', from: '10:00', to: '17:00', slotMin: 60, capacity: 8 },
  { key: 'other', icon: 'info', from: '09:00', to: '18:00', slotMin: 30, capacity: 1 },
];

const toMin = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const toHHMM = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const fmt = (key, n) => t(key).replace('{n}', n);

// Débuts des créneaux (même calcul que l'API).
function slotsOf(f) {
  const out = [];
  for (let s = toMin(f.from); s + f.slotMin <= toMin(f.to); s += f.slotMin) out.push(s);
  return out;
}

function dayLabel(date) {
  return new Date(date + 'T00:00:00').toLocaleDateString(lang, { month: 'numeric', day: 'numeric', weekday: 'short' });
}

/**
 * Dessine l'onglet dans `body`.
 * `rooms()` renvoie les chambres déjà chargées par la page hôtel (pour choisir une chambre occupée).
 * `isCurrent()` dit si l'onglet est toujours affiché.
 * Renvoie une fonction `reload()` que la page appelle quand un signal temps réel arrive.
 */
export function drawBookings(body, { hotelId, isDirector, rooms, isCurrent }) {
  let data = null; // { facilities, days: [{ date, bookings }], now }
  let day = 0; // 0 = aujourd'hui, 1 = demain
  let editing = null; // installation en cours de création ou de modification
  let adding = null; // { facilityId, start } : le staff choisit une chambre pour ce créneau

  async function load() {
    try {
      data = await api(`hotels/${hotelId}/bookings`);
    } catch (e) {
      if (isCurrent()) fill(body, h('p', { class: 'error' }, errText(e)));
      return;
    }
    render();
  }

  // Nom et description dans la langue du staff (traduction si elle existe).
  function shown(f) {
    const tr = f.lang && f.lang !== lang ? f.tr?.[lang] : null;
    return { name: tr?.title || f.name, text: tr ? tr.text : f.text, translated: !!tr };
  }

  function editor() {
    const state = editing;
    const err = errorBox();
    const name = h('input', { value: state.name, required: true, maxlength: 60 });
    const text = h('textarea', { rows: 2, maxlength: 500 });
    text.value = state.text;
    const from = h('input', { type: 'time', value: state.from, step: 300, required: true });
    const to = h('input', { type: 'time', value: state.to, step: 300, required: true });
    const slot = h(
      'select',
      null,
      SLOT_LENGTHS.map((m) => h('option', { value: m, selected: m === state.slotMin }, fmt('bkMinutes', m))),
    );
    const capacity = h('input', { type: 'number', min: 1, max: 50, value: state.capacity, required: true, inputmode: 'numeric' });
    const save = h('button', { class: 'btn-big btn-primary', type: 'submit' }, icon('check'), t('save'));
    const picker = h(
      'div',
      { class: 'icon-picker', role: 'radiogroup', 'aria-label': t('infoIcon') },
      ICONS.map((ic) =>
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
    return h(
      'form',
      {
        class: 'card stack info-editor',
        onSubmit: async (e) => {
          e.preventDefault();
          showError(err, '');
          save.disabled = true;
          save.lastChild.textContent = t('infoSaving');
          const payload = {
            icon: state.icon,
            name: name.value,
            text: text.value,
            from: from.value,
            to: to.value,
            slotMin: Number(slot.value),
            capacity: Number(capacity.value),
          };
          try {
            if (state.id) await api(`hotels/${hotelId}/facilities/${state.id}`, { method: 'PATCH', body: payload });
            else await api(`hotels/${hotelId}/facilities`, { method: 'POST', body: payload });
            editing = null;
            await load();
          } catch (ex) {
            showError(err, errText(ex));
            save.disabled = false;
            save.lastChild.textContent = t('save');
          }
        },
      },
      h('h2', null, state.id ? t('bkEditFacility') : t('bkNewFacility')),
      h('div', { class: 'stack-tight' }, h('span', { class: 'field-label' }, t('infoIcon')), picker),
      h('label', null, t('bkName'), name),
      h('label', null, t('bkText'), text),
      h('div', { class: 'bk-fields' }, h('label', null, t('bkFrom'), from), h('label', null, t('bkTo'), to)),
      h('div', { class: 'bk-fields' }, h('label', null, t('bkSlot'), slot), h('label', null, t('bkCapacity'), capacity)),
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
  }

  // Petit formulaire pour réserver un créneau au nom d'une chambre occupée.
  function addForm(f, date, start) {
    const occupied = rooms().filter((r) => r.occupied);
    if (!occupied.length) return h('p', { class: 'hint' }, t('bkNoOccupied'));
    const select = h(
      'select',
      { 'aria-label': t('bkChooseRoom') },
      occupied.map((r) => h('option', { value: r.id }, `${t('room')} ${r.number}`)),
    );
    const err = errorBox();
    return h(
      'form',
      {
        class: 'bk-add',
        onSubmit: async (e) => {
          e.preventDefault();
          try {
            await api(`hotels/${hotelId}/bookings`, {
              method: 'POST',
              body: { facilityId: f.id, date, start: toHHMM(start), roomId: select.value },
            });
            adding = null;
            await load();
          } catch (ex) {
            showError(err, errText(ex));
          }
        },
      },
      select,
      h('button', { class: 'btn-small btn-primary', type: 'submit' }, icon('check', 16), t('bkAdd')),
      h(
        'button',
        {
          class: 'btn-small',
          type: 'button',
          onClick: () => {
            adding = null;
            render();
          },
        },
        t('cancel'),
      ),
      err,
    );
  }

  function facilityCard(f) {
    const s = shown(f);
    const { date, bookings } = data.days[day];
    const isToday = day === 0;
    const mine = bookings.filter((b) => b.facilityId === f.id);
    if (editing && editing.id === f.id) return h('li', null, editor());
    return h(
      'li',
      { class: 'card bk-facility' },
      h(
        'div',
        { class: 'bk-head' },
        h('span', { class: 'info-icon' }, icon(f.icon, 24)),
        h(
          'div',
          { class: 'info-main' },
          h('strong', null, s.name),
          h(
            'small',
            { class: 'hint' },
            `${f.from}–${f.to} · ${fmt('bkMinutes', f.slotMin)} · ${fmt('bkPlaces', f.capacity)}`,
          ),
          s.text ? h('p', { class: 'info-text' }, s.text) : null,
          s.translated ? h('small', { lang: f.lang }, `${t('showOriginal')} (${f.lang}) : ${f.name}`) : null,
        ),
        isDirector
          ? h(
              'div',
              { class: 'row-actions info-actions' },
              h(
                'button',
                {
                  class: 'btn-small btn-icon',
                  'aria-label': `${t('edit')} ${f.name}`,
                  title: t('edit'),
                  onClick: () => {
                    editing = { ...f };
                    adding = null;
                    render();
                  },
                },
                icon('pencil', 18),
              ),
              h(
                'button',
                {
                  class: 'btn-small btn-icon',
                  'aria-label': `${t('delete')} ${f.name}`,
                  title: t('delete'),
                  onClick: async () => {
                    if (!confirm(`${t('bkDeleteConfirm')}\n${f.name}`)) return;
                    await api(`hotels/${hotelId}/facilities/${f.id}`, { method: 'DELETE' });
                    await load();
                  },
                },
                icon('trash', 18),
              ),
            )
          : null,
      ),
      h(
        'ul',
        { class: 'bk-slots' },
        slotsOf(f).map((start) => {
          const hhmm = toHHMM(start);
          const here = mine.filter((b) => b.start === hhmm);
          const past = isToday && start <= data.now.min;
          const free = f.capacity - here.length;
          const open = adding && adding.facilityId === f.id && adding.start === start;
          return h(
            'li',
            { class: 'bk-slot' + (past ? ' past' : '') + (free <= 0 ? ' full' : '') },
            h('span', { class: 'bk-time' }, `${hhmm}–${toHHMM(start + f.slotMin)}`),
            h(
              'span',
              { class: 'bk-rooms' },
              here.map((b) =>
                h(
                  'span',
                  { class: 'bk-room' },
                  `${b.roomNumber}`,
                  past
                    ? null
                    : h(
                        'button',
                        {
                          class: 'bk-x',
                          'aria-label': `${t('cancel')} : ${t('room')} ${b.roomNumber} ${hhmm}`,
                          title: t('cancel'),
                          onClick: async () => {
                            if (!confirm(`${t('bkCancelConfirm')}\n${t('room')} ${b.roomNumber} · ${hhmm} · ${s.name}`)) return;
                            await api(`hotels/${hotelId}/bookings/${date}/${encodeURIComponent(b.id)}`, { method: 'DELETE' });
                            await load();
                          },
                        },
                        icon('close', 14),
                      ),
                ),
              ),
            ),
            h('span', { class: 'bk-free' }, free <= 0 ? t('bkFull') : fmt('bkFree', free)),
            !past && free > 0 && !open
              ? h(
                  'button',
                  {
                    class: 'btn-small btn-icon',
                    'aria-label': `${t('bkAdd')} ${hhmm}`,
                    title: t('bkAdd'),
                    onClick: () => {
                      adding = { facilityId: f.id, start };
                      render();
                    },
                  },
                  icon('plus', 16),
                )
              : null,
            open ? addForm(f, date, start) : null,
          );
        }),
      ),
    );
  }

  function render() {
    if (!isCurrent() || !data) return;
    const list = data.facilities;
    fill(
      body,
      h('p', { class: 'hint with-icon' }, icon('clock', 18), isDirector ? t('bkLead') : t('bkStaffLead')),
      isDirector && !editing
        ? h(
            'section',
            { class: 'stack-tight' },
            h('h2', null, t('bkAddFacility')),
            h(
              'div',
              { class: 'preset-grid' },
              PRESETS.map((p) =>
                h(
                  'button',
                  {
                    class: 'preset',
                    onClick: () => {
                      editing = { id: null, icon: p.icon, name: p.key === 'other' ? '' : t('p_' + p.key), text: '', from: p.from, to: p.to, slotMin: p.slotMin, capacity: p.capacity };
                      adding = null;
                      render();
                    },
                  },
                  icon(p.icon, 24),
                  h('span', null, t('p_' + p.key)),
                ),
              ),
            ),
          )
        : null,
      editing && !editing.id ? editor() : null,
      list.length
        ? h(
            'div',
            { class: 'filters bk-days' },
            data.days.map((d, i) =>
              h(
                'button',
                {
                  class: 'filter' + (day === i ? ' active' : ''),
                  'aria-pressed': String(day === i),
                  onClick: () => {
                    day = i;
                    adding = null;
                    render();
                  },
                },
                `${i === 0 ? t('bkToday') : t('bkTomorrow')} · ${dayLabel(d.date)} (${d.bookings.length})`,
              ),
            ),
          )
        : null,
      list.length
        ? h('ul', { class: 'info-list' }, list.map(facilityCard))
        : h('p', { class: 'empty' }, isDirector ? t('bkEmpty') : t('bkEmptyStaff')),
    );
  }

  fill(body, loading());
  load();
  // Rechargement demandé par la page (signal temps réel) : pas pendant que l'on écrit dans un formulaire.
  return () => {
    if (!editing && !adding) load();
  };
}
