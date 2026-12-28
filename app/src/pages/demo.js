// Démo en ligne (/demo/{clé}) : l'écran de la réception et le téléphone du client, côte à côte.
// L'API crée un hôtel jetable pour cette visite (api/src/functions/demo.js). La session de démo reste dans
// cet onglet (sessionStorage) : elle ne déconnecte pas quelqu'un qui utilise déjà l'app dans ce navigateur.
import QRCode from 'qrcode';
import { h, mount, fill } from '../dom.js';
import { icon } from '../icons.js';
import { api, session } from '../api.js';
import { lang, setLang, STAFF_LANGS } from '../i18n/staff.js';
import { render } from '../main.js';
import { enter } from '../motion.js';

const KEEP = 'hotelops.demo';
const TEXT = {
  ja: {
    title: 'お客様とフロント、両方の画面を体験', lead: 'お客様はQRコードを読み取るだけ。アプリもアカウントも不要です。母国語で送ったメッセージが、フロントには日本語で届きます。',
    start: '体験をはじめる', wait: '準備中…', note: '登録は不要です。体験用の架空のホテルで、{h}時間後に使えなくなり、データは後日削除されます。本物のお名前や電話番号は入力しないでください。',
    steps: ['お客様の画面で言語を選び、コードを入力', 'タオルを頼む、またはチャットを送る', 'フロントの画面に日本語で届きます'],
    guest: 'お客様の画面', front: 'フロントの画面', room: '{n}号室', pin: '滞在コード', phone: 'ご自分のスマートフォンでも試せます', again: '新しい体験をはじめる',
    demo_full: '本日の体験は上限に達しました。明日もう一度お試しください。', not_found: 'このリンクは使えません。最新のリンクをご確認ください。', other: '接続できませんでした。もう一度お試しください。',
  },
  en: {
    title: 'Try both sides: the guest and the front desk', lead: 'Guests just scan a QR code: no app, no account. They write in their own language and the front desk reads it in Japanese.',
    start: 'Start the demo', wait: 'Preparing…', note: 'No sign-up. This is a made-up hotel that stops working after {h} hours; its data is deleted later. Please do not enter real names or phone numbers.',
    steps: ['On the guest screen, choose a language and enter the code', 'Ask for towels or send a chat message', 'It arrives at the front desk, translated'],
    guest: 'Guest screen', front: 'Front desk screen', room: 'Room {n}', pin: 'Stay code', phone: 'You can also use your own phone', again: 'Start a new demo',
    demo_full: "Today's demos are used up. Please try again tomorrow.", not_found: 'This link does not work. Please check that you have the latest one.', other: 'Could not connect. Please try again.',
  },
  fr: {
    title: 'Essayez les deux côtés : le client et la réception', lead: 'Le client scanne un QR code, sans application ni compte. Il écrit dans sa langue et la réception le lit en japonais.',
    start: 'Commencer la démo', wait: 'Préparation…', note: 'Aucune inscription. C’est un hôtel fictif, inutilisable après {h} heures ; ses données sont effacées plus tard. N’entrez pas de vrais noms ni numéros de téléphone.',
    steps: ['Sur l’écran du client, choisissez une langue et entrez le code', 'Demandez des serviettes ou envoyez un message', 'La réception le reçoit, traduit'],
    guest: 'Écran du client', front: 'Écran de la réception', room: 'Chambre {n}', pin: 'Code séjour', phone: 'Essayez aussi avec votre téléphone', again: 'Commencer une nouvelle démo',
    demo_full: 'Les démos du jour sont épuisées. Réessayez demain.', not_found: 'Ce lien ne marche pas. Vérifiez que vous avez le plus récent.', other: 'Connexion impossible. Réessayez.',
  },
};

export async function demoPage(key) {
  const x = TEXT[lang] || TEXT.en;
  const languages = h(
    'select',
    { class: 'lang-select', 'aria-label': 'Language', onChange: (e) => (setLang(e.target.value), render()) },
    Object.keys(TEXT).map((k) => h('option', { value: k, selected: k === lang }, STAFF_LANGS[k])),
  );
  const top = h('header', { class: 'topbar' }, h('h1', null, 'Hotel Ops'), h('div', { class: 'topbar-right' }, languages));
  let demo = null;
  try {
    demo = JSON.parse(sessionStorage.getItem(KEEP));
  } catch {
    /* pas de démo en cours */
  }
  if (demo && demo.until > Date.now() && session.token) return play();

  const msg = h('p', { class: 'error', role: 'alert', hidden: true });
  const start = h('button', { class: 'btn-big btn-primary', type: 'button', onClick: begin }, icon('play', 22), h('span', null, x.start));
  const page = h(
    'section',
    { class: 'page narrow stack demo-intro' },
    h('h2', null, x.title),
    h('p', null, x.lead),
    steps(),
    start,
    msg,
    h('p', { class: 'hint' }, x.note.replace('{h}', 24)),
  );
  mount(top, page);
  enter(page);

  function steps() {
    return h('ol', { class: 'demo-steps' }, x.steps.map((s) => h('li', null, s)));
  }

  async function begin() {
    start.disabled = true;
    start.lastChild.textContent = x.wait;
    msg.hidden = true;
    try {
      const r = await api(`demo/${encodeURIComponent(key)}`, { method: 'POST' });
      session.saveTab(r);
      demo = { hotelId: r.hotelId, guest: r.guest, until: Date.now() + r.hours * 3600e3 };
      sessionStorage.setItem(KEEP, JSON.stringify(demo));
      play();
    } catch (e) {
      msg.textContent = x[e.code] || x.other;
      msg.hidden = false;
      start.disabled = false;
      start.lastChild.textContent = x.start;
    }
  }

  async function play() {
    const { code, pin, number } = demo.guest;
    const url = `${location.origin}/r/${code}`;
    const qr = h('img', { alt: 'QR', width: 132, height: 132 });
    QRCode.toDataURL(url, { width: 264, margin: 1 }).then((src) => (qr.src = src));
    const front = h('section', { class: 'demo-front' }, h('h2', null, x.front), h('iframe', { title: x.front, src: `/h/${demo.hotelId}?tab=requests` }));
    const guest = h(
      'section',
      { class: 'demo-guest' },
      h('h2', null, `${x.guest} · ${x.room.replace('{n}', number)}`),
      h('p', { class: 'demo-pin' }, x.pin, h('strong', null, pin)),
      h('iframe', { title: x.guest, src: `/r/${code}?guest` }),
    );
    // Sur téléphone : un écran à la fois, avec un bouton pour passer de l'un à l'autre.
    const view = h('div', { class: 'demo-view', 'data-show': 'guest' }, front, guest);
    const tabs = h('div', { class: 'demo-tabs segmented' });
    const show = (which) => {
      view.dataset.show = which;
      fill(
        tabs,
        [['guest', x.guest, 'user'], ['front', x.front, 'bell']].map(([k, label, ic]) =>
          h('button', { type: 'button', class: which === k ? 'active' : '', 'aria-pressed': String(which === k), onClick: () => show(k) }, icon(ic, 20), label),
        ),
      );
    };
    show('guest');
    mount(
      top,
      h(
        'section',
        { class: 'demo' },
        steps(),
        tabs,
        view,
        h(
          'div',
          { class: 'demo-foot' },
          h('div', { class: 'demo-qr' }, qr, h('p', null, x.phone)),
          h(
            'button',
            {
              class: 'btn-small btn-neutral',
              type: 'button',
              onClick: () => {
                sessionStorage.removeItem(KEEP);
                session.clear();
                render();
              },
            },
            icon('undo', 18),
            x.again,
          ),
        ),
      ),
    );
  }
}
