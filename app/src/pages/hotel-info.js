// Onglet « Infos » de la page hôtel : les informations montrées aux clients
// (petit-déjeuner, Wi-Fi, bain, départ…).
// Le director ajoute une info en partant d'un modèle (icône et titre déjà remplis), la modifie,
// la supprime ou change l'ordre. Le staff peut seulement lire, pour répondre aux clients.
import { h, fill } from '../dom.js';
import { icon } from '../icons.js';
import { t, errText, lang } from '../i18n/staff.js';
import { api } from '../api.js';
import { errorBox, showError, loading } from './common.js';
import { faqIn } from '../faq.js';

// Mêmes icônes que celles acceptées par l'API (api/src/functions/info.js).
const INFO_ICONS = ['info', 'cup', 'utensils', 'wifi', 'bath', 'clock', 'car', 'phone', 'key', 'bed', 'bell', 'door', 'pin', 'chat'];

// Modèles : [nom, icône]. Le titre (p_…) et l'exemple (h_…) viennent des traductions du staff.
const PRESETS = [
  ['breakfast', 'cup'],
  ['dinner', 'utensils'],
  ['wifi', 'wifi'],
  ['bath', 'bath'],
  ['checkout', 'clock'],
  ['parking', 'car'],
  ['emergency', 'phone'],
  ['sights', 'pin'],
  ['faq', 'chat'],
  ['other', 'info'],
];

// Lien de carte par défaut : recherche Google Maps sur le nom (le même que celui que voit le client).
export const mapSearch = (name) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name)}`;

/**
 * Dessine l'onglet dans `body`.
 * `isCurrent()` dit si l'onglet est toujours affiché (on ne dessine rien si on en est parti pendant le chargement).
 */
export async function drawInfo(body, { hotelId, canEdit, isCurrent }) {
  let items = [];
  // Coupons sur 30 jours : counts « infoId|nom du lieu » → ouvertures ; uses shopId → utilisations ;
  // shops shopId → { pin, key } (code PIN et lien de la page commerçant, seulement pour qui gère).
  let couponStats = { counts: {}, uses: {}, shops: {} };
  let editing = null; // { id: null | string, icon, title, text, hint }

  fill(body, loading());
  try {
    ({ items } = await api(`hotels/${hotelId}/info`));
    couponStats = await api(`hotels/${hotelId}/coupon-stats`).catch(() => ({ counts: {}, uses: {}, shops: {} }));
  } catch (e) {
    fill(body, h('p', { class: 'error' }, errText(e)));
    return;
  }
  if (!isCurrent()) return;
  render();

  // Titre et texte dans la langue du staff (traduction si elle existe).
  function shown(it) {
    const tr = it.lang && it.lang !== lang ? it.tr?.[lang] : null;
    return { title: tr?.title || it.title, text: tr ? tr.text : it.text, translated: !!tr };
  }

  function startNew(name, ic) {
    editing = {
      id: null,
      icon: ic,
      title: name === 'other' ? '' : t('p_' + name),
      text: '',
      hint: t('h_' + name),
      // Alentours : on commence avec un lieu vide.
      places: name === 'sights' ? [{ name: '', nameEn: '', minutes: '', url: '', text: '', coupon: '', couponUntil: '' }] : null,
      // Questions fréquentes : on commence avec une question vide.
      qa: name === 'faq' ? [{ q: '', a: '' }] : null,
    };
    render();
  }

  // Liste des lieux (info « 周辺観光 ») : une carte par lieu, avec ajout et suppression.
  function placesEditor(state) {
    const box = h('div', { class: 'stack-tight places-editor' });
    const draw = () =>
      fill(
        box,
        h('span', { class: 'field-label' }, t('placesTitle')),
        h('p', { class: 'hint' }, t('placesHelp')),
        state.places.map((p, i) =>
          h(
            'div',
            { class: 'place-row' },
            h(
              'div',
              { class: 'place-line' },
              h('label', { class: 'place-name' }, t('placeName'), h('input', { value: p.name, maxlength: 60, required: true, placeholder: t('placeNamePh'), onInput: (e) => (p.name = e.target.value) })),
              h('label', { class: 'place-min' }, t('placeMinutes'), h('input', { value: p.minutes ?? '', type: 'number', min: 0, max: 300, inputmode: 'numeric', onInput: (e) => (p.minutes = e.target.value) })),
            ),
            h('label', null, t('placeNameEn'), h('input', { value: p.nameEn || '', maxlength: 60, lang: 'en', placeholder: t('placeNameEnPh'), onInput: (e) => (p.nameEn = e.target.value) })),
            h('label', null, t('placeText'), h('input', { value: p.text, maxlength: 200, placeholder: t('placeTextPh'), onInput: (e) => (p.text = e.target.value) })),
            h('label', null, t('placeUrl'), h('input', { value: p.url, type: 'url', maxlength: 500, placeholder: 'https://maps.app.goo.gl/…', onInput: (e) => (p.url = e.target.value) })),
            h(
              'div',
              { class: 'place-line place-coupon' },
              h('label', { class: 'place-name' }, h('span', { class: 'with-icon' }, icon('ticket', 16), t('placeCoupon')), h('input', { value: p.coupon || '', maxlength: 80, placeholder: t('placeCouponPh'), onInput: (e) => (p.coupon = e.target.value) })),
              h('label', { class: 'place-until' }, t('placeCouponUntil'), h('input', { value: p.couponUntil || '', type: 'date', onInput: (e) => (p.couponUntil = e.target.value) })),
            ),
            h(
              'label',
              { class: 'place-pin' },
              t('shopPin'),
              h('input', { value: p.shopPin || '', inputmode: 'numeric', pattern: '[0-9]{4}', maxlength: 4, placeholder: '----', onInput: (e) => (p.shopPin = e.target.value.replace(/\D/g, '')) }),
              h('small', { class: 'hint' }, t('shopPinHelp')),
            ),
            h(
              'div',
              { class: 'place-actions' },
              h('a', { class: 'btn-small btn-neutral', href: p.url || mapSearch(p.name || ''), target: '_blank', rel: 'noopener' }, icon('map', 16), t('placeCheck')),
              h('button', { type: 'button', class: 'btn-small btn-neutral', onClick: () => (state.places.splice(i, 1), draw()) }, icon('trash', 16), t('delete')),
            ),
          ),
        ),
        state.places.length < 12
          ? h('button', { type: 'button', class: 'btn-small btn-neutral', onClick: () => (state.places.push({ name: '', nameEn: '', minutes: '', url: '', text: '', coupon: '', couponUntil: '' }), draw()) }, icon('plus', 16), t('placeAdd'))
          : null,
      );
    draw();
    return box;
  }

  // Questions fréquentes (info « よくある質問 ») : une carte par question, avec ajout et suppression.
  function qaEditor(state) {
    const box = h('div', { class: 'stack-tight places-editor' });
    const draw = () =>
      fill(
        box,
        h('span', { class: 'field-label' }, t('qaTitle')),
        h('p', { class: 'hint' }, t('qaHelp')),
        state.qa.map((x, i) =>
          h(
            'div',
            { class: 'place-row' },
            h('label', null, t('qaQ'), h('input', { value: x.q, maxlength: 120, placeholder: t('qaQPh'), onInput: (e) => (x.q = e.target.value) })),
            h('label', null, t('qaA'), h('textarea', { rows: 2, maxlength: 600, onInput: (e) => (x.a = e.target.value) }, x.a)),
            h(
              'div',
              { class: 'place-actions' },
              h('button', { type: 'button', class: 'btn-small btn-neutral', onClick: () => (state.qa.splice(i, 1), draw()) }, icon('trash', 16), t('delete')),
            ),
          ),
        ),
        state.qa.length < 30 ? h('button', { type: 'button', class: 'btn-small btn-neutral', onClick: () => (state.qa.push({ q: '', a: '' }), draw()) }, icon('plus', 16), t('qaAdd')) : null,
      );
    draw();
    return box;
  }

  // Formulaire de création ou de modification.
  function editor() {
    const state = editing;
    const err = errorBox();
    const title = h('input', { name: 'title', value: state.title, required: true, maxlength: 60 });
    const text = h('textarea', { name: 'text', rows: 4, maxlength: 1000, placeholder: state.hint || '' });
    text.value = state.text;
    const save = h('button', { class: 'btn-big btn-primary', type: 'submit' }, icon('check'), t('save'));
    const picker = h(
      'div',
      { class: 'icon-picker', role: 'radiogroup', 'aria-label': t('infoIcon') },
      INFO_ICONS.map((ic) =>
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
    const form = h(
      'form',
      {
        class: 'card stack info-editor',
        onSubmit: async (e) => {
          e.preventDefault();
          showError(err, '');
          save.disabled = true;
          save.lastChild.textContent = t('infoSaving');
          const body = { icon: state.icon, title: title.value, text: text.value };
          if (state.qa) body.qa = state.qa.filter((x) => x.q.trim() && x.a.trim());
          if (state.places) body.places = state.places.filter((p) => p.name.trim()).map((p) => ({ ...p, minutes: p.minutes === '' ? null : Number(p.minutes) }));
          try {
            if (state.id) {
              const { item } = await api(`hotels/${hotelId}/info/${state.id}`, { method: 'PATCH', body });
              items = items.map((x) => (x.id === item.id ? item : x));
            } else {
              const { item } = await api(`hotels/${hotelId}/info`, { method: 'POST', body });
              items = [...items, item];
            }
            editing = null;
            // Un code PIN donné crée la page du commerçant : on relit les codes et les liens.
            if (body.places?.some((p) => p.coupon)) couponStats = await api(`hotels/${hotelId}/coupon-stats`).catch(() => couponStats);
            render();
          } catch (ex) {
            showError(err, errText(ex));
            save.disabled = false;
            save.lastChild.textContent = t('save');
          }
        },
      },
      h('h2', null, state.id ? t('infoEditTitle') : t('infoNew')),
      h('div', { class: 'stack-tight' }, h('span', { class: 'field-label' }, t('infoIcon')), picker),
      h('label', null, t('infoTitle'), title),
      h('label', null, t('infoText'), text),
      state.places ? placesEditor(state) : null,
      state.qa ? qaEditor(state) : null,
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
    // Le curseur va directement là où il reste à écrire.
    requestAnimationFrame(() => (state.title ? text : title).focus());
    return form;
  }

  async function move(index, delta) {
    const j = index + delta;
    if (j < 0 || j >= items.length) return;
    const next = items.slice();
    [next[index], next[j]] = [next[j], next[index]];
    items = next;
    render();
    try {
      await api(`hotels/${hotelId}/info-order`, { method: 'POST', body: { ids: items.map((x) => x.id) } });
    } catch {
      /* l'ordre affiché reste ; il sera relu au prochain chargement */
    }
  }

  // Coupon d'un lieu dans la liste : texte, date de fin (« 期限切れ » si passée) et nombre de clients
  // qui l'ont ouvert sur 30 jours (à montrer au commerçant).
  function couponLine(it, p) {
    const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
    const expired = p.couponUntil && p.couponUntil < today;
    const views = couponStats.counts[`${it.id}|${p.name}`] || 0;
    const shop = p.shopId ? couponStats.shops[p.shopId] : null;
    const link = shop ? `${location.origin}/m/${shop.key}` : '';
    const copied = h('small', { class: 'info-coupon-copied', role: 'status' });
    return h(
      'div',
      { class: 'info-coupon' + (expired ? ' expired' : '') },
      icon('ticket', 14),
      h('span', null, p.coupon),
      p.couponUntil ? h('small', null, expired ? t('couponExpired') : t('couponUntil').replace('{d}', p.couponUntil)) : null,
      h('small', { class: 'info-coupon-views' }, t('couponViews').replace('{n}', views)),
      p.shopId ? h('small', { class: 'info-coupon-views' }, t('couponUses').replace('{n}', couponStats.uses[p.shopId] || 0)) : null,
      shop?.pin ? h('small', null, t('shopPinShown').replace('{pin}', shop.pin)) : null,
      shop
        ? h(
            'span',
            { class: 'info-coupon-shop' },
            h('a', { class: 'btn-small btn-neutral', href: link, target: '_blank', rel: 'noopener' }, icon('shop', 14), t('shopPage')),
            h(
              'button',
              {
                type: 'button',
                class: 'btn-small btn-neutral',
                onClick: async () => {
                  await navigator.clipboard?.writeText(link).catch(() => {});
                  copied.textContent = t('shopLinkCopied');
                },
              },
              t('shopLinkCopy'),
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'btn-small btn-neutral',
                onClick: async () => {
                  if (!confirm(t('shopRotateConfirm'))) return;
                  const r = await api(`hotels/${hotelId}/shops/${p.shopId}/rotate`, { method: 'POST' });
                  couponStats.shops[p.shopId] = { ...shop, key: r.key };
                  render();
                },
              },
              t('shopRotate'),
            ),
            copied,
          )
        : null,
    );
  }

  function itemCard(it, i) {
    if (editing && editing.id === it.id) return h('li', null, editor());
    const s = shown(it);
    return h(
      'li',
      { class: 'card info-item' },
      h('span', { class: 'info-icon' }, icon(it.icon, 24)),
      h(
        'div',
        { class: 'info-main' },
        h('strong', null, s.title),
        s.text ? h('p', { class: 'info-text' }, s.text) : null,
        it.places?.length
          ? h(
              'ul',
              { class: 'info-places' },
              it.places.map((p) =>
                h(
                  'li',
                  null,
                  h('a', { href: p.url || mapSearch(p.name), target: '_blank', rel: 'noopener' }, icon('map', 14), p.nameEn ? `${p.name} (${p.nameEn})` : p.name),
                  p.minutes != null ? h('small', null, ` · ${t('placeWalk').replace('{n}', p.minutes)}`) : null,
                  p.coupon ? couponLine(it, p) : null,
                ),
              ),
            )
          : null,
        it.qa?.length
          ? h('details', { class: 'info-qa' }, h('summary', null, t('faqCount').replace('{n}', it.qa.length)), h('dl', null, it.qa.map((x) => { const v = faqIn(x, lang); return [h('dt', { lang: v.lang }, v.q), h('dd', { lang: v.lang }, v.a)]; })))
          : null,
        s.translated ? h('small', { lang: it.lang }, `${t('showOriginal')} (${it.lang}) : ${it.title}`) : null,
      ),
      canEdit
        ? h(
            'div',
            { class: 'row-actions info-actions' },
            h('button', { class: 'btn-small btn-icon', 'aria-label': t('moveUp'), title: t('moveUp'), disabled: i === 0, onClick: () => move(i, -1) }, icon('up', 18)),
            h('button', { class: 'btn-small btn-icon', 'aria-label': t('moveDown'), title: t('moveDown'), disabled: i === items.length - 1, onClick: () => move(i, 1) }, icon('down', 18)),
            h(
              'button',
              {
                class: 'btn-small btn-icon',
                'aria-label': `${t('edit')} ${it.title}`,
                title: t('edit'),
                onClick: () => {
                  editing = {
                    id: it.id,
                    icon: it.icon,
                    title: it.title,
                    text: it.text,
                    hint: '',
                    places: it.places?.length || it.icon === 'pin' ? it.places.map(({ name, nameEn, minutes, url, text, coupon, couponUntil, shopId }) => ({ name, nameEn: nameEn || '', minutes: minutes ?? '', url, text, coupon: coupon || '', couponUntil: couponUntil || '', shopId, shopPin: (shopId && couponStats.shops[shopId]?.pin) || '' })) : null,
                    qa: it.qa?.length || it.icon === 'chat' ? (it.qa || []).map(({ q, a }) => ({ q, a })) : null,
                  };
                  render();
                },
              },
              icon('pencil', 18),
            ),
            h(
              'button',
              {
                class: 'btn-small btn-icon',
                'aria-label': `${t('delete')} ${it.title}`,
                title: t('delete'),
                onClick: async () => {
                  if (!confirm(`${t('confirmDelete')} ${it.title}`)) return;
                  await api(`hotels/${hotelId}/info/${it.id}`, { method: 'DELETE' });
                  items = items.filter((x) => x.id !== it.id);
                  render();
                },
              },
              icon('trash', 18),
            ),
          )
        : null,
    );
  }

  function render() {
    if (!isCurrent()) return;
    fill(
      body,
      h('p', { class: 'hint with-icon' }, icon('globe', 18), canEdit ? t('infoLead') : t('infoStaffLead')),
      canEdit && !editing
        ? h(
            'section',
            { class: 'stack-tight' },
            h('h2', null, t('infoQuick')),
            h(
              'div',
              { class: 'preset-grid' },
              PRESETS.map(([name, ic]) =>
                h('button', { class: 'preset', onClick: () => startNew(name, ic) }, icon(ic, 24), h('span', null, t('p_' + name))),
              ),
            ),
          )
        : null,
      editing && !editing.id ? editor() : null,
      items.length
        ? h('ul', { class: 'info-list' }, items.map(itemCard))
        : h('p', { class: 'empty' }, canEdit ? t('infoEmpty') : t('infoEmptyStaff')),
    );
  }
}
