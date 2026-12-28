// Page ouverte par le QR de la chambre : vue staff si connecté à cet hôtel, sinon vue client.
import { h, fill, mount } from '../dom.js';
import { t, errText, ago, dateTime, lang as staffLang } from '../i18n/staff.js';
import { gt, guestLang, setGuestLang, GUEST_LANGS, langShort, trIn, alertTexts } from '../i18n/guest.js';
import { api, guestToken, session } from '../api.js';
import { topBar, loading, formatDuration, errorBox, showError } from './common.js';
import { icon } from '../icons.js';
import { chatThread, scrollToEnd } from '../chat.js';
import { mapGrid, placeContent, placeName } from '../map.js';
import { can } from '../rights.js';
import { uses } from '../features.js';
import { enter, changes, once } from '../motion.js';
import { pairsGame } from '../game.js';
import { live } from '../live.js';
import { staffAlert, alertsEnabled } from '../alerts.js';
import { setPushHotel } from '../push.js';
import { store } from '../dom.js';
import { planCard } from './arrivals.js';
import { fillGuestCrowd } from './crowd.js';
import { photoPicker, loadPhoto, thumb } from '../photos.js';
import { shopView, orderLines, yen } from './shop.js';
import { faqEntries, matchFaq, faqIn } from '../faq.js';

export async function roomPage(code) {
  mount(loading());
  let data;
  try {
    data = await api(`r/${code}`);
  } catch (e) {
    return mount(h('section', { class: 'page narrow' }, h('p', { class: 'error' }, errText(e))));
  }
  return data.view === 'staff' ? staffRoom(code, data) : guestRoom(code, data);
}

/* ------------------------------------------------------------------ */
/* Vue staff / director                                                */
/* ------------------------------------------------------------------ */

function staffRoom(code, data) {
  let { room, hotel, events } = data;
  // Arrivée / départ, code séjour et chat : réservés au droit « front » (le ménage ne les voit pas).
  const front = can({ role: data.role, job: data.job }, 'front');
  let askDifficulty = false;
  let category = 'cleaning';
  let tick = null;
  let messages = null;
  let guestLangCode = room.guestLang;
  const threadBox = h('div', { class: 'chat-scroll' });
  const isNewMessage = changes();
  const statusChanged = changes();
  const langLabel = h('small', { class: 'with-icon' });
  // Réponse de la FAQ proposée quand le dernier message du client ressemble à une question fréquente.
  const faqBox = h('div', { class: 'faq-suggest', hidden: true });
  let faq = null; // questions fréquentes de l'hôtel, chargées avec le chat
  let replyBox = null; // zone de réponse du chat (pour y insérer une réponse de la FAQ)
  let aiInfo = null; // { mode, paused, handoff } : réponses de l'IA pour cette chambre
  const aiBar = h('div', { class: 'ai-bar', hidden: true });
  let draftBtn = null; // bouton « AIで下書き » du chat (visible si l'IA est activée)

  // Note du séjour (commandes du catalogue), à encaisser au départ.
  const billBox = h('div', { class: 'bill-box' });
  let bill = { orders: [], total: 0 };
  async function loadBill() {
    if (!room.occupied || !front) return fill(billBox, null);
    try {
      bill = await api(`r/${code}/bill`);
    } catch {
      return;
    }
    fill(
      billBox,
      bill.orders.length
        ? h(
            'div',
            { class: 'bill' },
            h('p', { class: 'with-icon' }, icon('shop', 20), h('strong', null, t('bill'))),
            bill.orders.map((o) => orderLines(o.items, 'order-lines')),
            h('p', { class: 'bill-total' }, h('span', null, t('billTotal')), h('strong', null, yen(bill.total))),
            h('small', { class: 'muted' }, t('billHelp')),
          )
        : null,
    );
  }

  async function loadChat() {
    if (!room.occupied || !front) return;
    try {
      ({ messages, guestLang: guestLangCode, ai: aiInfo } = await api(`r/${code}/messages`));
    } catch {
      return;
    }
    if (!faq) {
      try {
        faq = faqEntries((await api(`hotels/${hotel.id}/info`)).items);
      } catch {
        faq = [];
      }
    }
    renderThread();
  }

  // Barre de l'IA au-dessus du fil : état, demande de reprise par le staff, pause / reprise.
  function drawAiBar() {
    const on = aiInfo && aiInfo.mode !== 'off';
    aiBar.hidden = !on;
    if (draftBtn) draftBtn.hidden = !on;
    if (!on) return fill(aiBar, null);
    fill(
      aiBar,
      aiInfo.handoff ? h('p', { class: 'ai-handoff with-icon', role: 'status' }, icon('alert', 16), h('strong', null, t('aiHandoffBanner'))) : null,
      aiInfo.mode === 'auto'
        ? h(
            'div',
            { class: 'ai-state' },
            h('span', { class: 'with-icon' }, icon('sparkle', 16), aiInfo.paused ? t('aiStatePaused') : t('aiStateAuto')),
            h(
              'button',
              {
                type: 'button',
                class: 'btn-small btn-neutral',
                onClick: async () => {
                  ({ ai: aiInfo } = await api(`r/${code}/ai-pause`, { method: 'POST', body: { paused: !aiInfo.paused } }));
                  drawAiBar();
                },
              },
              aiInfo.paused ? t('aiResume') : t('aiPause'),
            ),
          )
        : null,
    );
  }

  function showFaqSuggestion() {
    const last = messages?.[messages.length - 1];
    const found = last && last.from === 'guest' && last.text && faq?.length ? matchFaq(faq, { text: last.text, lang: last.lang, tr: last.tr }, { max: 1 }) : [];
    faqBox.hidden = !found.length;
    if (!found.length) return fill(faqBox, null);
    const v = faqIn(found[0], staffLang);
    fill(
      faqBox,
      h('p', { class: 'with-icon faq-title' }, icon('info', 16), h('strong', null, t('faqSuggest'))),
      h('p', { class: 'faq-q', lang: v.lang }, v.q),
      h('p', { class: 'faq-answer', lang: v.lang }, v.a),
      h(
        'button',
        {
          type: 'button',
          class: 'btn-small btn-neutral',
          onClick: () => {
            if (!replyBox) return;
            replyBox.value = v.a;
            replyBox.focus();
          },
        },
        icon('pencil', 16),
        t('faqUse'),
      ),
    );
  }

  function renderThread() {
    if (messages) isNewMessage('');
    fill(
      threadBox,
      messages
        ? chatThread(messages, {
            me: 'staff',
            isNew: isNewMessage,
            viewLang: staffLang,
            labels: {
              original: t('showOriginal'),
              translation: t('showTranslation'),
              empty: t('chatEmpty'),
              staff: t('team'),
              guest: t('guestLabel'),
              ai: t('aiLabel'),
            },
            time: dateTime,
            photo: (m) => loadPhoto(`r/${code}/messages/${m.id}/photo`, { 'x-hotel-token': session.token || '' }),
          })
        : loading(),
    );
    fill(langLabel, guestLangCode ? [icon('globe', 14), `${t('guestSpeaks')} : ${GUEST_LANGS[guestLangCode] || guestLangCode}`] : null);
    showFaqSuggestion();
    drawAiBar();
    scrollToEnd(threadBox);
  }

  function chatBlock() {
    if (!room.occupied) return null;
    const text = h('textarea', { rows: 2, placeholder: t('chatPlaceholder'), maxlength: 1000 });
    const send = h('button', { class: 'btn-big btn-primary', type: 'submit' }, icon('send'), t('send'));
    const pick = photoPicker({ label: t('chatPhoto'), cls: 'btn-small btn-neutral photo-pick' });
    replyBox = text;
    const draftNote = h('p', { class: 'hint ai-draft-note', hidden: true });
    const draft = h(
      'button',
      {
        type: 'button',
        class: 'btn-small btn-neutral ai-draft',
        hidden: !aiInfo || aiInfo.mode === 'off',
        onClick: async () => {
          draft.disabled = true;
          const label = draft.lastChild.textContent;
          draft.lastChild.textContent = t('aiDrafting');
          draftNote.hidden = true;
          try {
            const r = await api(`r/${code}/ai-draft`, { method: 'POST', body: { lang: staffLang } });
            text.value = r.text;
            text.focus();
            if (r.handoff) {
              draftNote.textContent = `${t('aiDraftHandoff')}${r.reason ? ` (${r.reason})` : ''}`;
              draftNote.hidden = false;
            }
          } catch (ex) {
            draftNote.textContent = errText(ex);
            draftNote.hidden = false;
          } finally {
            draft.disabled = false;
            draft.lastChild.textContent = label;
          }
        },
      },
      icon('sparkle', 16),
      h('span', null, t('aiDraft')),
    );
    draftBtn = draft;
    return h(
      'form',
      {
        class: 'card stack chat-card',
        onSubmit: async (e) => {
          e.preventDefault();
          if (!text.value.trim() && !pick.get()) return;
          send.disabled = true;
          try {
            const { message } = await api(`r/${code}/messages`, { method: 'POST', body: { text: text.value, photo: pick.get() } });
            // Le temps réel a peut-être déjà rechargé le fil pendant l'envoi : pas de doublon.
            if (!(messages || []).some((m) => m.id === message.id)) messages = [...(messages || []), message];
            text.value = '';
            pick.clear();
            renderThread();
          } finally {
            send.disabled = false;
          }
        },
      },
      h(
        'div',
        { class: 'chat-head' },
        h('h2', { class: 'with-icon' }, icon('chat', 22), t('chat')),
        langLabel,
      ),
      aiBar,
      threadBox,
      faqBox,
      pick.preview,
      text,
      draftNote,
      h('div', { class: 'chat-send-row' }, pick.button, draft, send),
    );
  }

  async function reload() {
    const wasOccupied = room.occupied;
    ({ room, hotel, events } = await api(`r/${code}`));
    if (!room.occupied) messages = null;
    draw();
    if (room.occupied && !wasOccupied) loadChat();
    loadBill();
  }

  async function setStatus(status, difficulty) {
    await api(`r/${code}/status`, { method: 'POST', body: { status, difficulty } });
    askDifficulty = false;
    await reload();
  }

  function statusActions() {
    if (askDifficulty) {
      return h(
        'div',
        { class: 'stack' },
        h('h2', { class: 'center' }, t('howHard')),
        h(
          'div',
          { class: 'difficulty' },
          ['easy', 'normal', 'hard'].map((d) =>
            h('button', { class: `btn-big diff-${d}`, onClick: () => setStatus('done', d) }, icon(d, 28), t(d)),
          ),
        ),
      );
    }
    if (hotel.timingMode) {
      if (room.status === 'cleaning') {
        const clock = h('p', { class: 'clock' }, '0:00');
        const update = () => {
          const sec = Math.max(0, Math.round((Date.now() - new Date(room.cleaningStartedAt)) / 1000));
          clock.textContent = formatDuration(sec);
        };
        update();
        tick = setInterval(update, 1000);
        return h(
          'div',
          { class: 'stack' },
          h('p', { class: 'center with-icon' }, icon('clock', 20), t('elapsed')),
          clock,
          h(
            'button',
            {
              class: 'btn-huge btn-success',
              onClick: () => {
                askDifficulty = true;
                draw();
              },
            },
            icon('stop', 30),
            t('finishCleaning'),
          ),
        );
      }
      return h(
        'div',
        { class: 'stack' },
        h('button', { class: 'btn-huge btn-primary', onClick: () => setStatus('cleaning') }, icon('play', 30), t('startCleaning')),
        room.status === 'done'
          ? h('button', { class: 'btn-big btn-neutral', onClick: () => setStatus('todo') }, icon('undo'), t('markTodo'))
          : null,
      );
    }
    return room.status === 'done'
      ? h('button', { class: 'btn-huge btn-neutral', onClick: () => setStatus('todo') }, icon('undo', 30), t('markTodo'))
      : h('button', { class: 'btn-huge btn-success', onClick: () => setStatus('done') }, icon('check', 30), t('markDone'));
  }

  // Point de contrôle après le ménage (si l'hôtel l'a activé). La réception / le responsable
  // valide la chambre, ou la renvoie au ménage avec la raison.
  function inspectBlock() {
    if (room.status !== 'done' || room.inspection !== 'pending') return null;
    if (!front) return h('p', { class: 'card inspect-wait with-icon' }, icon('clock', 20), t('inspectWaiting'));
    const text = h('textarea', { rows: 2, maxlength: 500, placeholder: t('inspectRedoPlaceholder') });
    const msg = errorBox();
    const send = async (result) => {
      msg.hidden = true;
      try {
        await api(`r/${code}/inspect`, { method: 'POST', body: { result, text: text.value } });
        await reload();
      } catch (e) {
        showError(msg, errText(e));
      }
    };
    return h(
      'div',
      { class: 'card stack inspect-card' },
      h('h2', { class: 'with-icon' }, icon('check', 22), t('inspectTitle')),
      h(
        'div',
        { class: 'inspect-actions' },
        h('button', { class: 'btn-big btn-success', onClick: () => send('ok') }, icon('check'), t('inspectOk')),
        h('button', { class: 'btn-big btn-neutral', onClick: () => send('redo') }, icon('undo'), t('inspectRedo')),
      ),
      text,
      msg,
    );
  }

  // Raison du dernier contrôle « à refaire », visible jusqu'au ménage suivant.
  function redoBlock() {
    if (!room.redoNote) return null;
    return h('div', { class: 'card redo-card' }, h('strong', { class: 'with-icon' }, icon('undo', 20), t('inspectRedo')), h('p', null, room.redoNote));
  }

  // Pannes : chambre hors service (使用不可), et un bouton pour signaler une panne de cette chambre.
  function repairBlock() {
    return h(
      'div',
      { class: 'card repair-card' + (room.outOfService ? ' oos' : '') },
      room.outOfService ? h('strong', { class: 'with-icon' }, icon('wrench', 20), t('outOfServiceLong')) : null,
      h(
        'a',
        { href: `/h/${hotel.id}?tab=repairs${room.outOfService ? '' : `&room=${room.id}`}`, 'data-link': true, class: 'btn-small btn-neutral with-icon' },
        icon('wrench', 16),
        room.outOfService ? t('repairSee') : t('repairReport'),
      ),
    );
  }

  function stayBlock() {
    if (!front) {
      return room.occupied ? h('p', { class: 'card with-icon' }, icon('user', 20), t('roomOccupied')) : null;
    }
    if (room.occupied) {
      return h(
        'div',
        { class: 'card stack' },
        h('p', { class: 'with-icon' }, icon('key', 20), t('stayPin')),
        h('p', { class: 'pin' }, room.stayPin),
        billBox,
        h(
          'button',
          {
            class: 'btn-big btn-neutral',
            onClick: async () => {
              // Une note non vide est rappelée avant le départ : c'est le moment de l'encaisser.
              const msg = bill.total ? `${t('billBeforeCheckout').replace('{n}', yen(bill.total))}\n\n${t('confirmCheckout')}` : t('confirmCheckout');
              if (!confirm(msg)) return;
              await api(`r/${code}/checkout`, { method: 'POST' });
              reload();
            },
          },
          icon('door'),
          t('checkout'),
        ),
      );
    }
    return h(
      'div',
      { class: 'card stack' },
      h('p', null, t('noStay')),
      h(
        'button',
        {
          class: 'btn-big btn-primary',
          onClick: async () => {
            await api(`r/${code}/checkin`, { method: 'POST' });
            reload();
          },
        },
        icon('bell'),
        t('checkin'),
      ),
    );
  }

  function commentBlock() {
    const text = h('textarea', { rows: 3, placeholder: t('commentPlaceholder'), maxlength: 1000 });
    const cats = [
      ['cleaning', t('catCleaning'), 'broom'],
      ['consumption', t('catConsumption'), 'cup'],
      ['room', t('catRoom'), 'bed'],
    ];
    return h(
      'form',
      {
        class: 'card stack',
        onSubmit: async (e) => {
          e.preventDefault();
          if (!text.value.trim()) return;
          await api(`r/${code}/comments`, { method: 'POST', body: { category, text: text.value } });
          reload();
        },
      },
      h('h2', null, t('addComment')),
      h(
        'div',
        { class: 'segmented' },
        cats.map(([k, label, ic]) =>
          h(
            'button',
            {
              type: 'button',
              class: category === k ? 'active' : '',
              onClick: (e) => {
                category = k;
                e.currentTarget.parentNode.querySelectorAll('button').forEach((b) => b.classList.remove('active'));
                e.currentTarget.classList.add('active');
              },
            },
            icon(ic),
            label,
          ),
        ),
      ),
      text,
      h('button', { class: 'btn-big btn-primary', type: 'submit' }, icon('send'), t('send')),
    );
  }

  function historyBlock() {
    const durations = events.filter((e) => e.kind === 'cleaning_done' && e.durationSec).map((e) => e.durationSec);
    const avg = durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : null;
    const catLabel = { cleaning: t('catCleaning'), consumption: t('catConsumption'), room: t('catRoom') };
    const catIcon = { cleaning: 'broom', consumption: 'cup', room: 'bed' };
    const evIcon = { cleaning_start: 'play', cleaning_done: 'done', status_todo: 'undo', checkin: 'bell', checkout: 'door', inspect_ok: 'check', inspect_redo: 'undo' };
    return h(
      'div',
      { class: 'stack' },
      h('h2', null, t('history')),
      avg !== null ? h('p', { class: 'with-icon' }, icon('clock', 20), `${t('avgTime')} : ${formatDuration(avg)} (${durations.length})`) : null,
      events.length
        ? h(
            'ul',
            { class: 'history' },
            events.map((e) =>
              h(
                'li',
                { class: 'ev-' + e.kind },
                h(
                  'div',
                  { class: 'ev-head' },
                  h('strong', { class: 'with-icon' }, icon(e.kind === 'comment' ? catIcon[e.category] || 'chat' : evIcon[e.kind] || 'clock', 18), e.kind === 'comment' ? catLabel[e.category] : t('ev_' + e.kind)),
                  h('small', null, `${dateTime(e.at)}${e.byName ? ' · ' + e.byName : ''}`),
                ),
                e.text ? h('p', null, e.text) : null,
                e.durationSec ? h('small', { class: 'with-icon' }, icon('clock', 14), formatDuration(e.durationSec)) : null,
                e.difficulty ? h('small', { class: 'with-icon' }, ' · ', icon(e.difficulty, 14), t(e.difficulty)) : null,
              ),
            ),
          )
        : h('p', { class: 'empty' }, t('noHistory')),
    );
  }

  function draw() {
    clearInterval(tick);
    mount(
      topBar(hotel.name, { back: `/h/${hotel.id}` }),
      h(
        'section',
        { class: 'page narrow stack' },
        h(
          'div',
          { class: `status-banner status-${room.status}` + (statusChanged('room', room.status + room.inspection) ? ' changed' : '') },
          h('span', { class: 'status-room' }, room.number),
          h('span', { class: 'status-label' }, t(room.status)),
          room.inspection ? h('span', { class: 'status-inspect-badge' }, room.inspection === 'ok' ? t('inspected') : t('inspectPending')) : null,
          h('small', null, `${t('lastCleaned')} : ${ago(room.lastCleanedAt)}${room.lastCleanedBy ? ` ${t('by')} ${room.lastCleanedBy}` : ''}`),
        ),
        redoBlock(),
        room.outOfService ? repairBlock() : null, // hors service : tout en haut
        inspectBlock(),
        planCard(room.plan),
        statusActions(),
        stayBlock(),
        front ? chatBlock() : null,
        room.outOfService || !uses(hotel, 'repairs') ? null : repairBlock(),
        commentBlock(),
        historyBlock(),
      ),
    );
  }

  draw();
  if (messages) renderThread();
  loadChat();
  loadBill();

  // Temps réel : un nouveau message de cette chambre recharge le fil.
  setPushHotel(hotel.id, alertsEnabled());
  const conn = live(`hotels/${hotel.id}/live`, (ev) => {
    // Message de la chambre déjà ouverte : le son suffit, il s'affiche dans le fil.
    staffAlert(ev, undefined, { banner: !(ev.type === 'message' && ev.roomId === room.id), chat: front });
    if (ev.type === 'connected' || (ev.type === 'message' && ev.roomId === room.id)) loadChat();
    if (ev.type === 'connected' || (ev.type === 'request' && (!ev.roomId || ev.roomId === room.id))) loadBill();
  });
  // Sans temps réel (en local), on recharge le fil toutes les 15 secondes.
  const chatPoll = setInterval(() => !conn.connected && loadChat(), 15000);

  return () => {
    clearInterval(tick);
    clearInterval(chatPoll);
    conn.stop();
  };
}

/* ------------------------------------------------------------------ */
/* Vue client (sans compte), au style de Clean Work : blanc, bleus,    */
/* bordeaux pour l'action principale, vagues pâles en arrière-plan.    */
/* ------------------------------------------------------------------ */

export const KIND_ICONS = { towels: 'towel', cleaning: 'sparkle', amenities: 'bottle', problem: 'wrench', order: 'shop', other: 'chat' };
// Le message libre passe maintenant par le chat, et une commande par le catalogue : les tuiles gardent les 4 premiers types.
const KINDS = Object.entries(KIND_ICONS).filter(([k]) => k !== 'other' && k !== 'order');
const WELCOME = ['ようこそ', 'Welcome', '欢迎', '환영합니다'];

function guestRoom(code, data) {
  let token = guestToken.get(code);
  let choosing = !guestLang();
  let menuOpen = false;
  let selected = null;
  let notice = '';
  let screen = 'home'; // 'home', 'chat', 'info', 'book', 'map', 'game' ou 'survey'
  let survey = { enabled: false }; // enquête de fin de séjour : { enabled, answer, departToday }
  let stopGame = null; // annule un retournement de carte en attente quand on quitte le jeu
  let messages = [];
  let infoItems = []; // infos de l'hôtel (petit-déjeuner, Wi-Fi…), déjà traduites par l'API
  let jumpToCoupon = false; // ouvrir les infos sur le premier coupon (carte « coupons » de l'accueil)
  const couponCount = () => infoItems.reduce((n, it) => n + (it.places || []).filter((p) => p.coupon).length, 0);
  let facilities = []; // installations réservables (bain privé, activité…)
  let products = []; // catalogue (commandes ajoutées à la note)
  let bkDays = []; // [{ date, mine, slots: { facilityId: [{ start, end, free }] } }] : aujourd'hui et demain
  let bkDay = 0; // jour affiché : 0 = aujourd'hui, 1 = demain
  let bkPending = null; // créneau choisi, en attente de confirmation : { facilityId, date, start, end }
  let bkNotice = null; // { text, ok } : résultat de la dernière réservation ou annulation
  let mapFloors = []; // carte de l'hôtel, étage par étage (sa chambre est marquée `mine`)
  let mapFloor = null; // étage affiché sur l'écran de la carte
  let conn = null;
  let poll = null;
  // Annonce d'urgence de l'hôtel : affichée en haut de chaque écran, même avant le code séjour.
  let alert = data.hotel.alert || null;
  const alertSlot = h('div');
  // Affluence (大浴場…) : relue avec l'annonce, et redessinée sans recharger tout l'accueil.
  let crowd = data.hotel.crowd || [];
  const crowdSlot = h('div');
  let alertPoll = null;
  const seenKey = 'hotelops.chatseen.' + code;
  const requestChanged = changes(); // demande nouvelle, ou traitée depuis le dernier dessin
  const newNotice = once();
  const newAlert = once();
  let shownKind = null; // formulaire de demande déjà ouvert (n'arrive en douceur qu'une fois)
  document.body.classList.add('guest-mode');

  function renderAlert() {
    if (!alert) return fill(alertSlot, null);
    const gl = guestLang() || 'en';
    const x = alertTexts(alert, gl);
    fill(
      alertSlot,
      h(
        'div',
        { class: 'g-alert' + (newAlert(alert.id) ? ' new' : ''), role: 'alert', lang: gl },
        icon('warning', 28),
        h(
          'div',
          { class: 'g-alert-main' },
          h('small', null, x.heading),
          h('strong', null, x.title),
          x.body ? h('p', null, x.body) : null,
          x.extra ? h('p', { class: 'g-alert-extra', lang: x.extraLang }, x.extra) : null,
        ),
      ),
    );
  }

  // Relit l'annonce (page publique de la chambre). Une nouvelle annonce fait vibrer le téléphone.
  async function fetchAlert() {
    try {
      const hotel = (await api(`r/${code}`)).hotel || {};
      const next = hotel.alert || null;
      if (next && next.id !== alert?.id) navigator.vibrate?.([300, 120, 300, 120, 300]);
      alert = next;
      renderAlert();
      crowd = hotel.crowd || [];
      fillGuestCrowd(crowdSlot, crowd);
    } catch {
      /* on réessaiera */
    }
  }

  function chooseLang(k) {
    setGuestLang(k);
    choosing = false;
    menuOpen = false;
    draw();
  }

  // Globe rond avec le code de la langue, et petit menu (comme dans Clean Work).
  function languageMenu() {
    const current = guestLang();
    return h(
      'div',
      { class: 'g-language' },
      h(
        'button',
        {
          class: 'g-round',
          'aria-label': gt('changeLang'),
          'aria-expanded': String(menuOpen),
          onClick: () => {
            menuOpen = !menuOpen;
            draw();
          },
        },
        icon('globe', 20),
        current ? h('span', { class: 'g-code' }, langShort(current)) : null,
      ),
      menuOpen
        ? h(
            'div',
            { class: 'g-menu', role: 'menu' },
            h('p', { class: 'g-menu-title' }, gt('changeLang')),
            Object.entries(GUEST_LANGS).map(([k, label]) =>
              h(
                'button',
                { role: 'menuitemradio', 'aria-checked': String(k === current), lang: k, onClick: () => chooseLang(k) },
                label,
                k === current ? icon('check', 18) : null,
              ),
            ),
          )
        : null,
    );
  }

  function header() {
    return h(
      'header',
      { class: 'g-topbar' },
      h(
        'div',
        { class: 'g-brand' },
        h('span', { class: 'g-brand-mark' }, icon('building', 20)),
        h('span', null, data.hotel.name),
      ),
      choosing ? null : languageMenu(),
    );
  }

  function hero(title, lead) {
    return h(
      'div',
      { class: 'g-hero' },
      h('p', { class: 'g-eyebrow' }, `${gt('room')} ${data.room.number}`),
      h('h1', null, title),
      lead ? h('p', { class: 'g-lead' }, lead) : null,
    );
  }

  function footer() {
    return h(
      'footer',
      { class: 'g-footer' },
      h('span', null, data.hotel.name),
      h('a', { href: `/login?next=/r/${code}`, 'data-link': true }, 'Staff'),
    );
  }

  function langChooser() {
    return h(
      'section',
      { class: 'g-shell' },
      h('div', { class: 'g-hero center' }, h('p', { class: 'g-eyebrow' }, `Room ${data.room.number}`), h('h1', { class: 'g-welcome' }, WELCOME.map((w) => h('span', null, w)))),
      h(
        'div',
        { class: 'g-card g-lang-list' },
        Object.entries(GUEST_LANGS).map(([k, label]) =>
          h('button', { lang: k, onClick: () => chooseLang(k) }, h('span', null, label), icon('next', 18)),
        ),
      ),
    );
  }

  // « Appeler la réception » : le numéro interne pour le téléphone de la chambre, et un bouton tel: pour le portable.
  // Les deux sont utiles : beaucoup de touristes ont une carte SIM sans appels.
  function callCard() {
    const { phone, extension } = data.hotel;
    if (!phone && !extension) return null;
    const tel = phone.replace(/(?!^\+)[^0-9]/g, '');
    return h(
      'div',
      { class: 'g-card g-call' },
      h('span', { class: 'g-kind-icon' }, icon('phone', 26)),
      h(
        'div',
        { class: 'g-call-main' },
        h('strong', null, gt('callDesk')),
        extension ? h('p', { class: 'g-call-line' }, gt('callFromRoom'), h('span', { class: 'g-call-ext' }, extension)) : null,
        phone
          ? h(
              'div',
              { class: 'g-call-line' },
              h('span', null, gt('callFromMobile')),
              h('a', { class: 'g-call-btn', href: `tel:${tel}`, 'aria-label': `${gt('callDesk')} ${phone}` }, icon('phone', 18), phone),
            )
          : null,
      ),
    );
  }

  function pinForm() {
    if (!data.room.occupied) {
      return h('div', { class: 'g-card g-info' }, icon('bell', 28), h('p', null, gt('noStay')));
    }
    const err = h('p', { class: 'g-error', hidden: true });
    const input = h('input', {
      class: 'g-pin',
      inputmode: 'numeric',
      pattern: '[0-9]*',
      maxlength: 4,
      autocomplete: 'one-time-code',
      'aria-label': gt('enterPin'),
    });
    return h(
      'form',
      {
        class: 'g-card g-stack',
        onSubmit: async (e) => {
          e.preventDefault();
          try {
            const res = await api(`r/${code}/join`, { method: 'POST', body: { pin: input.value.trim() } });
            token = res.token;
            guestToken.set(code, token);
            notice = '';
            draw();
          } catch (ex) {
            err.textContent = ex.code === 'locked' ? gt('locked') : ex.code === 'bad_pin' ? gt('badPin') : gt('error');
            err.hidden = false;
          }
        },
      },
      h('p', { class: 'g-with-icon' }, icon('key', 20), gt('enterPin')),
      input,
      err,
      h('button', { class: 'g-primary', type: 'submit' }, gt('join'), icon('arrow', 18)),
    );
  }

  // Si le séjour est terminé (départ), on revient à l'écran du code.
  function stayEnded() {
    guestToken.clear(code);
    token = null;
    notice = gt('stayExpired');
    conn?.stop();
    conn = null;
    draw();
  }

  async function fetchMessages() {
    try {
      ({ messages } = await api(`r/${code}/messages`, { guest: token }));
      return true;
    } catch (e) {
      if (e.code === 'stay_expired') stayEnded();
      return false;
    }
  }

  async function fetchInfo() {
    try {
      ({ items: infoItems } = await api(`r/${code}/info`, { guest: token }));
    } catch {
      /* on garde la liste précédente */
    }
  }

  async function fetchMap() {
    try {
      ({ floors: mapFloors } = await api(`r/${code}/map`, { guest: token }));
    } catch {
      /* on garde la carte précédente */
    }
  }

  async function fetchSurvey() {
    try {
      survey = await api(`r/${code}/survey`, { guest: token });
    } catch {
      /* on garde l'état précédent */
    }
  }

  async function fetchProducts() {
    try {
      ({ products } = await api(`r/${code}/products`, { guest: token }));
    } catch {
      /* on garde la liste précédente */
    }
  }

  async function fetchBookings() {
    try {
      ({ facilities, days: bkDays } = await api(`r/${code}/bookings`, { guest: token }));
    } catch (e) {
      if (e.code === 'stay_expired') stayEnded();
    }
  }

  // Nombre de messages du staff arrivés depuis la dernière ouverture du chat.
  function unreadCount() {
    const seen = store(seenKey) || '';
    return messages.filter((m) => m.from === 'staff' && m.at > seen).length;
  }

  function markSeen() {
    const last = messages[messages.length - 1];
    if (last) store(seenKey, last.at);
  }

  async function homeView(container) {
    let requests = [];
    try {
      ({ requests } = await api(`r/${code}/requests`, { guest: token }));
    } catch (e) {
      if (e.code === 'stay_expired') return stayEnded();
    }
    await Promise.all([fetchMessages(), fetchInfo(), fetchBookings(), fetchMap(), fetchSurvey(), fetchProducts()]);
    if (!token || screen !== 'home') return;
    // Le jour du départ (import des arrivées), l'enquête passe en haut tant qu'elle n'a pas de réponse.
    const surveyFirst = survey.enabled && survey.departToday && !survey.answer;
    fillGuestCrowd(crowdSlot, crowd);
    requestChanged(''); // même sans demande, ce dessin compte comme le premier
    const unread = unreadCount();
    const text = h('textarea', { rows: 3, placeholder: gt('messagePlaceholder'), maxlength: 500 });
    const reqPhoto = photoPicker({ label: gt('addPhoto'), changeLabel: gt('changePhoto'), cls: 'g-photo-pick' });
    if (!notice) newNotice(null);
    fill(
      container,
      hero(gt('welcome'), gt('whatNeed')),
      notice ? h('p', { class: 'g-notice' + (newNotice(notice) ? ' new' : ''), role: 'status' }, icon('check', 18), notice) : null,
      surveyFirst ? surveyCard(container, true) : null,
      h(
        'button',
        {
          class: 'g-card g-chat-open',
          onClick: () => {
            screen = 'chat';
            notice = '';
            selected = null;
            refresh(container);
          },
        },
        h('span', { class: 'g-kind-icon' }, icon('chat', 26)),
        h('span', { class: 'g-chat-open-main' }, h('strong', null, gt('chat')), h('small', null, gt('chatLead'))),
        unread ? h('span', { class: 'g-badge', 'aria-label': String(unread) }, String(unread)) : icon('next', 20),
      ),
      crowdSlot,
      infoItems.length
        ? h(
            'button',
            {
              class: 'g-card g-chat-open g-info-open',
              onClick: () => {
                screen = 'info';
                notice = '';
                selected = null;
                refresh(container);
              },
            },
            h('span', { class: 'g-kind-icon' }, icon('info', 26)),
            h('span', { class: 'g-chat-open-main' }, h('strong', null, gt('hotelInfo')), h('small', null, gt('hotelInfoLead'))),
            icon('next', 20),
          )
        : null,
      couponCount()
        ? h(
            'button',
            {
              class: 'g-card g-chat-open g-info-open g-coupons-open',
              onClick: () => {
                screen = 'info';
                notice = '';
                selected = null;
                jumpToCoupon = true;
                refresh(container);
              },
            },
            h('span', { class: 'g-kind-icon' }, icon('ticket', 26)),
            h('span', { class: 'g-chat-open-main' }, h('strong', null, gt('couponsHome')), h('small', null, (couponCount() === 1 ? gt('couponsHomeLeadOne') : gt('couponsHomeLead').replace('{n}', couponCount())))),
            icon('next', 20),
          )
        : null,
      mapFloors.length
        ? h(
            'button',
            {
              class: 'g-card g-chat-open g-info-open',
              onClick: () => {
                screen = 'map';
                notice = '';
                selected = null;
                refresh(container);
              },
            },
            h('span', { class: 'g-kind-icon' }, icon('map', 26)),
            h('span', { class: 'g-chat-open-main' }, h('strong', null, gt('map')), h('small', null, gt('mapLead'))),
            icon('next', 20),
          )
        : null,
      data.hotel.game
        ? h(
            'button',
            {
              class: 'g-card g-chat-open g-info-open',
              onClick: () => {
                screen = 'game';
                notice = '';
                selected = null;
                refresh(container);
              },
            },
            h('span', { class: 'g-kind-icon' }, icon('sparkle', 26)),
            h('span', { class: 'g-chat-open-main' }, h('strong', null, gt('game')), h('small', null, gt('gameLead'))),
            icon('next', 20),
          )
        : null,
      facilities.length
        ? h(
            'button',
            {
              class: 'g-card g-chat-open g-info-open',
              onClick: () => {
                screen = 'book';
                notice = '';
                selected = null;
                bkNotice = null;
                refresh(container);
              },
            },
            h('span', { class: 'g-kind-icon' }, icon('clock', 26)),
            h(
              'span',
              { class: 'g-chat-open-main' },
              h('strong', null, gt('book')),
              h('small', null, myBookings().length ? `${gt('myBookings')} · ${myBookings().length}` : gt('bookLead')),
            ),
            icon('next', 20),
          )
        : null,
      products.length
        ? h(
            'button',
            {
              class: 'g-card g-chat-open g-info-open',
              onClick: () => {
                screen = 'shop';
                notice = '';
                selected = null;
                refresh(container);
              },
            },
            h('span', { class: 'g-kind-icon' }, icon('shop', 26)),
            h('span', { class: 'g-chat-open-main' }, h('strong', null, gt('shop')), h('small', null, gt('shopLead'))),
            icon('next', 20),
          )
        : null,
      survey.enabled && !surveyFirst ? surveyCard(container, false) : null,
      h(
        'div',
        { class: 'g-kinds' },
        KINDS.map(([k, ic]) =>
          h(
            'button',
            {
              class: 'g-kind' + (selected === k ? ' current' : ''),
              'aria-pressed': String(selected === k),
              onClick: () => {
                selected = k;
                notice = '';
                homeView(container);
              },
            },
            h('span', { class: 'g-kind-icon' }, icon(ic, 26)),
            h('span', null, gt(k)),
          ),
        ),
      ),
      selected
        ? h(
            'form',
            {
              class: 'g-card g-stack' + (selected !== shownKind ? ' reveal' : ''),
              onSubmit: async (e) => {
                e.preventDefault();
                e.target.querySelector('button[type=submit]').disabled = true;
                try {
                  await api(`r/${code}/requests`, {
                    method: 'POST',
                    guest: token,
                    body: { kind: selected, text: text.value, lang: guestLang(), photo: reqPhoto.get() },
                  });
                  selected = null;
                  notice = gt('sent');
                } catch {
                  notice = gt('error');
                }
                homeView(container);
              },
            },
            h('h2', { class: 'g-with-icon' }, icon(KIND_ICONS[selected], 22), gt(selected)),
            text,
            // Une photo aide surtout pour un problème (ce qui est cassé, où) : proposée pour toutes les demandes.
            reqPhoto.preview,
            reqPhoto.button,
            h(
              'div',
              { class: 'g-actions' },
              h(
                'button',
                {
                  type: 'button',
                  onClick: () => {
                    selected = null;
                    homeView(container);
                  },
                },
                gt('cancel'),
              ),
              h('button', { class: 'g-primary', type: 'submit' }, icon('send', 18), gt('send')),
            ),
          )
        : null,
      requests.length ? h('h2', { class: 'g-section' }, gt('myRequests')) : null,
      requests.length
        ? h(
            'ul',
            { class: 'g-requests' },
            requests.map((r) =>
              h(
                'li',
                { class: 'g-card ' + r.status + (requestChanged(r.id, r.status) ? ' changed' : '') },
                h('span', { class: 'g-kind-icon small' }, icon(KIND_ICONS[r.kind] || 'chat', 20)),
                h(
                  'div',
                  { class: 'g-request-main' },
                  h('strong', null, gt(r.kind)),
                  r.items ? orderLines(r.items, 'g-order-lines', products) : null,
                  r.items ? h('small', null, `${gt('shopTotal')} ${yen(r.total)}`) : null,
                  r.text ? h('p', null, r.text) : null,
                  r.hasPhoto ? thumb(() => loadPhoto(`r/${code}/requests/${r.id}/photo`, { 'x-guest-token': token || '' }), { alt: gt('photo'), cls: 'g-request-photo', size: 22 }) : null,
                ),
                h(
                  'span',
                  { class: 'g-pill ' + r.status },
                  r.status === 'done' ? icon('check', 14) : r.status === 'cancelled' ? icon('close', 14) : icon('clock', 14),
                  r.status === 'done' ? gt('statusDone') : r.status === 'cancelled' ? gt('statusCancelled') : gt('statusOpen'),
                ),
              ),
            ),
          )
        : null,
      callCard(),
    );
    shownKind = selected;
  }

  // Écran du chat : le formulaire reste en place, seul le fil est redessiné.
  const threadBox = h('div', { class: 'chat-scroll g-chat-scroll' });
  const isNewMessage = changes();
  const time = (iso) => new Date(iso).toLocaleTimeString(guestLang() || 'en', { hour: '2-digit', minute: '2-digit' });

  function renderThread() {
    isNewMessage('');
    fill(
      threadBox,
      chatThread(messages, {
        me: 'guest',
        isNew: isNewMessage,
        viewLang: guestLang() || 'en',
        labels: {
          original: gt('showOriginal'),
          translation: gt('showTranslation'),
          empty: gt('noMessages'),
          staff: gt('staff'),
          guest: gt('you'),
          photo: gt('photo'),
          ai: gt('aiReply'),
        },
        time,
        photo: (m) => loadPhoto(`r/${code}/messages/${m.id}/photo`, { 'x-guest-token': token || '' }),
      }),
    );
    markSeen();
    scrollToEnd(threadBox);
  }

  // Réponse automatique de l'IA (si l'hôtel l'a activée) : l'app la demande après le délai donné par
  // le serveur (tout de suite la nuit). Le serveur revérifie que personne n'a répondu entre-temps.
  let aiTimer = null;
  function askAi(afterSec) {
    clearTimeout(aiTimer);
    if (afterSec == null) return;
    aiTimer = setTimeout(async () => {
      const note = document.querySelector('.g-ai-writing');
      if (note) note.hidden = false;
      try {
        const r = await api(`r/${code}/ai-reply`, { method: 'POST', guest: token });
        if (r.message && !messages.some((m) => m.id === r.message.id)) messages = [...messages, r.message];
        if (r.message && screen === 'chat') renderThread();
      } catch {
        /* pas de réponse automatique : le staff répondra */
      } finally {
        const n = document.querySelector('.g-ai-writing');
        if (n) n.hidden = true;
      }
    }, afterSec * 1000);
  }

  async function chatView(container) {
    const text = h('textarea', { rows: 2, placeholder: gt('chatPlaceholder'), maxlength: 1000, 'aria-label': gt('chatPlaceholder') });
    const send = h('button', { class: 'g-primary', type: 'submit' }, icon('send', 18), gt('send'));
    const err = h('p', { class: 'g-error', role: 'alert', hidden: true });
    const pick = photoPicker({ label: gt('addPhoto'), changeLabel: gt('changePhoto'), cls: 'g-photo-pick', onError: () => ((err.textContent = gt('error')), (err.hidden = false)) });
    fill(threadBox, loading());
    // Pendant que le client écrit : les questions fréquentes qui ressemblent à son message.
    const faqBox = h('div', { class: 'g-faq-suggest', hidden: true, 'aria-live': 'polite' });
    let faqTimer = null;
    const suggest = () => {
      const entries = faqEntries(infoItems);
      const found = text.value.trim().length >= 4 && entries.length ? matchFaq(entries, { text: text.value, lang: guestLang() }) : [];
      faqBox.hidden = !found.length;
      fill(faqBox, found.length ? [h('p', { class: 'g-faq-title' }, icon('info', 16), gt('faqMaybe')), faqList(found, guestLang() || 'en', found.length === 1), h('small', null, gt('faqStill'))] : null);
    };
    text.addEventListener('input', () => {
      clearTimeout(faqTimer);
      faqTimer = setTimeout(suggest, 350);
    });
    if (!infoItems?.length) fetchInfo();
    fill(
      container,
      h(
        'button',
        {
          class: 'g-back',
          onClick: () => {
            screen = 'home';
            refresh(container);
          },
        },
        icon('back', 18),
        gt('back'),
      ),
      hero(gt('chat'), gt('chatLead')),
      h(
        'form',
        {
          class: 'g-card g-stack g-chat',
          onSubmit: async (e) => {
            e.preventDefault();
            if (!text.value.trim() && !pick.get()) return;
            send.disabled = true;
            err.hidden = true;
            try {
              const { message, aiAfterSec } = await api(`r/${code}/messages`, {
                method: 'POST',
                guest: token,
                body: { text: text.value, lang: guestLang(), photo: pick.get() },
              });
              askAi(aiAfterSec);
              // Le temps réel a peut-être déjà rechargé le fil pendant l'envoi : pas de doublon.
              if (!messages.some((m) => m.id === message.id)) messages = [...messages, message];
              text.value = '';
              pick.clear();
              suggest();
              renderThread();
            } catch (ex) {
              if (ex.code === 'stay_expired') return stayEnded();
              err.textContent = gt('error');
              err.hidden = false;
            } finally {
              send.disabled = false;
            }
          },
        },
        threadBox,
        h('p', { class: 'g-ai-writing', hidden: true, 'aria-live': 'polite' }, icon('sparkle', 14), gt('aiWriting')),
        pick.preview,
        text,
        faqBox,
        err,
        h('div', { class: 'g-actions' }, pick.button, send),
      ),
    );
    if (await fetchMessages()) renderThread();
  }

  // Lieux des alentours : nom traduit, nom d'origine (à montrer au chauffeur de taxi), minutes à pied,
  // une phrase, et un bouton qui ouvre la carte (lien de l'hôtel, sinon recherche Google Maps sur le nom d'origine).
  function placesList(places, gl, infoId) {
    return h(
      'ul',
      { class: 'g-places' },
      places.map((p, i) => {
        const tr = p.lang && p.lang !== gl ? trIn(p.tr, gl) : null;
        // Nom : celui d'origine en japonais et en chinois (lisible en kanji), sinon le nom anglais s'il y en a un.
        const shownName = ['ja', 'zh', 'zh-Hant'].includes(gl) || !p.nameEn ? p.name : p.nameEn;
        const url = p.url || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.name)}`;
        const usedTag = () => h('span', { class: 'g-coupon-used-tag' }, gt('couponUsed'));
        const line = p.coupon ? h('p', { class: 'g-coupon-line', lang: tr?.coupon ? gl : p.lang || null }, icon('ticket', 14), tr?.coupon || p.coupon, p.usedAt ? usedTag() : null) : null;
        const markUsed = () => line && !line.querySelector('.g-coupon-used-tag') && line.append(usedTag());
        return h(
          'li',
          { class: 'g-place' },
          h(
            'div',
            { class: 'g-place-head' },
            h('strong', { lang: shownName === p.name ? 'ja' : 'en' }, shownName),
            p.minutes != null ? h('span', { class: 'g-place-min' }, gt('walkMin').replace('{n}', p.minutes)) : null,
          ),
          shownName !== p.name ? h('span', { class: 'g-place-orig', lang: 'ja', title: gt('showToDriver') }, p.name) : null,
          p.text ? h('p', { lang: tr ? gl : p.lang || null }, tr ? tr.text : p.text) : null,
          h(
            'div',
            { class: 'g-place-actions' },
            h('a', { class: 'g-place-map', href: url, target: '_blank', rel: 'noopener' }, icon('map', 16), gt('openMap')),
            p.coupon
              ? h('button', { type: 'button', class: 'g-place-coupon', onClick: () => showCoupon(p, tr, gl, infoId, i, markUsed) }, icon('ticket', 16), gt('showCoupon'))
              : null,
          ),
          line,
        );
      }),
    );
  }

  // Coupon en plein écran, à montrer au commerçant : nom du commerce et coupon en japonais (pour lui),
  // la traduction pour le client, le nom de l'hôtel et la date du jour. L'ouverture est comptée pour l'hôtel.
  function showCoupon(p, tr, gl, infoId, i, onUsed) {
    const close = () => {
      el.remove();
      document.removeEventListener('keydown', onKey);
    };
    const onKey = (e) => e.key === 'Escape' && close();
    const today = new Intl.DateTimeFormat(gl, { timeZone: 'Asia/Tokyo', dateStyle: 'long' }).format(new Date());
    // Validation par le commerçant : il tape son code PIN sur ce téléphone, le coupon devient « utilisé ».
    const useBox = h('div', { class: 'g-coupon-use' });
    const stamp = (at) =>
      fill(
        useBox,
        h(
          'div',
          { class: 'g-coupon-stamp', role: 'status' },
          h('strong', { lang: 'ja' }, '使用済み'),
          gl !== 'ja' ? h('span', null, gt('couponUsed')) : null,
          h('small', null, new Intl.DateTimeFormat(gl, { timeZone: 'Asia/Tokyo', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(at))),
        ),
      );
    if (p.validate && p.usedAt) stamp(p.usedAt);
    else if (p.validate) {
      const pin = h('input', { type: 'password', inputmode: 'numeric', pattern: '[0-9]*', maxlength: 4, autocomplete: 'off', class: 'g-coupon-pin', 'aria-label': '暗証番号' });
      const err = h('p', { class: 'g-coupon-err', role: 'alert', hidden: true });
      const ok = h('button', { type: 'submit', class: 'g-coupon-ok' }, h('span', { lang: 'ja' }, '使用済みにする'));
      const say = (ja, other) => {
        err.hidden = false;
        fill(err, h('span', { lang: 'ja' }, ja), gl !== 'ja' ? h('span', null, other) : null);
      };
      fill(
        useBox,
        h('p', { class: 'g-coupon-staff', lang: 'ja' }, 'お店の方へ：暗証番号（4桁）を入力すると、このクーポンは使用済みになります。'),
        gl !== 'ja' ? h('p', { class: 'g-coupon-hint' }, gt('couponHandPhone')) : null,
        h(
          'form',
          {
            class: 'g-coupon-form',
            onSubmit: async (e) => {
              e.preventDefault();
              if (!/^\d{4}$/.test(pin.value)) return say('4桁の数字を入力してください', gt('couponPinFormat'));
              ok.disabled = true;
              try {
                const r = await api(`r/${code}/coupon-use`, { method: 'POST', guest: token, body: { info: infoId, i, pin: pin.value } });
                p.usedAt = r.usedAt;
                stamp(r.usedAt);
                onUsed?.();
              } catch (ex) {
                pin.value = '';
                if (ex.code === 'already_used') {
                  p.usedAt = ex.data.usedAt;
                  stamp(ex.data.usedAt);
                  onUsed?.();
                } else if (ex.code === 'bad_pin') say(`暗証番号が違います（あと${ex.data.left}回）`, gt('couponBadPin'));
                else if (ex.code === 'too_many_attempts') say('本日はこれ以上入力できません', gt('couponLocked'));
                else if (ex.code === 'coupon_expired') say('このクーポンは期限切れです', gt('couponExpiredGuest'));
                else say('エラーが発生しました', gt('couponError'));
              } finally {
                ok.disabled = false;
              }
            },
          },
          pin,
          ok,
        ),
        err,
      );
    }
    const el = h(
      'div',
      { class: 'g-coupon-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': gt('coupon') },
      h(
        'div',
        { class: 'g-coupon-ticket' },
        h('p', { class: 'g-coupon-kicker' }, icon('ticket', 18), gt('coupon')),
        h('h2', { lang: 'ja' }, p.name),
        h('p', { class: 'g-coupon-offer', lang: p.lang || 'ja' }, p.coupon),
        tr?.coupon ? h('p', { class: 'g-coupon-tr', lang: gl }, tr.coupon) : null,
        h('p', { class: 'g-coupon-hotel', lang: 'ja' }, `${data.hotel.name} ご宿泊のお客様`),
        h('p', { class: 'g-coupon-date' }, today),
        p.couponUntil ? h('p', { class: 'g-coupon-until' }, gt('couponValidUntil').replace('{d}', new Intl.DateTimeFormat(gl, { timeZone: 'UTC', dateStyle: 'long' }).format(new Date(`${p.couponUntil}T00:00:00Z`)))) : null,
        p.validate ? useBox : h('p', { class: 'g-coupon-hint' }, gt('couponHint')),
        h('button', { type: 'button', class: 'g-coupon-close', onClick: close }, gt('back')),
      ),
    );
    document.addEventListener('keydown', onKey);
    document.body.append(el);
    el.querySelector('.g-coupon-close').focus();
    api(`r/${code}/coupon-view`, { method: 'POST', guest: token, body: { info: infoId, i } }).catch(() => {});
  }

  // Carte d'accueil de l'enquête. `first` : le jour du départ, en haut et mise en avant.
  function surveyCard(container, first) {
    const a = survey.answer;
    return h(
      'button',
      {
        class: 'g-card g-chat-open g-info-open' + (first ? ' g-survey-first' : ''),
        onClick: () => {
          screen = 'survey';
          notice = '';
          selected = null;
          refresh(container);
        },
      },
      h('span', { class: 'g-kind-icon' }, icon('star', 26)),
      h(
        'span',
        { class: 'g-chat-open-main' },
        h('strong', null, first ? gt('surveyDepart') : gt('survey')),
        h('small', null, a ? `${'★'.repeat(a.overall)}${'☆'.repeat(5 - a.overall)} · ${gt('surveyThanks')}` : gt('surveyLead')),
      ),
      icon('next', 20),
    );
  }

  // Enquête : 3 notes en étoiles (la première obligatoire) et un commentaire, traduit pour le staff.
  function surveyView(container) {
    const prev = survey.answer;
    const val = { overall: prev?.overall || 0, clean: prev?.clean || 0, staff: prev?.staff || 0 };
    const err = h('p', { class: 'g-error', role: 'alert', hidden: true });
    const comment = h('textarea', { rows: 4, maxlength: 500, placeholder: gt('surveyCommentPh') }, prev?.comment || '');
    const starRow = (key, label) => {
      const row = h('div', { class: 'g-stars', role: 'radiogroup', 'aria-label': label });
      const paint = () =>
        fill(
          row,
          [1, 2, 3, 4, 5].map((n) =>
            h(
              'button',
              {
                type: 'button',
                role: 'radio',
                class: 'g-star' + (n <= val[key] ? ' on' : ''),
                'aria-checked': String(n === val[key]),
                'aria-label': gt('stars').replace('{n}', n),
                onClick: () => {
                  val[key] = n;
                  err.hidden = true;
                  paint();
                },
              },
              '★',
            ),
          ),
        );
      paint();
      return h('fieldset', { class: 'g-survey-q' }, h('legend', null, label), row);
    };
    fill(
      container,
      h(
        'button',
        {
          class: 'g-back',
          onClick: () => {
            screen = 'home';
            refresh(container);
          },
        },
        icon('back', 18),
        gt('back'),
      ),
      hero(gt('survey'), gt('surveyLead')),
      h(
        'form',
        {
          class: 'g-card g-stack g-survey',
          onSubmit: async (e) => {
            e.preventDefault();
            if (!val.overall) {
              err.textContent = gt('surveyNeedOverall');
              err.hidden = false;
              return;
            }
            const btn = e.target.querySelector('button[type=submit]');
            btn.disabled = true;
            try {
              const res = await api(`r/${code}/survey`, {
                method: 'PUT',
                guest: token,
                body: { overall: val.overall, clean: val.clean || null, staff: val.staff || null, comment: comment.value.trim(), lang: guestLang() },
              });
              survey = { ...survey, answer: res.answer };
              notice = gt('surveyThanks');
              screen = 'home';
              await refresh(container);
              window.scrollTo(0, 0); // le message de remerciement est en haut
            } catch (ex) {
              if (ex.code === 'stay_expired') return stayEnded();
              err.textContent = gt('error');
              err.hidden = false;
              btn.disabled = false;
            }
          },
        },
        starRow('overall', gt('qOverall')),
        starRow('clean', gt('qClean')),
        starRow('staff', gt('qStaff')),
        h('label', { class: 'g-survey-q' }, gt('surveyComment'), comment),
        err,
        h('button', { class: 'g-primary', type: 'submit' }, prev ? gt('surveyEdit') : gt('surveySend'), icon('arrow', 18)),
      ),
    );
  }

  // Écran des infos de l'hôtel, dans la langue du client (le texte d'origine reste consultable).
  // Questions fréquentes : une question par ligne, la réponse s'ouvre d'un appui.
  function faqList(qa, gl, open = false) {
    return h(
      'div',
      { class: 'g-faq' },
      qa.map((x) => {
        const v = faqIn(x, gl);
        return h('details', { class: 'g-faq-item', open }, h('summary', { lang: v.lang || null }, v.q), h('p', { lang: v.lang || null }, v.a));
      }),
    );
  }

  async function infoView(container) {
    await fetchInfo();
    if (screen !== 'info') return;
    const gl = guestLang() || 'en';
    fill(
      container,
      h(
        'button',
        {
          class: 'g-back',
          onClick: () => {
            screen = 'home';
            refresh(container);
          },
        },
        icon('back', 18),
        gt('back'),
      ),
      hero(gt('hotelInfo'), null),
      h(
        'ul',
        { class: 'g-info-list' },
        infoItems.map((it) => {
          const tr = it.lang && it.lang !== gl ? trIn(it.tr, gl) : null;
          const titleEl = h('h2', { lang: tr ? gl : it.lang || null }, tr?.title || it.title);
          const textEl = h('p', { lang: tr ? gl : it.lang || null }, tr ? tr.text : it.text);
          let original = false;
          const toggle = tr
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'chat-toggle',
                  onClick: () => {
                    original = !original;
                    titleEl.textContent = original ? it.title : tr.title || it.title;
                    textEl.textContent = original ? it.text : tr.text;
                    toggle.lastChild.textContent = original ? gt('showTranslation') : gt('showOriginal');
                  },
                },
                icon('globe', 14),
                h('span', null, gt('showOriginal')),
              )
            : null;
          return h(
            'li',
            { class: 'g-card g-info-item' },
            h('span', { class: 'g-kind-icon small' }, icon(it.icon, 20)),
            h('div', { class: 'g-info-main' }, titleEl, it.text ? textEl : null, toggle, it.places?.length ? placesList(it.places, gl, it.id) : null, it.qa?.length ? faqList(it.qa, gl) : null),
          );
        }),
      ),
    );
    if (jumpToCoupon) {
      jumpToCoupon = false;
      container.querySelector('.g-place-coupon')?.closest('.g-place')?.scrollIntoView({ block: 'center' });
    }
  }

  // Écran de la carte : l'étage de sa chambre d'abord, sa chambre en couleur, puis la légende des lieux.
  async function mapView(container) {
    await fetchMap();
    if (screen !== 'map' || !token) return;
    if (mapFloor === null || !mapFloors[mapFloor]) {
      const i = mapFloors.findIndex((f) => f.cells.some((c) => c.mine));
      mapFloor = i >= 0 ? i : 0;
    }
    const f = mapFloors[mapFloor];
    const floorName = (fl) => gt('floorN').replace('{n}', fl.name);
    const places = f ? [...new Map(f.cells.filter((c) => c.t !== 'room' && c.t !== 'hall').map((c) => [c.t + (c.label || ''), c])).values()] : [];
    fill(
      container,
      h(
        'button',
        {
          class: 'g-back',
          onClick: () => {
            screen = 'home';
            refresh(container);
          },
        },
        icon('back', 18),
        gt('back'),
      ),
      hero(gt('map'), null),
      mapFloors.length > 1
        ? h(
            'div',
            { class: 'g-days g-floors', role: 'group' },
            mapFloors.map((fl, i) =>
              h(
                'button',
                {
                  type: 'button',
                  class: 'g-day' + (i === mapFloor ? ' current' : ''),
                  'aria-pressed': String(i === mapFloor),
                  onClick: () => {
                    mapFloor = i;
                    mapView(container);
                  },
                },
                h('strong', null, floorName(fl)),
                fl.cells.some((c) => c.mine) ? h('small', null, gt('yourRoom')) : null,
              ),
            ),
          )
        : null,
      f
        ? h(
            'section',
            { class: 'g-card g-stack g-map' },
            mapFloors.length === 1 ? h('h2', null, floorName(f)) : null,
            mapGrid(
              f,
              (cell) => {
                if (!cell) return h('span', { class: 'map-cell empty' });
                if (cell.t === 'hall') return h('span', { class: 'map-cell hall' });
                if (cell.t === 'room') {
                  return h(
                    'span',
                    { class: 'map-cell room' + (cell.mine ? ' mine' : ''), 'aria-label': cell.mine ? `${gt('yourRoom')} ${cell.n}` : `${gt('room')} ${cell.n}` },
                    cell.mine ? icon('user', 14) : null,
                    h('small', null, cell.n),
                  );
                }
                return h('span', { class: 'map-cell place', title: placeName(cell, gt, guestLang()) }, placeContent(cell, guestLang()));
              },
              { label: floorName(f), size: 40 },
            ),
            h(
              'ul',
              { class: 'g-legend' },
              f.cells.some((c) => c.mine) ? h('li', null, h('span', { class: 'map-cell room mine' }, icon('user', 14)), gt('yourRoom')) : null,
              places.map((c) => h('li', null, h('span', { class: 'map-cell place' }, placeContent({ t: c.t })), placeName(c, gt, guestLang()))),
            ),
          )
        : null,
    );
  }

  // Réservations du client pour aujourd'hui et demain.
  const myBookings = () => bkDays.flatMap((d) => d.mine);

  // Nom et description d'une installation dans la langue du client.
  function facilityText(f) {
    const gl = guestLang() || 'en';
    const tr = f.lang && f.lang !== gl ? trIn(f.tr, gl) : null;
    return { name: tr?.title || f.name, text: tr ? tr.text : f.text, lang: tr ? gl : f.lang || null };
  }

  const dayName = (date) =>
    new Date(date + 'T00:00:00').toLocaleDateString(guestLang() || 'en', { month: 'numeric', day: 'numeric', weekday: 'short' });

  // Écran des réservations : ses réservations, puis les créneaux libres de chaque installation.
  async function bookView(container) {
    await fetchBookings();
    if (screen !== 'book' || !token) return;
    const d = bkDays[bkDay] || bkDays[0];
    const mine = myBookings();

    async function confirmBooking() {
      const p = bkPending;
      try {
        await api(`r/${code}/bookings`, { method: 'POST', guest: token, body: { facilityId: p.facilityId, date: p.date, start: p.start } });
        bkNotice = { text: gt('bookDone'), ok: true };
      } catch (ex) {
        if (ex.code === 'stay_expired') return stayEnded();
        const key = { slot_full: 'slotTaken', already_booked: 'alreadyBooked', slot_past: 'slotPast' }[ex.code] || 'error';
        bkNotice = { text: gt(key), ok: false };
      }
      bkPending = null;
      bookView(container);
    }

    async function cancelBooking(b) {
      if (!confirm(gt('bookCancelConfirm'))) return;
      try {
        await api(`r/${code}/bookings/${b.date}/${encodeURIComponent(b.id)}`, { method: 'DELETE', guest: token });
        bkNotice = { text: gt('bookCancelled'), ok: true };
      } catch (ex) {
        if (ex.code === 'stay_expired') return stayEnded();
        bkNotice = { text: ex.code === 'slot_past' ? gt('slotPast') : gt('error'), ok: false };
      }
      bookView(container);
    }

    function facilityBlock(f) {
      const ft = facilityText(f);
      const slots = d?.slots[f.id] || [];
      const bookedHere = d?.mine.find((b) => b.facilityId === f.id);
      const pending = bkPending && bkPending.facilityId === f.id && bkPending.date === d.date ? bkPending : null;
      return h(
        'section',
        { class: 'g-card g-stack g-facility' },
        h(
          'div',
          { class: 'g-info-item' },
          h('span', { class: 'g-kind-icon small' }, icon(f.icon, 20)),
          h('div', { class: 'g-info-main' }, h('h2', { lang: ft.lang }, ft.name), ft.text ? h('p', { lang: ft.lang }, ft.text) : null),
        ),
        bookedHere ? h('p', { class: 'g-muted' }, gt('alreadyBooked')) : null,
        slots.length
          ? h(
              'div',
              { class: 'g-slots', role: 'group', 'aria-label': gt('bookPick') },
              slots.map((sl) => {
                const isMine = bookedHere?.start === sl.start;
                const chosen = pending?.start === sl.start;
                return h(
                  'button',
                  {
                    type: 'button',
                    class: 'g-slot' + (isMine ? ' mine' : '') + (chosen ? ' chosen' : ''),
                    disabled: isMine || sl.free <= 0 || !!bookedHere,
                    'aria-pressed': String(chosen),
                    onClick: () => {
                      bkPending = { facilityId: f.id, date: d.date, start: sl.start, end: sl.end };
                      bkNotice = null;
                      bookView(container);
                    },
                  },
                  h('strong', null, sl.start),
                  h('small', null, isMine ? icon('check', 14) : sl.free <= 0 ? gt('slotFull') : gt('freeN').replace('{n}', sl.free)),
                );
              }),
            )
          : h('p', { class: 'g-muted' }, gt('noSlots')),
        pending
          ? h(
              'div',
              { class: 'g-confirm' },
              h('p', { class: 'g-with-icon' }, icon('clock', 18), `${dayName(pending.date)} ${pending.start}–${pending.end}`),
              h(
                'div',
                { class: 'g-actions' },
                h(
                  'button',
                  {
                    type: 'button',
                    onClick: () => {
                      bkPending = null;
                      bookView(container);
                    },
                  },
                  gt('cancel'),
                ),
                h('button', { class: 'g-primary', type: 'button', onClick: confirmBooking }, icon('check', 18), gt('bookDo')),
              ),
            )
          : null,
      );
    }

    fill(
      container,
      h(
        'button',
        {
          class: 'g-back',
          onClick: () => {
            screen = 'home';
            bkPending = null;
            refresh(container);
          },
        },
        icon('back', 18),
        gt('back'),
      ),
      hero(gt('book'), gt('bookLead')),
      bkNotice
        ? h('p', { class: 'g-notice' + (bkNotice.ok ? '' : ' warn'), role: 'status' }, icon(bkNotice.ok ? 'check' : 'todo', 18), bkNotice.text)
        : null,
      mine.length ? h('h2', { class: 'g-section' }, gt('myBookings')) : null,
      mine.length
        ? h(
            'ul',
            { class: 'g-requests' },
            mine.map((b) => {
              const f = facilities.find((x) => x.id === b.facilityId);
              if (!f) return null;
              const ft = facilityText(f);
              return h(
                'li',
                { class: 'g-card' },
                h('span', { class: 'g-kind-icon small' }, icon(f.icon, 20)),
                h('div', { class: 'g-request-main' }, h('strong', { lang: ft.lang }, ft.name), h('p', null, `${dayName(b.date)} ${b.start}–${b.end}`)),
                h('button', { type: 'button', onClick: () => cancelBooking(b) }, gt('bookCancel')),
              );
            }),
          )
        : null,
      h(
        'div',
        { class: 'g-days', role: 'group' },
        bkDays.map((x, i) =>
          h(
            'button',
            {
              type: 'button',
              class: 'g-day' + (i === bkDay ? ' current' : ''),
              'aria-pressed': String(i === bkDay),
              onClick: () => {
                bkDay = i;
                bkPending = null;
                bookView(container);
              },
            },
            h('strong', null, i === 0 ? gt('today') : gt('tomorrow')),
            h('small', null, dayName(x.date)),
          ),
        ),
      ),
      facilities.map(facilityBlock),
    );
  }

  // Mini-jeu pour patienter (game.js). Rien ne part au serveur.
  function gameView(container) {
    const box = h('div', { class: 'g-card g-stack g-game' });
    fill(
      container,
      h(
        'button',
        {
          class: 'g-back',
          onClick: () => {
            stopGame?.();
            screen = 'home';
            refresh(container);
          },
        },
        icon('back', 18),
        gt('back'),
      ),
      hero(gt('game'), gt('gameLead')),
      box,
    );
    stopGame?.();
    stopGame = pairsGame(box, gt);
  }

  // Recharge l'écran affiché, sauf si le client est en train d'écrire une demande ou d'ouvrir le menu.
  async function refresh(container, { quiet = false } = {}) {
    if (!token) return;
    if (!quiet) enter(container);
    // Pendant le jeu, un message ou une demande traitée ne doit pas effacer la partie en cours.
    if (screen === 'game') return quiet ? undefined : gameView(container);
    if (screen === 'map') return quiet ? undefined : mapView(container);
    if (screen === 'book') return quiet && (bkPending || menuOpen) ? undefined : bookView(container);
    if (screen === 'info') return quiet ? undefined : infoView(container);
    // Pendant la commande, un rafraîchissement viderait le panier.
    if (screen === 'shop') {
      if (quiet) return;
      await fetchProducts();
      return shopView(container, {
        code,
        token,
        products,
        hero,
        back: () => {
          screen = 'home';
          refresh(container);
        },
        onOrdered: (msg) => {
          screen = 'home';
          notice = msg;
          refresh(container);
        },
        onStayEnded: stayEnded,
      });
    }
    // Pendant l'enquête, un rafraîchissement effacerait les étoiles déjà choisies.
    if (screen === 'survey') return quiet ? undefined : surveyView(container);
    if (screen === 'chat') {
      if (!quiet) return chatView(container);
      if (await fetchMessages()) renderThread();
      return;
    }
    if (quiet && (selected || menuOpen)) return;
    return homeView(container);
  }

  function draw() {
    clearInterval(poll);
    document.documentElement.lang = guestLang() || 'en';
    const waves = h('div', { class: 'waves', 'aria-hidden': 'true' });
    renderAlert();
    if (choosing) {
      const chooser = langChooser();
      mount(waves, header(), alertSlot, chooser, footer());
      return enter(chooser);
    }
    if (!token) {
      return mount(
        waves,
        header(),
        alertSlot,
        h(
          'section',
          { class: 'g-shell' },
          hero(gt('welcome'), null),
          notice ? h('p', { class: 'g-notice' }, notice) : null,
          pinForm(),
          callCard(),
        ),
        footer(),
      );
    }
    const container = h('section', { class: 'g-shell' }, loading());
    mount(waves, header(), alertSlot, container, footer());
    refresh(container);

    // Temps réel : réponse du staff, demande traitée, ou départ du client.
    conn?.stop();
    conn = live(
      `r/${code}/live`,
      (ev) => {
        if (ev.type === 'stay_end') return stayEnded();
        if (ev.type === 'alert' || ev.type === 'crowd' || ev.type === 'connected') fetchAlert();
        if (['connected', 'message', 'request', 'booking', 'catalog'].includes(ev.type)) refresh(container, { quiet: true });
      },
      { guest: token },
    );
    // Sans temps réel (en local), rafraîchissement toutes les 15 secondes.
    poll = setInterval(() => !conn?.connected && refresh(container, { quiet: true }), 15000);
  }

  draw();
  // Sans temps réel (en local, ou avant le code séjour), l'annonce est relue toutes les 20 secondes.
  alertPoll = setInterval(() => !conn?.connected && fetchAlert(), 20000);
  return () => {
    clearInterval(poll);
    clearInterval(alertPoll);
    conn?.stop();
    document.body.classList.remove('guest-mode');
    document.documentElement.lang = staffLang;
  };
}
