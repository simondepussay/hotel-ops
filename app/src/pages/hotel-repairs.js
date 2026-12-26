// Onglet « 修理 » (pannes) de la page hôtel.
// Tout le staff signale une panne : photo, description, chambre ou lieu, et si la chambre est
// inutilisable (使用不可). La réception ou le responsable suit : 未対応 → 対応中 → 修理済, avec une note.
// Le responsable peut supprimer une fiche. Les photos sont privées (même principe que les objets trouvés).
import { h, fill } from '../dom.js';
import { icon } from '../icons.js';
import { t, errText, dateTime } from '../i18n/staff.js';
import { api } from '../api.js';
import { errorBox, showError, loading } from './common.js';
import { can } from '../rights.js';
import { shrink, photoUrl, lightbox } from './hotel-lost.js';

const STATUS_ICONS = { open: 'warning', doing: 'wrench', done: 'check' };
// Prochaine étape proposée pour chaque état.
const NEXT = { open: ['doing', 'done'], doing: ['done'], done: ['open'] };

/**
 * Dessine l'onglet dans `body`. `start` : une panne à signaler tout de suite
 * ({ roomId, text, requestId }, depuis une chambre ou une demande « 不具合 »).
 * Renvoie une fonction qui recharge la liste (appelée par le temps réel).
 */
export function drawRepairs(body, { hotelId, me, rooms, isCurrent, start = null }) {
  let items = null;
  let view = 'open'; // 'open' (未対応 + 対応中) ou 'done'
  let adding = start || null; // valeurs de départ du formulaire, ou null
  let pending = null; // { id, status } : changement en attente (note facultative)
  const canUpdate = can(me, 'front');
  const canDelete = can(me, 'manage');

  async function load() {
    try {
      ({ items } = await api(`hotels/${hotelId}/repairs`));
    } catch (e) {
      if (isCurrent()) fill(body, h('p', { class: 'error' }, errText(e)));
      return;
    }
    if (isCurrent()) draw();
  }

  function addForm(init) {
    let photo = null;
    const msg = errorBox();
    const preview = h('div', { class: 'lost-preview', hidden: true });
    const photoLabel = h('span', null, t('lostPhoto'));
    const file = h('input', {
      type: 'file',
      accept: 'image/*',
      capture: 'environment',
      class: 'visually-hidden',
      onChange: async () => {
        const f = file.files?.[0];
        if (!f) return;
        try {
          photo = await shrink(f);
          fill(preview, h('img', { src: photo, alt: '' }));
          preview.hidden = false;
          photoLabel.textContent = t('lostPhotoChange');
        } catch (e) {
          showError(msg, errText(e));
        }
      },
    });
    const text = h('input', { name: 'text', required: true, maxlength: 300, placeholder: t('repairTextPlaceholder'), value: init.text || '' });
    const room = h(
      'select',
      { name: 'room', onChange: () => (oos.disabled = !room.value) },
      h('option', { value: '' }, t('lostNoRoom')),
      [...rooms()]
        .sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }))
        .map((r) => h('option', { value: r.id, selected: r.id === init.roomId }, r.number)),
    );
    const place = h('input', { name: 'place', maxlength: 80, placeholder: t('repairPlacePlaceholder') });
    const oos = h('input', { type: 'checkbox', disabled: !init.roomId });
    const save = h('button', { class: 'btn-big btn-primary', type: 'submit' }, icon('check'), t('repairSave'));
    return h(
      'form',
      {
        class: 'card stack lost-form',
        onSubmit: async (e) => {
          e.preventDefault();
          msg.hidden = true;
          save.disabled = true;
          try {
            const { item } = await api(`hotels/${hotelId}/repairs`, {
              method: 'POST',
              body: { text: text.value, roomId: room.value || null, place: place.value, photo, outOfService: oos.checked, requestId: init.requestId || null },
            });
            items = [item, ...items.filter((x) => x.id !== item.id)];
            adding = null;
            view = 'open';
            draw();
          } catch (err) {
            save.disabled = false;
            showError(msg, errText(err));
          }
        },
      },
      h('h2', { class: 'with-icon' }, icon('wrench', 22), t('repairAdd')),
      init.requestId ? h('p', { class: 'muted' }, t('repairFromRequest')) : null,
      h('label', { class: 'btn-big btn-tile lost-photo-btn' }, icon('camera', 22), photoLabel, file),
      preview,
      h('label', null, t('repairText'), text),
      h('div', { class: 'lost-where' }, h('label', null, t('lostRoom'), room), h('label', null, t('lostPlace'), place)),
      h('label', { class: 'check repair-oos-check' }, oos, h('span', null, h('strong', null, t('repairOos')), h('small', null, t('repairOosHelp')))),
      msg,
      h(
        'div',
        { class: 'lost-actions' },
        h('button', { class: 'btn-big btn-neutral', type: 'button', onClick: () => ((adding = null), draw()) }, t('cancel')),
        save,
      ),
    );
  }

  async function update(item, body) {
    const { item: next } = await api(`hotels/${hotelId}/repairs/${item.id}`, { method: 'PATCH', body });
    items = items.map((x) => (x.id === next.id ? next : x));
    pending = null;
    draw();
  }

  function itemCard(item) {
    const thumb = h('button', { class: 'lost-thumb', type: 'button', 'aria-label': item.text, disabled: !item.hasPhoto }, icon('wrench', 28));
    if (item.hasPhoto) {
      photoUrl(hotelId, item.id, 'repairs')
        .then((src) => {
          fill(thumb, h('img', { src, alt: '' }));
          thumb.onclick = () => lightbox(src, item.text);
        })
        .catch(() => {});
    }
    const where = [item.roomNumber ? `${t('lostRoom')} ${item.roomNumber}` : null, item.place || null].filter(Boolean).join(' · ');
    const days = Math.floor((Date.now() - new Date(item.reportedAt)) / 86400000);
    const last = item.history[item.history.length - 1];
    const notes = item.history.filter((x) => x.note);
    const msg = errorBox();
    let actions = null;
    if (pending?.id === item.id) {
      const note = h('input', { maxlength: 300, placeholder: t('repairNote') });
      actions = h(
        'div',
        { class: 'stack lost-pending' },
        h('strong', { class: 'with-icon' }, icon(STATUS_ICONS[pending.status], 18), t('repair_' + pending.status)),
        note,
        msg,
        h(
          'div',
          { class: 'lost-actions' },
          h('button', { class: 'btn-small btn-neutral', type: 'button', onClick: () => ((pending = null), draw()) }, t('cancel')),
          h(
            'button',
            { class: 'btn-small btn-primary', type: 'button', onClick: () => update(item, { status: pending.status, note: note.value }).catch((e) => showError(msg, errText(e))) },
            t('lostConfirm'),
          ),
        ),
      );
    } else if (canUpdate || canDelete) {
      actions = h(
        'div',
        { class: 'row-actions' },
        canUpdate
          ? NEXT[item.status].map((s) =>
              h('button', { class: 'btn-small btn-neutral', type: 'button', onClick: () => ((pending = { id: item.id, status: s }), draw()) }, icon(STATUS_ICONS[s], 16), t('repairTo_' + s)),
            )
          : null,
        canUpdate && item.roomId && item.status !== 'done'
          ? h(
              'button',
              { class: 'btn-small btn-neutral', type: 'button', onClick: () => update(item, { outOfService: !item.outOfService }).catch((e) => showError(msg, errText(e))) },
              icon('door', 16),
              item.outOfService ? t('repairOosOff') : t('repairOosOn'),
            )
          : null,
        canDelete
          ? h(
              'button',
              {
                class: 'btn-small btn-danger',
                type: 'button',
                onClick: async () => {
                  if (!confirm(t('repairDeleteConfirm'))) return;
                  try {
                    await api(`hotels/${hotelId}/repairs/${item.id}`, { method: 'DELETE' });
                    items = items.filter((x) => x.id !== item.id);
                    draw();
                  } catch (e) {
                    showError(msg, errText(e));
                  }
                },
              },
              icon('trash', 16),
              t('lostDelete'),
            )
          : null,
        msg,
      );
    }
    return h(
      'li',
      { class: `card lost-item repair-item ${item.status}` },
      thumb,
      h(
        'div',
        { class: 'lost-body' },
        h(
          'div',
          { class: 'repair-badges' },
          h('span', { class: `repair-status ${item.status}` }, icon(STATUS_ICONS[item.status], 14), t('repair_' + item.status)),
          item.outOfService && item.status !== 'done' ? h('span', { class: 'repair-oos' }, t('outOfService')) : null,
          item.fromRequest ? h('span', { class: 'repair-guest' }, t('repairGuest')) : null,
        ),
        h('strong', { class: 'lost-text' }, item.text),
        where ? h('span', { class: 'lost-where-line' }, where) : null,
        h('small', null, `${dateTime(item.reportedAt)} · ${t('repairBy')} ${item.reportedBy}`),
        item.status !== 'done'
          ? h('span', { class: 'lost-days' + (days >= 3 ? ' old' : '') }, t('repairDays').replace('{n}', String(days)))
          : last
            ? h('small', null, `${t('repair_done')} · ${dateTime(last.at)} · ${last.by}`)
            : null,
        notes.length
          ? h(
              'ul',
              { class: 'repair-notes' },
              notes.map((n) => h('li', null, h('small', null, `${dateTime(n.at)} · ${n.by} · ${t('repair_' + n.status)}`), h('p', null, n.note))),
            )
          : null,
        actions,
      ),
    );
  }

  function draw() {
    const open = items.filter((x) => x.status !== 'done');
    const done = items.filter((x) => x.status === 'done');
    // Les pannes non réparées : hors service d'abord, puis les plus anciennes.
    const shown =
      view === 'open'
        ? [...open].sort((a, b) => Number(b.outOfService) - Number(a.outOfService) || a.reportedAt.localeCompare(b.reportedAt))
        : done;
    fill(
      body,
      adding
        ? addForm(adding)
        : h('button', { class: 'btn-big btn-primary', onClick: () => ((adding = {}), draw()) }, icon('plus'), t('repairAdd')),
      h(
        'div',
        { class: 'filters' },
        [
          ['open', t('repairOpenList'), open.length],
          ['done', t('repair_done'), done.length],
        ].map(([k, label, n]) =>
          h('button', { class: 'filter' + (view === k ? ' active' : ''), onClick: () => ((view = k), (pending = null), draw()) }, `${label} (${n})`),
        ),
      ),
      shown.length
        ? h('ul', { class: 'lost-list' }, shown.map(itemCard))
        : h('p', { class: 'empty' }, view === 'open' ? t('repairEmpty') : t('repairEmptyDone')),
    );
  }

  fill(body, loading());
  load();
  return () => !adding && !pending && load();
}
