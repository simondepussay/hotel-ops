// Onglet « 忘れ物 » (objets trouvés) de la page hôtel.
// Tout le staff enregistre un objet : photo, description, chambre ou lieu. La réception note
// ensuite ce qu'il est devenu (rendu, remis à la police, jeté). Le responsable peut supprimer une fiche.
// Les photos sont privées : elles passent par l'API avec le jeton, puis sont affichées en blob:.
import { h, fill } from '../dom.js';
import { icon } from '../icons.js';
import { t, errText, dateTime } from '../i18n/staff.js';
import { api, session } from '../api.js';
import { errorBox, showError, loading } from './common.js';
import { can } from '../rights.js';

const CLOSE_STATUSES = ['returned', 'police', 'disposed'];
const STATUS_ICONS = { returned: 'check', police: 'badge', disposed: 'trash' };
const photoUrls = new Map(); // id → adresse blob: déjà chargée (gardée pendant la session)

// Réduit la photo avant l'envoi (1280 px de côté au plus, JPEG) : ≈ 150–250 Ko au lieu de plusieurs Mo.
export async function shrink(file) {
  const img = await createImageBitmap(file).catch(() => null);
  if (!img) throw Object.assign(new Error('bad_photo'), { code: 'bad_photo' });
  const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.75);
}

// `kind` : 'lost' (objets trouvés) ou 'repairs' (pannes), même principe.
export async function photoUrl(hotelId, id, kind = 'lost') {
  if (!photoUrls.has(id)) {
    const res = await fetch(`/api/hotels/${hotelId}/${kind}/${id}/photo`, { headers: { 'x-hotel-token': session.token || '' } });
    if (!res.ok) throw new Error('photo');
    photoUrls.set(id, URL.createObjectURL(await res.blob()));
  }
  return photoUrls.get(id);
}

// Photo en grand, par-dessus la page. Appui n'importe où ou Échap pour fermer.
export function lightbox(src, alt) {
  const close = () => {
    el.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e) => e.key === 'Escape' && close();
  const el = h('div', { class: 'lightbox', role: 'dialog', 'aria-label': alt, onClick: close }, h('img', { src, alt }));
  document.addEventListener('keydown', onKey);
  document.body.append(el);
}

/**
 * Dessine l'onglet dans `body`. `rooms()` donne les chambres de l'hôtel (pour le choix de la chambre).
 * Renvoie une fonction qui recharge la liste (appelée par le temps réel).
 */
export function drawLost(body, { hotelId, me, rooms, isCurrent }) {
  let items = null;
  let view = 'stored'; // 'stored' ou 'closed'
  let adding = false;
  let pending = null; // { id, status } : changement de statut en attente de confirmation (avec une note)
  const canClose = can(me, 'front');
  const canDelete = can(me, 'manage');

  async function load() {
    try {
      ({ items } = await api(`hotels/${hotelId}/lost`));
    } catch (e) {
      if (isCurrent()) fill(body, h('p', { class: 'error' }, errText(e)));
      return;
    }
    if (isCurrent()) draw();
  }

  function addForm() {
    let photo = null;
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
    const text = h('input', { name: 'text', required: true, maxlength: 300, placeholder: t('lostTextPlaceholder') });
    const room = h(
      'select',
      { name: 'room' },
      h('option', { value: '' }, t('lostNoRoom')),
      [...rooms()]
        .sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }))
        .map((r) => h('option', { value: r.id }, r.number)),
    );
    const place = h('input', { name: 'place', maxlength: 80, placeholder: t('lostPlacePlaceholder') });
    const msg = errorBox();
    const save = h('button', { class: 'btn-big btn-primary', type: 'submit' }, icon('check'), t('lostSave'));
    return h(
      'form',
      {
        class: 'card stack lost-form',
        onSubmit: async (e) => {
          e.preventDefault();
          msg.hidden = true;
          save.disabled = true;
          try {
            const { item } = await api(`hotels/${hotelId}/lost`, {
              method: 'POST',
              body: { text: text.value, roomId: room.value || null, place: place.value, photo },
            });
            items = [item, ...items.filter((x) => x.id !== item.id)];
            adding = false;
            view = 'stored';
            draw();
          } catch (err) {
            save.disabled = false;
            showError(msg, errText(err));
          }
        },
      },
      h('h2', { class: 'with-icon' }, icon('box', 22), t('lostAdd')),
      h('label', { class: 'btn-big btn-tile lost-photo-btn' }, icon('camera', 22), photoLabel, file),
      preview,
      h('label', null, t('lostText'), text),
      h('div', { class: 'lost-where' }, h('label', null, t('lostRoom'), room), h('label', null, t('lostPlace'), place)),
      msg,
      h(
        'div',
        { class: 'lost-actions' },
        h('button', { class: 'btn-big btn-neutral', type: 'button', onClick: () => ((adding = false), draw()) }, t('cancel')),
        save,
      ),
    );
  }

  async function setStatus(item, status, note) {
    const { item: next } = await api(`hotels/${hotelId}/lost/${item.id}`, { method: 'PATCH', body: { status, note } });
    items = items.map((x) => (x.id === next.id ? next : x));
    pending = null;
    draw();
  }

  function itemCard(item) {
    const thumb = h('button', { class: 'lost-thumb', type: 'button', 'aria-label': item.text, disabled: !item.hasPhoto }, icon('box', 28));
    if (item.hasPhoto) {
      photoUrl(hotelId, item.id)
        .then((src) => {
          fill(thumb, h('img', { src, alt: '' }));
          thumb.onclick = () => lightbox(src, item.text);
        })
        .catch(() => {});
    }
    const days = Math.floor((Date.now() - new Date(item.foundAt)) / 86400000);
    const where = [item.roomNumber ? `${t('lostRoom')} ${item.roomNumber}` : null, item.place || null].filter(Boolean).join(' · ');
    const msg = errorBox();
    let actions = null;
    if (pending?.id === item.id) {
      const note = h('input', { maxlength: 300, placeholder: t('lostNote') });
      actions = h(
        'div',
        { class: 'stack lost-pending' },
        h('strong', { class: 'with-icon' }, icon(STATUS_ICONS[pending.status], 18), t('lost_' + pending.status)),
        note,
        msg,
        h(
          'div',
          { class: 'lost-actions' },
          h('button', { class: 'btn-small btn-neutral', type: 'button', onClick: () => ((pending = null), draw()) }, t('cancel')),
          h(
            'button',
            {
              class: 'btn-small btn-primary',
              type: 'button',
              onClick: () => setStatus(item, pending.status, note.value).catch((e) => showError(msg, errText(e))),
            },
            t('lostConfirm'),
          ),
        ),
      );
    } else if (item.status === 'stored' && canClose) {
      actions = h(
        'div',
        { class: 'row-actions' },
        CLOSE_STATUSES.map((s) =>
          h('button', { class: 'btn-small btn-neutral', type: 'button', onClick: () => ((pending = { id: item.id, status: s }), draw()) }, icon(STATUS_ICONS[s], 16), t('lost_' + s)),
        ),
      );
    } else if (item.status !== 'stored') {
      actions = h(
        'div',
        { class: 'row-actions' },
        canClose
          ? h('button', { class: 'btn-small btn-neutral', type: 'button', onClick: () => setStatus(item, 'stored').catch((e) => showError(msg, errText(e))) }, icon('undo', 16), t('lostReopen'))
          : null,
        canDelete
          ? h(
              'button',
              {
                class: 'btn-small btn-danger',
                type: 'button',
                onClick: async () => {
                  if (!confirm(t('lostDeleteConfirm'))) return;
                  try {
                    await api(`hotels/${hotelId}/lost/${item.id}`, { method: 'DELETE' });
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
      { class: 'card lost-item' + (item.status === 'stored' ? '' : ' closed') },
      thumb,
      h(
        'div',
        { class: 'lost-body' },
        h('strong', { class: 'lost-text' }, item.text),
        where ? h('span', { class: 'lost-where-line' }, where) : null,
        h('small', null, `${dateTime(item.foundAt)} · ${t('lostFoundBy')} ${item.foundBy}`),
        item.status === 'stored'
          ? h('span', { class: 'lost-days' + (days >= 7 ? ' old' : '') }, t('lostDays').replace('{n}', String(days)))
          : h(
              'span',
              { class: 'lost-status with-icon' },
              icon(STATUS_ICONS[item.status], 16),
              `${t('lost_' + item.status)} · ${dateTime(item.closedAt)}${item.closedBy ? ' · ' + item.closedBy : ''}`,
            ),
        item.note ? h('p', { class: 'lost-note' }, item.note) : null,
        actions,
      ),
    );
  }

  function draw() {
    const stored = items.filter((x) => x.status === 'stored');
    const closed = items.filter((x) => x.status !== 'stored');
    const shown = view === 'stored' ? stored : closed;
    fill(
      body,
      adding
        ? addForm()
        : h('button', { class: 'btn-big btn-primary', onClick: () => ((adding = true), draw()) }, icon('plus'), t('lostAdd')),
      h(
        'div',
        { class: 'filters' },
        [
          ['stored', t('lostStored'), stored.length],
          ['closed', t('lostClosed'), closed.length],
        ].map(([k, label, n]) =>
          h('button', { class: 'filter' + (view === k ? ' active' : ''), onClick: () => ((view = k), (pending = null), draw()) }, `${label} (${n})`),
        ),
      ),
      shown.length
        ? h('ul', { class: 'lost-list' }, shown.map(itemCard))
        : h('p', { class: 'empty' }, view === 'stored' ? t('lostEmpty') : t('lostEmptyClosed')),
    );
  }

  fill(body, loading());
  load();
  // Rechargement par le temps réel, sauf pendant une saisie (pour ne rien effacer).
  return () => !adding && !pending && load();
}
