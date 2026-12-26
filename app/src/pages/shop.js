// Catalogue côté client : « commander en chambre », ajouté à la note (pas de paiement en ligne).
// Voir api/src/functions/catalog.js. Le panier vit le temps de l'écran ; la commande devient une demande
// « order » que la réception suit comme les autres, et la note du séjour s'affiche en bas.
import { h, fill } from '../dom.js';
import { icon } from '../icons.js';
import { gt, guestLang, trIn } from '../i18n/guest.js';
import { api } from '../api.js';

export const yen = (n) => `¥${Number(n || 0).toLocaleString('ja-JP')}`;

// Nom et description d'un produit dans la langue du client (traduits à l'enregistrement).
export function productText(p, gl) {
  const tr = p.lang && p.lang !== gl ? trIn(p.tr, gl) : null;
  return { name: tr?.title || p.name, text: tr ? tr.text || '' : p.text, lang: tr ? gl : p.lang || null };
}

/**
 * Lignes d'une commande : « 2 × ビール  ¥1,200 ». Le nom est figé à la commande (en japonais) ;
 * `products` (facultatif) permet d'afficher au client le nom traduit si le produit existe encore.
 */
export function orderLines(items, cls = 'g-order-lines', products = null) {
  const gl = guestLang() || 'en';
  return h(
    'ul',
    { class: cls },
    (items || []).map((i) => {
      const p = products?.find((x) => x.id === i.id);
      const tx = p ? productText(p, gl) : { name: i.name, lang: 'ja' };
      return h('li', null, h('span', { lang: tx.lang }, `${i.qty} × ${tx.name}`), h('span', null, yen(i.price * i.qty)));
    }),
  );
}

/**
 * Dessine l'écran dans `container`. `hero(title, lead)` et `back()` viennent de la page de la chambre.
 * `onOrdered(message)` : retour à l'accueil avec un message. `onStayEnded()` : séjour terminé.
 */
export async function shopView(container, { code, token, products, hero, back, onOrdered, onStayEnded }) {
  const gl = guestLang() || 'en';
  const cart = new Map(); // id → quantité
  let bill = { orders: [], total: 0 };
  try {
    bill = await api(`r/${code}/bill`, { guest: token });
  } catch (e) {
    if (e.code === 'stay_expired') return onStayEnded();
  }
  const totalEl = h('strong', { class: 'g-shop-total-n' }, yen(0));
  const err = h('p', { class: 'g-error', role: 'alert', hidden: true });
  const note = h('textarea', { rows: 2, maxlength: 300, placeholder: gt('shopNotePh'), 'aria-label': gt('shopNotePh') });
  const submit = h('button', { class: 'g-primary', type: 'submit', disabled: true }, icon('send', 18), gt('shopDo'));

  const update = () => {
    const total = products.reduce((s, p) => s + (cart.get(p.id) || 0) * p.price, 0);
    totalEl.textContent = yen(total);
    submit.disabled = total === 0 && ![...cart.values()].some(Boolean);
  };

  const rows = products.map((p) => {
    const tx = productText(p, gl);
    const qty = h('span', { class: 'g-qty-n', 'aria-live': 'polite' }, '0');
    const set = (n) => {
      const v = Math.max(0, Math.min(10, n));
      v ? cart.set(p.id, v) : cart.delete(p.id);
      qty.textContent = String(v);
      li.classList.toggle('picked', v > 0);
      update();
    };
    const li = h(
      'li',
      { class: 'g-card g-product' },
      h('span', { class: 'g-kind-icon small' }, icon(p.icon || 'shop', 20)),
      h(
        'div',
        { class: 'g-product-main' },
        h('strong', { lang: tx.lang }, tx.name),
        tx.text ? h('small', { lang: tx.lang }, tx.text) : null,
        h('span', { class: 'g-product-price' }, yen(p.price)),
      ),
      h(
        'div',
        { class: 'g-qty' },
        h('button', { type: 'button', class: 'g-qty-btn', 'aria-label': `${gt('less')} · ${tx.name}`, onClick: () => set((cart.get(p.id) || 0) - 1) }, '−'),
        qty,
        h('button', { type: 'button', class: 'g-qty-btn', 'aria-label': `${gt('more')} · ${tx.name}`, onClick: () => set((cart.get(p.id) || 0) + 1) }, '+'),
      ),
    );
    return li;
  });

  fill(
    container,
    h('button', { class: 'g-back', onClick: back }, icon('back', 18), gt('back')),
    hero(gt('shop'), gt('shopLead')),
    h(
      'form',
      {
        class: 'g-stack',
        onSubmit: async (e) => {
          e.preventDefault();
          const items = [...cart].map(([id, qty]) => ({ id, qty }));
          if (!items.length) return;
          submit.disabled = true;
          err.hidden = true;
          try {
            await api(`r/${code}/orders`, { method: 'POST', guest: token, body: { items, text: note.value, lang: gl } });
            onOrdered(gt('shopOrdered'));
          } catch (ex) {
            if (ex.code === 'stay_expired') return onStayEnded();
            err.textContent = ex.code === 'product_unavailable' ? gt('shopUnavailable') : gt('error');
            err.hidden = false;
            submit.disabled = false;
          }
        },
      },
      h('ul', { class: 'g-products' }, rows),
      h(
        'div',
        { class: 'g-card g-stack g-shop-checkout' },
        h('div', { class: 'g-shop-total' }, h('span', null, gt('shopTotal')), totalEl),
        note,
        h('p', { class: 'g-shop-pay' }, icon('info', 16), gt('shopPayLater')),
        err,
        h('div', { class: 'g-actions' }, submit),
      ),
    ),
    bill.orders.length
      ? h(
          'section',
          { class: 'g-card g-stack g-bill' },
          h('h2', { class: 'g-with-icon' }, icon('inbox', 20), gt('myBill')),
          bill.orders.map((o) => orderLines(o.items, 'g-order-lines', products)),
          h('div', { class: 'g-shop-total' }, h('span', null, gt('billTotal')), h('strong', null, yen(bill.total))),
        )
      : null,
  );
}
