// Réglage du catalogue (設定) : produits vendus « sur la note » (boissons, snacks, souvenirs, services).
// Nom et description traduits automatiquement à l'enregistrement, prix en yens, masquable sans être supprimé.
import { h, fill } from '../dom.js';
import { icon } from '../icons.js';
import { t, errText } from '../i18n/staff.js';
import { api } from '../api.js';
import { errorBox, showError, loading } from './common.js';
import { yen } from './shop.js';

const ICONS = ['cup', 'utensils', 'bottle', 'shop', 'sparkle', 'bath', 'star'];

export function catalogSettings(hotelId) {
  const card = h('div', { class: 'card stack' }, h('h2', null, t('catalog')), loading());
  let products = [];
  let max = 40;
  let editing = null; // id du produit en cours de modification, ou 'new'

  async function load() {
    try {
      ({ products, max } = await api(`hotels/${hotelId}/products`));
    } catch (e) {
      fill(card, h('h2', null, t('catalog')), h('p', { class: 'error' }, errText(e)));
      return;
    }
    draw();
  }

  function form(p) {
    const msg = errorBox();
    let iconPick = p?.icon || 'shop';
    const icons = h(
      'div',
      { class: 'product-icons', role: 'radiogroup', 'aria-label': t('productIcon') },
      ICONS.map((ic) =>
        h(
          'button',
          {
            type: 'button',
            class: 'btn-icon product-icon' + (ic === iconPick ? ' current' : ''),
            role: 'radio',
            'aria-checked': String(ic === iconPick),
            'aria-label': ic,
            onClick: (e) => {
              iconPick = ic;
              icons.querySelectorAll('button').forEach((b) => {
                b.classList.toggle('current', b === e.currentTarget);
                b.setAttribute('aria-checked', String(b === e.currentTarget));
              });
            },
          },
          icon(ic, 20),
        ),
      ),
    );
    const f = h(
      'form',
      {
        class: 'product-form stack',
        onSubmit: async (e) => {
          e.preventDefault();
          msg.hidden = true;
          const body = {
            name: f.elements.name.value,
            text: f.elements.text.value,
            price: Number(f.elements.price.value),
            icon: iconPick,
          };
          try {
            if (p) await api(`hotels/${hotelId}/products/${p.id}`, { method: 'PATCH', body });
            else await api(`hotels/${hotelId}/products`, { method: 'POST', body });
            editing = null;
            await load();
          } catch (ex) {
            showError(msg, errText(ex));
          }
        },
      },
      h('label', null, t('productName'), h('input', { name: 'name', required: true, maxlength: 60, value: p?.name || '', placeholder: t('productNamePlaceholder') })),
      h('label', null, t('productText'), h('input', { name: 'text', maxlength: 200, value: p?.text || '', placeholder: t('productTextPlaceholder') })),
      h('label', null, t('productPrice'), h('input', { name: 'price', type: 'number', inputmode: 'numeric', min: 0, max: 1000000, step: 1, required: true, value: p ? String(p.price) : '' })),
      h('div', { class: 'stack-tight' }, h('span', { class: 'label' }, t('productIcon')), icons),
      msg,
      h(
        'div',
        { class: 'row-actions' },
        h('button', { type: 'button', class: 'btn-small btn-neutral', onClick: () => ((editing = null), draw()) }, t('cancel')),
        h('button', { type: 'submit', class: 'btn-small btn-primary' }, icon('check', 16), t('save')),
      ),
    );
    return f;
  }

  function draw() {
    fill(
      card,
      h('h2', null, t('catalog')),
      h('p', null, t('catalogHelp')),
      products.length
        ? h(
            'ul',
            { class: 'product-list' },
            products.map((p) =>
              editing === p.id
                ? h('li', { class: 'product-row editing' }, form(p))
                : h(
                    'li',
                    { class: 'product-row' + (p.active ? '' : ' hidden-product') },
                    h('span', { class: 'product-row-icon' }, icon(p.icon, 20)),
                    h('div', { class: 'product-row-main' }, h('strong', null, p.name), p.text ? h('small', null, p.text) : null, p.active ? null : h('small', { class: 'badge-muted' }, t('productHidden'))),
                    h('strong', { class: 'product-row-price' }, yen(p.price)),
                    h(
                      'div',
                      { class: 'product-row-actions' },
                      h(
                        'button',
                        {
                          class: 'btn-small btn-neutral product-toggle',
                          onClick: async () => {
                            await api(`hotels/${hotelId}/products/${p.id}`, { method: 'PATCH', body: { active: !p.active } });
                            load();
                          },
                        },
                        p.active ? t('productHide') : t('productShow'),
                      ),
                      h('button', { class: 'btn-icon', 'aria-label': t('edit'), title: t('edit'), onClick: () => ((editing = p.id), draw()) }, icon('pencil', 18)),
                      h(
                        'button',
                        {
                          class: 'btn-icon',
                          'aria-label': t('delete'),
                          title: t('delete'),
                          onClick: async () => {
                            if (!confirm(t('productDeleteConfirm').replace('{name}', p.name))) return;
                            await api(`hotels/${hotelId}/products/${p.id}`, { method: 'DELETE' });
                            load();
                          },
                        },
                        icon('trash', 18),
                      ),
                    ),
                  ),
            ),
          )
        : h('p', { class: 'empty' }, t('catalogEmpty')),
      editing === 'new'
        ? form(null)
        : products.length < max
          ? h('button', { class: 'btn-big btn-neutral', onClick: () => ((editing = 'new'), draw()) }, icon('plus'), t('productAdd'))
          : null,
    );
  }

  load();
  return card;
}
