import { h, fill, mount, formData, store } from '../dom.js';
import { pickTr } from '../chat.js';
import { t, errText, ago, lang } from '../i18n/staff.js';
import { kindLabel, alertTexts } from '../i18n/guest.js';
import { icon } from '../icons.js';
import { KIND_ICONS } from './room.js';
import { api, session } from '../api.js';
import { navigate } from '../main.js';
import { topBar, errorBox, showError, loading, parseRoomNumbers, formatDuration } from './common.js';
import { live } from '../live.js';
import { staffAlert, alertsEnabled } from '../alerts.js';
import { setPushHotel } from '../push.js';
import { drawInfo } from './hotel-info.js';
import { drawBookings } from './hotel-bookings.js';
import { drawMap } from './hotel-map.js';
import { drawLost } from './hotel-lost.js';
import { drawRepairs } from './hotel-repairs.js';
import { planBadges, importPanel } from './arrivals.js';
import { drawRequestStats } from './hotel-reqstats.js';
import { drawSurveyStats } from './hotel-survey.js';
import { crowdPanel, crowdSettings } from './crowd.js';
import { thumb, loadPhoto } from '../photos.js';
import { glossarySettings } from './glossary.js';
import { catalogSettings } from './catalog.js';
import { orderLines, yen } from './shop.js';
import { mapGrid, placeContent, placeName } from '../map.js';
import { can, JOBS, JOB_ICONS } from '../rights.js';
import { uses } from '../features.js';
import { enter, changes, leave, once } from '../motion.js';
import { featurePicker } from './features.js';
import { st } from '../i18n/setup.js';


export async function hotelPage(hotelId) {
  const isDirector = session.user?.role === 'director';
  let data;
  let filter = store('hotelops.filter') || 'all';
  let importing = false; // panneau d'import CSV des arrivées ouvert
  let tab = new URLSearchParams(location.search).get('tab') || 'rooms';
  let timer = null;
  let conn = null; // connexion temps réel, ouverte après le premier chargement
  let reloadBookings = null; // recharge l'onglet Réservations quand il est affiché
  let reloadLost = null; // recharge l'onglet Objets trouvés quand il est affiché
  let reloadRepairs = null; // recharge l'onglet Pannes quand il est affiché
  // Panne à signaler en ouvrant l'onglet 修理 : depuis une chambre (?room=) ou une demande « 不具合 ».
  const roomParam = new URLSearchParams(location.search).get('room');
  let repairStart = roomParam ? { roomId: roomParam } : null;
  let alertFormOpen = false; // formulaire d'annonce d'urgence ouvert
  const alertSlot = h('div', { class: 'alert-slot' }); // annonce en cours, ou bouton pour en envoyer une

  const body = h('section', { class: 'page' });
  const tabsNav = h('nav', { class: 'tabs' });
  const roomChanged = changes();
  const isNewRequest = changes();
  const newAlert = once();

  async function load() {
    try {
      data = await api(`hotels/${hotelId}`);
    } catch (e) {
      if (e.status === 401) return navigate(`/login?next=/h/${hotelId}`, true);
      fill(body, h('p', { class: 'error' }, errText(e)));
      return;
    }
    draw();
  }

  function setTab(next) {
    tab = next;
    history.replaceState(null, '', `/h/${hotelId}?tab=${next}`);
    enter(body);
    draw();
  }

  // Chaque onglet n'apparaît que si l'hôtel utilise la fonction (réglage du director)
  // et que la personne a le droit correspondant (voir rights.js).
  function renderTabs() {
    const me = data.me;
    const on = (f) => uses(data.hotel, f);
    const tabs = [
      ['rooms', t('tabRooms'), 'grid', true],
      ['requests', t('tabRequests'), 'inbox', can(me, 'requests')],
      ['info', t('tabInfo'), 'info', true],
      ['bookings', t('tabBookings'), 'clock', on('bookings') && can(me, 'front')],
      ['lost', t('tabLost'), 'box', on('lost') && can(me, 'clean')],
      // Une chambre encore hors service doit pouvoir être remise en service.
      ['repairs', t('tabRepairs'), 'wrench', (on('repairs') || data.rooms.some((r) => r.outOfService)) && can(me, 'clean')],
      ['map', t('tabMap'), 'map', on('map') && can(me, 'manage')],
      ['stats', t('tabStats'), 'chart', on('stats') && can(me, 'manage')],
      ['team', t('tabTeam'), 'users', isDirector],
      ['settings', t('tabSettings'), 'settings', isDirector],
    ].filter((x) => x[3]);
    // Un lien vers un onglet interdit (ou un métier qui vient de changer) ramène aux chambres.
    if (!tabs.some(([k]) => k === tab)) tab = 'rooms';
    fill(
      tabsNav,
      tabs.map(([k, label, ic]) =>
        h('button', { class: 'tab' + (tab === k ? ' active' : ''), onClick: () => setTab(k) }, icon(ic, 20), h('span', null, label)),
      ),
    );
    // Sur téléphone la barre défile : l'onglet choisi reste visible.
    requestAnimationFrame(() => {
      const el = tabsNav.querySelector('.active');
      if (el) tabsNav.scrollLeft = el.offsetLeft - (tabsNav.clientWidth - el.offsetWidth) / 2;
    });
  }

  function draw() {
    const me = data.me;
    renderTabs();
    mount(topBar(data.hotel.name, { back: isDirector ? '/' : null }), tabsNav, alertSlot, body);
    renderAlert();
    clearInterval(timer);
    reloadBookings = null;
    reloadLost = null;
    reloadRepairs = null;
    if (tab === 'rooms') drawRooms();
    else if (tab === 'requests') drawRequests();
    else if (tab === 'info') drawInfo(body, { hotelId, canEdit: can(me, 'manage'), isCurrent: () => tab === 'info' });
    else if (tab === 'bookings') {
      reloadBookings = drawBookings(body, { hotelId, canEdit: can(me, 'manage'), rooms: () => data.rooms, isCurrent: () => tab === 'bookings' });
      // Sans temps réel (en local), le planning se rafraîchit toutes les 20 secondes.
      timer = setInterval(() => !conn?.connected && reloadBookings?.(), 20000);
    }
    else if (tab === 'repairs') {
      reloadRepairs = drawRepairs(body, { hotelId, me, rooms: () => data.rooms, isCurrent: () => tab === 'repairs', start: repairStart });
      repairStart = null;
      timer = setInterval(() => !conn?.connected && reloadRepairs?.(), 30000);
    }
    else if (tab === 'lost') {
      reloadLost = drawLost(body, { hotelId, me, rooms: () => data.rooms, isCurrent: () => tab === 'lost' });
      timer = setInterval(() => !conn?.connected && reloadLost?.(), 30000);
    }
    else if (tab === 'map') {
      drawMap(body, {
        hotelId,
        getData: () => data,
        onSaved: (plan) => (data.hotel.plan = plan),
        isCurrent: () => tab === 'map',
      });
    } else if (tab === 'stats') drawStats();
    else if (tab === 'team') drawTeam();
    else drawSettings();
  }

  // --- Annonce d'urgence : bandeau rouge sur tous les onglets tant qu'elle est en cours ;
  // sinon, pour la réception, un bouton en haut de l'onglet Chambres. ---
  const KINDS = ['earthquake', 'fire', 'evacuate', 'outage', 'other'];
  const clock = (iso) => new Date(iso).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });

  function renderAlert() {
    fill(alertSlot, alertPanel());
  }

  function alertPanel() {
    const a = data.hotel.alert;
    const canSend = can(data.me, 'front');
    if (a) {
      const x = alertTexts(a, lang);
      const msg = h('p', { class: 'error', hidden: true });
      return h(
        'div',
        { class: 'alert-live' + (newAlert(a.id) ? ' new' : ''), role: 'alert' },
        icon('warning', 24),
        h(
          'div',
          { class: 'alert-live-main' },
          h('small', null, t('alertActive')),
          h('strong', null, x.title),
          x.extra ? h('p', { lang: x.extraLang }, x.extra) : null,
          h('small', null, `${a.by} · ${clock(a.at)}`),
          msg,
        ),
        canSend
          ? h(
              'button',
              {
                class: 'btn-small alert-end',
                onClick: async () => {
                  if (!confirm(t('alertEndConfirm'))) return;
                  try {
                    await api(`hotels/${hotelId}/alert`, { method: 'DELETE' });
                    data.hotel.alert = null;
                    renderAlert();
                  } catch (e) {
                    showError(msg, errText(e));
                  }
                },
              },
              t('alertEnd'),
            )
          : null,
      );
    }
    if (!canSend || tab !== 'rooms') return null;
    if (!alertFormOpen) {
      return h('button', { class: 'alert-open', onClick: () => ((alertFormOpen = true), renderAlert()) }, icon('warning', 18), t('alertSend'));
    }
    let kind = null;
    const msg = h('p', { class: 'error', hidden: true });
    const text = h('textarea', { name: 'text', rows: 2, maxlength: 400, placeholder: t('alertExtra') });
    const preview = h('p', { class: 'alert-preview' });
    const send = h('button', { class: 'btn-big btn-danger', type: 'submit', disabled: true }, icon('warning', 18), t('alertDo'));
    const kindNames = t('alertKinds').split('|');
    const chips = KINDS.map((k, i) =>
      h(
        'button',
        {
          type: 'button',
          class: 'alert-kind',
          'aria-pressed': 'false',
          onClick: (e) => {
            kind = k;
            chips.forEach((c) => c.setAttribute('aria-pressed', String(c === e.currentTarget)));
            // Aperçu de la consigne type, dans la langue du staff (le client la lit dans la sienne).
            preview.textContent = alertTexts({ kind: k }, lang).body;
            send.disabled = false;
          },
        },
        kindNames[i],
      ),
    );
    return h(
      'form',
      {
        class: 'card alert-form',
        onSubmit: async (e) => {
          e.preventDefault();
          if (!kind || !confirm(t('alertConfirm'))) return;
          send.disabled = true;
          try {
            const res = await api(`hotels/${hotelId}/alert`, { method: 'PUT', body: { kind, text: text.value } });
            data.hotel.alert = res.alert;
            alertFormOpen = false;
            renderAlert();
          } catch (err) {
            send.disabled = false;
            showError(msg, errText(err));
          }
        },
      },
      h('h2', null, icon('warning', 20), t('alertSend')),
      h('p', { class: 'alert-lead' }, t('alertSendLead')),
      h('div', { class: 'alert-kinds' }, chips),
      preview,
      text,
      msg,
      h(
        'div',
        { class: 'alert-actions' },
        h('button', { class: 'btn-big btn-neutral', type: 'button', onClick: () => ((alertFormOpen = false), renderAlert()) }, t('cancel')),
        send,
      ),
    );
  }

  // --- Chambres : grandes tuiles colorées selon l'état, groupées par étage (repliables) ---
  const foldKey = `hotelops.folded.${hotelId}`;
  const folded = new Set((() => {
    try {
      return JSON.parse(store(foldKey) || '[]');
    } catch {
      return [];
    }
  })());
  const floorLabel = (f) => (f === '' ? '—' : t('floorLabel').replace('{n}', f));
  // Étages dans l'ordre numérique (B1, 1, 2, 10…), chambres déjà triées par numéro.
  function floorsOf(rooms) {
    const map = new Map();
    for (const r of rooms) {
      const f = String(r.floor ?? '');
      if (!map.has(f)) map.set(f, []);
      map.get(f).push(r);
    }
    return [...map].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }));
  }
  // Vue « carte » des chambres : chaque chambre à sa place sur le plan de l'étage, colorée selon son état.
  let roomsView = store('hotelops.roomsView') || 'list';
  function roomsMap(rooms) {
    const byId = new Map(data.rooms.map((r) => [r.id, r]));
    const shown = new Set(rooms.map((r) => r.id));
    const onMap = new Set();
    const floors = data.hotel.plan.floors.map((f) =>
      h(
        'section',
        { class: 'map-floor' },
        h('h2', null, floorLabel(f.name)),
        mapGrid(
          f,
          (cell) => {
            if (!cell) return h('span', { class: 'map-cell empty' });
            if (cell.t === 'hall') return h('span', { class: 'map-cell hall' });
            if (cell.t !== 'room') return h('span', { class: 'map-cell place', title: placeName(cell, t, lang) }, placeContent(cell, lang));
            const r = byId.get(cell.r);
            if (!r) return h('span', { class: 'map-cell empty' });
            onMap.add(r.id);
            return h(
              'a',
              {
                href: `/r/${r.code}`,
                'data-link': true,
                class: `map-cell room status-${r.status}` + (r.inspection === 'pending' ? ' inspect-pending' : '') + (shown.has(r.id) ? '' : ' dim'),
                'aria-label': `${t('room')} ${r.number} · ${t(r.status)}${r.inspection === 'pending' ? ' · ' + t('inspectPending') : ''}${r.occupied ? ' · ' + t('occupied') : ''}`,
              },
              h('strong', null, r.number),
              r.occupied ? icon('user', 12) : null,
              r.chatUnread ? h('span', { class: 'map-dot' }, String(r.chatUnread)) : null,
            );
          },
          { label: floorLabel(f.name), size: 56 },
        ),
      ),
    );
    const missing = data.rooms.filter((r) => !onMap.has(r.id));
    return [floors, missing.length ? h('p', { class: 'hint' }, `${t('mapNotPlaced')} ${missing.map((r) => r.number).join(', ')}`) : null];
  }

  function drawRooms() {
    const counts = { all: data.rooms.length, todo: 0, cleaning: 0, done: 0, inspect: 0, oos: 0 };
    data.rooms.forEach((r) => {
      counts[r.status]++;
      if (r.inspection === 'pending') counts.inspect++;
      if (r.outOfService) counts.oos++;
    });
    // Filtre « à contrôler » seulement quand le contrôle est activé (ou qu'il reste des chambres à contrôler).
    const withInspect = data.hotel.inspection || counts.inspect > 0;
    if (filter === 'inspect' && !withInspect) filter = 'all';
    // Arrivées / départs du jour (import CSV) : un résumé cliquable qui filtre les chambres.
    const arriving = data.rooms.filter((r) => r.plan?.arrive);
    const departing = data.rooms.filter((r) => r.plan?.depart);
    const withPlan = arriving.length || departing.length;
    if ((filter === 'arrive' || filter === 'depart') && !withPlan) filter = 'all';
    if (filter === 'oos' && !counts.oos) filter = 'all';
    const rooms = data.rooms.filter((r) =>
      filter === 'all' ? true
      : filter === 'inspect' ? r.inspection === 'pending'
      : filter === 'arrive' ? r.plan?.arrive
      : filter === 'depart' ? r.plan?.depart
      : filter === 'oos' ? r.outOfService
      : r.status === filter,
    );
    const setFilter = (f) => {
      filter = filter === f ? 'all' : f;
      store('hotelops.filter', filter);
      drawRooms();
    };
    const guests = arriving.reduce((n, r) => n + (r.plan.arrive.guests || 0), 0);
    const planBar =
      withPlan || counts.oos || (can(data.me, 'front') && uses(data.hotel, 'arrivals'))
        ? h(
            'div',
            { class: 'plan-bar' },
            withPlan ? h('strong', null, t('planTodayShort')) : null,
            withPlan
              ? h(
                  'button',
                  { class: 'plan-chip arrive' + (filter === 'arrive' ? ' active' : ''), 'aria-pressed': String(filter === 'arrive'), onClick: () => setFilter('arrive') },
                  icon('bell', 16),
                  `${t('planArrivals')} ${arriving.length}${guests ? ` · ${t('planGuests').replace('{n}', guests)}` : ''}`,
                )
              : null,
            withPlan
              ? h(
                  'button',
                  { class: 'plan-chip depart' + (filter === 'depart' ? ' active' : ''), 'aria-pressed': String(filter === 'depart'), onClick: () => setFilter('depart') },
                  icon('door', 16),
                  `${t('planDepartures')} ${departing.length}`,
                )
              : null,
            counts.oos
              ? h(
                  'button',
                  { class: 'plan-chip oos' + (filter === 'oos' ? ' active' : ''), 'aria-pressed': String(filter === 'oos'), onClick: () => setFilter('oos') },
                  icon('wrench', 16),
                  `${t('outOfService')} ${counts.oos}`,
                )
              : null,
            can(data.me, 'front') && uses(data.hotel, 'arrivals') && !importing
              ? h('button', { class: 'btn-small btn-neutral plan-import', onClick: () => ((importing = true), drawRooms()) }, icon('plus', 16), t('importButton'))
              : null,
          )
        : null;
    fill(body, 
      importing
        ? importPanel(hotelId, async (done) => {
            importing = false;
            if (done) data = await api(`hotels/${hotelId}`).catch(() => data);
            drawRooms();
          })
        : null,
      planBar,
      crowdPanel(data, hotelId, drawRooms),
      h(
        'div',
        { class: 'filters' + (withInspect ? ' five' : '') },
        ['all', 'todo', 'cleaning', 'done', ...(withInspect ? ['inspect'] : [])].map((f) =>
          h(
            'button',
            {
              class: `filter status-${f}` + (filter === f ? ' active' : ''),
              onClick: () => {
                filter = f;
                store('hotelops.filter', f);
                drawRooms();
              },
            },
            `${f === 'inspect' ? t('inspectPending') : t(f)} (${counts[f]})`,
          ),
        ),
      ),
      data.hotel.plan?.floors?.length
        ? h(
            'div',
            { class: 'view-switch', role: 'group' },
            [['list', t('viewList'), 'grid'], ['map', t('viewMap'), 'map']].map(([v, label, ic]) =>
              h(
                'button',
                {
                  class: 'filter' + (roomsView === v ? ' active' : ''),
                  'aria-pressed': String(roomsView === v),
                  onClick: () => {
                    roomsView = v;
                    store('hotelops.roomsView', v);
                    drawRooms();
                  },
                },
                icon(ic, 18),
                label,
              ),
            ),
          )
        : null,
      roomsView === 'map' && data.hotel.plan?.floors?.length
        ? roomsMap(rooms)
        : rooms.length
        ? floorsOf(rooms).map(([floor, list]) => {
            const open = !folded.has(floor);
            const todo = list.filter((r) => r.status !== 'done').length;
            const unread = list.reduce((n, r) => n + (r.chatUnread || 0), 0);
            const many = floorsOf(rooms).length > 1;
            const grid = h('div', { class: 'room-grid', hidden: many && !open }, list.map((r) =>
              h(
                'a',
                { href: `/r/${r.code}`, 'data-link': true, class: `room-tile status-${r.status}` + (r.inspection === 'pending' ? ' inspect-pending' : '') + (r.outOfService ? ' oos' : '') + (roomChanged(r.id, `${r.status}${r.inspection}${r.occupied}${r.outOfService}`) ? ' changed' : '') },
                h('span', { class: 'room-number' }, r.number),
                r.outOfService ? h('span', { class: 'room-oos' }, icon('wrench', 16), t('outOfService')) : null,
                // Arrivée prévue dans une chambre hors service : il faut changer le client de chambre.
                r.outOfService && r.plan?.arrive ? h('span', { class: 'room-oos-warn' }, icon('warning', 14), t('oosArrival')) : null,
                h('span', { class: 'room-state' }, icon(r.status, 20), t(r.status)),
                r.inspection === 'pending' ? h('span', { class: 'room-inspect' }, icon('clock', 16), t('inspectPending')) : null,
                r.inspection === 'ok' ? h('span', { class: 'room-inspect ok' }, icon('check', 16), t('inspected')) : null,
                r.redoNote ? h('span', { class: 'room-inspect redo' }, icon('undo', 16), t('inspectRedo')) : null,
                r.occupied ? h('span', { class: 'room-badge' }, icon('user', 16), t('occupied')) : null,
                planBadges(r.plan, r.status),
                r.chatUnread ? h('span', { class: 'room-chat-badge', title: t('newMessages') }, icon('chat', 16), String(r.chatUnread)) : null,
                h('span', { class: 'room-meta' }, ago(r.lastCleanedAt)),
              ),
            ));
            if (!many) return grid;
            return h(
              'section',
              { class: 'floor' },
              h(
                'button',
                {
                  class: 'floor-head',
                  'aria-expanded': String(open),
                  onClick: () => {
                    if (folded.has(floor)) folded.delete(floor);
                    else folded.add(floor);
                    store(foldKey, JSON.stringify([...folded]));
                    drawRooms();
                  },
                },
                icon(open ? 'down' : 'next', 22),
                h('span', { class: 'floor-name' }, floorLabel(floor)),
                h('span', { class: 'floor-count' }, `${list.length - todo}/${list.length}`),
                unread ? h('span', { class: 'room-chat-badge static' }, icon('chat', 16), String(unread)) : null,
              ),
              grid,
            );
          })
        : isDirector && !data.rooms.length
        ? h(
            'div',
            { class: 'card stack center' },
            h('p', null, st('resumeHelp')),
            h('a', { class: 'btn-big btn-primary', href: `/h/${hotelId}/setup`, 'data-link': true }, st('resume'), icon('next', 20)),
          )
        : h('p', { class: 'empty' }, t('noRooms')),
    );
    timer = setInterval(() => !conn?.connected && refreshRooms(), 20000);
  }

  async function refreshRooms() {
    try {
      data = await api(`hotels/${hotelId}`);
      renderAlert();
      if (tab === 'rooms') drawRooms();
    } catch {
      /* on réessaiera au prochain tour */
    }
  }

  // --- Demandes des clients ---
  async function drawRequests() {
    // Un rafraîchissement garde la liste à l'écran jusqu'à l'arrivée de la nouvelle.
    if (!body.querySelector('.requests-title')) fill(body, loading());
    let requests = [];
    try {
      ({ requests } = await api(`hotels/${hotelId}/requests`));
    } catch (e) {
      fill(body, h('p', { class: 'error' }, errText(e)));
      return;
    }
    if (tab !== 'requests') return;
    isNewRequest('');
    const open = requests.filter((r) => r.status === 'open');
    const done = requests.filter((r) => r.status !== 'open').slice(0, 20);
    const item = (r) =>
      h(
        'li',
        { class: 'request ' + r.status + (isNewRequest(r.id) ? ' new' : '') },
        h(
          'div',
          { class: 'request-main' },
          h('strong', { class: 'request-room' }, `${t('room')} ${r.roomNumber}`),
          h('span', { class: 'request-kind' }, icon(KIND_ICONS[r.kind] || 'chat', 18), kindLabel(r.kind, lang)),
          // Commande du catalogue : lignes et total, à apporter puis à encaisser au départ (note de la chambre).
          r.items ? orderLines(r.items, 'order-lines') : null,
          r.items ? h('strong', { class: 'order-total' }, `${t('orderTotal')} ${yen(r.total)}${r.status === 'cancelled' ? ` · ${t('orderCancelled')}` : ''}`) : null,
          r.text ? requestText(r) : null,
          r.hasPhoto ? thumb(() => loadPhoto(`hotels/${hotelId}/requests/${r.id}/photo`, { 'x-hotel-token': session.token || '' }), { alt: kindLabel(r.kind, lang), cls: 'request-photo' }) : null,
          h('small', null, ago(r.at), r.doneBy ? ` · ${r.doneBy}` : ''),
          // Un « 不具合 » signalé par un client devient une panne suivie, d'un bouton.
          r.kind === 'problem' && can(data.me, 'clean')
            ? h(
                'button',
                {
                  class: 'btn-small btn-neutral request-repair',
                  onClick: () => {
                    repairStart = { roomId: r.roomId, text: pickTr(r.tr, r.lang, lang)?.[0] || r.text || '', requestId: r.id };
                    setTab('repairs');
                  },
                },
                icon('wrench', 16),
                t('repairFromRequestBtn'),
              )
            : null,
          r.kind === 'order' && r.status !== 'cancelled' && can(data.me, 'front')
            ? h(
                'button',
                {
                  class: 'btn-small btn-neutral',
                  onClick: async () => {
                    if (!confirm(t('orderCancelConfirm'))) return;
                    await api(`hotels/${hotelId}/requests/${r.id}`, { method: 'PATCH', body: { status: 'cancelled' } });
                    drawRequests();
                  },
                },
                icon('close', 16),
                t('orderCancel'),
              )
            : null,
        ),
        r.status === 'open'
          ? h(
              'button',
              {
                class: 'btn-big btn-success',
                onClick: async (e) => {
                  const row = e.currentTarget.closest('li');
                  e.currentTarget.disabled = true;
                  await api(`hotels/${hotelId}/requests/${r.id}`, { method: 'PATCH', body: { status: 'done' } });
                  await leave(row);
                  drawRequests();
                },
              },
              icon('check'),
              t('requestDone'),
            )
          : null,
      );
    // Chambres avec des messages non lus : un appui ouvre la chambre et son chat.
    const unread = data.rooms.filter((r) => r.chatUnread);
    fill(body, 
      unread.length ? h('h2', { class: 'with-icon' }, icon('chat', 22), t('newMessages')) : null,
      unread.length
        ? h(
            'div',
            { class: 'chat-links' },
            unread.map((r) =>
              h('a', { href: `/r/${r.code}`, 'data-link': true, class: 'btn-big btn-primary' }, `${t('room')} ${r.number}`, h('span', { class: 'count' }, String(r.chatUnread))),
            ),
          )
        : null,
      h('h2', { class: 'requests-title' }, `${t('openRequests')} (${open.length})`),
      open.length ? h('ul', { class: 'requests' }, open.map(item)) : h('p', { class: 'empty' }, t('noRequests')),
      done.length ? h('h2', null, t('doneRequests')) : null,
      done.length ? h('ul', { class: 'requests' }, done.map(item)) : null,
    );
    clearInterval(timer);
    timer = setInterval(() => tab === 'requests' && !conn?.connected && drawRequests(), 15000);
  }

  // Texte libre d'une demande, traduit dans la langue du staff, avec le texte d'origine en dessous.
  function requestText(r) {
    const translated = pickTr(r.tr, r.lang, lang)?.[0];
    return h(
      'p',
      { class: 'request-text' },
      translated || r.text,
      translated ? h('small', { class: 'request-original', lang: r.lang }, `${t('showOriginal')} (${r.lang}) : ${r.text}`) : r.lang ? h('small', null, ` (${r.lang})`) : null,
    );
  }

  // --- Statistiques de ménage (director) ---
  let statsDays = 30;
  // Ménage, demandes ou enquête. Une notification « note basse » ouvre directement l'enquête (?stats=survey).
  const STATS_VIEWS = ['cleaning', 'requests', 'survey'];
  const askedView = new URLSearchParams(location.search).get('stats');
  let statsView = STATS_VIEWS.includes(askedView) ? askedView : STATS_VIEWS.includes(store('hotelops.statsView')) ? store('hotelops.statsView') : 'cleaning';

  // En-tête commun aux deux tableaux : ménage / demandes, puis la période.
  function statsHeader() {
    const seg = (cls, items, current, set) =>
      h(
        'div',
        { class: 'segmented ' + cls },
        items.map(([k, label]) =>
          h('button', { class: k === current ? 'active' : '', 'aria-pressed': String(k === current), onClick: () => (set(k), drawStats()) }, label),
        ),
      );
    return [
      seg('stats-view', [['cleaning', t('statsCleaning')], ['requests', t('statsRequests')], ['survey', t('statsSurvey')]], statsView, (k) => {
        statsView = k;
        store('hotelops.statsView', k);
      }),
      seg('period', [7, 30, 90].map((n) => [n, `${n}${t('daysSuffix')}`]), statsDays, (n) => (statsDays = n)),
    ];
  }
  async function drawStats() {
    if (statsView === 'survey') return drawSurveyStats(body, { hotelId, days: statsDays, header: statsHeader(), isCurrent: () => tab === 'stats' && statsView === 'survey' });
    if (statsView === 'requests') return drawRequestStats(body, { hotelId, days: statsDays, header: statsHeader(), isCurrent: () => tab === 'stats' && statsView === 'requests' });
    fill(body, loading());
    let st;
    try {
      st = await api(`hotels/${hotelId}/stats?days=${statsDays}`);
    } catch (e) {
      fill(body, h('p', { class: 'error' }, errText(e)));
      return;
    }
    if (tab !== 'stats') return;
    const dur = (sec) => (sec == null ? '—' : formatDuration(sec));
    const max = Math.max(1, ...st.byDay.map((d) => d.count));
    const dayLabel = (iso) => {
      const [, m, d] = iso.split('-');
      return lang === 'en' ? `${m}/${d}` : lang === 'ja' ? `${Number(m)}/${Number(d)}` : `${d}/${m}`;
    };
    fill(
      body,
      statsHeader(),
      h(
        'div',
        { class: 'stat-cards' },
        h('div', { class: 'card stat' }, h('span', { class: 'stat-value' }, String(st.total)), h('span', null, t('roomsDone'))),
        h('div', { class: 'card stat' }, h('span', { class: 'stat-value' }, dur(st.avgSec)), h('span', null, `${t('avgTime')} (${t('timedOf').replace('{n}', st.timedCount)})`)),
      ),
      !data.hotel.timingMode ? h('p', { class: 'hint with-icon' }, icon('clock', 18), t('timingHint')) : null,
      st.total === 0 ? h('p', { class: 'empty' }, t('noStats')) : null,
      st.total
        ? h(
            'section',
            { class: 'card stack' },
            h('h2', null, t('perDay')),
            h(
              'div',
              { class: 'bars', role: 'img', 'aria-label': st.byDay.map((d) => `${d.date}: ${d.count}`).join(', ') },
              st.byDay.map((d) =>
                h(
                  'div',
                  { class: 'bar', title: `${d.date} : ${d.count}` },
                  h('span', { class: 'bar-fill', style: `height:${(d.count / max) * 100}%` }),
                ),
              ),
            ),
            h('div', { class: 'bars-axis' }, h('small', null, dayLabel(st.byDay[0].date)), h('small', null, `max ${max}`), h('small', null, dayLabel(st.byDay[st.byDay.length - 1].date))),
          )
        : null,
      st.byStaff.length
        ? h(
            'section',
            { class: 'card stack' },
            h('h2', null, t('perStaff')),
            h(
              'table',
              { class: 'stats-table' },
              h('thead', null, h('tr', null, h('th', null, t('colStaff')), h('th', null, t('roomsDone')), h('th', null, t('avgTime')), h('th', null, t('difficulty')))),
              h(
                'tbody',
                null,
                st.byStaff.map((p) =>
                  h(
                    'tr',
                    null,
                    h('td', null, p.name),
                    h('td', { class: 'num' }, String(p.count)),
                    h('td', { class: 'num' }, dur(p.avgSec)),
                    h(
                      'td',
                      { class: 'diffs' },
                      ['easy', 'normal', 'hard'].map((d) =>
                        p[d] ? h('span', { class: `diff-pill diff-${d}`, title: t(d) }, icon(d, 14), String(p[d])) : null,
                      ),
                    ),
                  ),
                ),
              ),
            ),
          )
        : null,
      st.byRoom.some((r) => r.avgSec != null)
        ? h(
            'section',
            { class: 'card stack' },
            h('h2', null, t('perRoom')),
            h(
              'table',
              { class: 'stats-table' },
              h('thead', null, h('tr', null, h('th', null, t('room')), h('th', null, t('roomsDone')), h('th', null, t('avgTime')), h('th', null, t('hardCount')))),
              h(
                'tbody',
                null,
                st.byRoom
                  .filter((r) => r.avgSec != null)
                  .slice(0, 30)
                  .map((r) => h('tr', null, h('td', null, r.number), h('td', { class: 'num' }, String(r.count)), h('td', { class: 'num' }, dur(r.avgSec)), h('td', { class: 'num' }, String(r.hard)))),
              ),
            ),
          )
        : null,
    );
  }

  // --- Équipe (director) ---
  // Choix du métier à la création d'un compte : une carte par métier, avec ce qu'il permet.
  function jobPicker(selected) {
    return h(
      'fieldset',
      { class: 'job-picker' },
      h('legend', null, t('job')),
      Object.keys(JOBS).map((j) =>
        h(
          'label',
          { class: 'job-option' },
          h('input', { type: 'radio', name: 'job', value: j, checked: j === selected }),
          h('span', { class: 'job-title with-icon' }, icon(JOB_ICONS[j], 20), t('job_' + j)),
          h('small', null, t('jobHint_' + j)),
        ),
      ),
    );
  }

  function drawTeam() {
    const err = errorBox();
    const form = h(
      'form',
      {
        class: 'card stack',
        onSubmit: async (e) => {
          e.preventDefault();
          try {
            await api(`hotels/${hotelId}/staff`, { method: 'POST', body: formData(form) });
            await load();
          } catch (ex) {
            showError(err, errText(ex));
          }
        },
      },
      h('h2', null, t('addStaff')),
      h('label', null, t('name'), h('input', { name: 'name', required: true })),
      h('label', null, t('username'), h('input', { name: 'username', autocapitalize: 'none', required: true })),
      h('label', null, t('password'), h('input', { name: 'password', type: 'text', minlength: 6, required: true })),
      jobPicker('front'),
      err,
      h('button', { class: 'btn-big btn-primary', type: 'submit' }, icon('plus'), t('create')),
    );
    fill(body,
      h('p', { class: 'hint with-icon' }, icon('badge', 18), t('jobsLead')),
      h(
        'ul',
        { class: 'list' },
        data.staff.map((s) => {
          const row = h('li', { class: 'list-item-col' });
          const pwErr = errorBox();
          const pwForm = h(
            'form',
            {
              class: 'inline-form',
              hidden: true,
              onSubmit: async (e) => {
                e.preventDefault();
                try {
                  await api(`hotels/${hotelId}/staff/${s.username}`, { method: 'PATCH', body: formData(pwForm) });
                  pwForm.hidden = true;
                  showError(pwErr, '');
                  pwOk.hidden = false;
                } catch (ex) {
                  showError(pwErr, errText(ex));
                }
              },
            },
            h('input', { name: 'password', type: 'text', minlength: 6, required: true, autocomplete: 'off', 'aria-label': t('newPassword'), placeholder: t('newPassword') }),
            h('button', { class: 'btn-small btn-primary', type: 'submit' }, icon('check', 18), t('save')),
          );
          const pwOk = h('p', { class: 'ok', hidden: true }, t('passwordChanged'));
          fill(
            row,
            h(
              'div',
              { class: 'list-row' },
              h('span', { class: 'with-icon' }, icon(JOB_ICONS[s.job] || 'user', 20), h('strong', null, s.name), ` (${s.username})`),
              h(
                'select',
                {
                  class: 'job-select',
                  'aria-label': `${t('job')} : ${s.name}`,
                  onChange: async (e) => {
                    try {
                      await api(`hotels/${hotelId}/staff/${s.username}`, { method: 'PATCH', body: { job: e.target.value } });
                      s.job = e.target.value;
                      showError(pwErr, '');
                      draw();
                    } catch (ex) {
                      e.target.value = s.job;
                      showError(pwErr, errText(ex));
                    }
                  },
                },
                Object.keys(JOBS).map((j) => h('option', { value: j, selected: s.job === j }, t('job_' + j))),
              ),
              h(
                'div',
                { class: 'row-actions' },
                h(
                  'button',
                  {
                    class: 'btn-small btn-neutral',
                    onClick: () => {
                      pwForm.hidden = !pwForm.hidden;
                      pwOk.hidden = true;
                      if (!pwForm.hidden) pwForm.querySelector('input').focus();
                    },
                  },
                  icon('key', 18),
                  t('resetPassword'),
                ),
                h(
                  'button',
                  {
                    class: 'btn-small btn-danger',
                    onClick: async () => {
                      if (!confirm(`${t('confirmDelete')} ${s.name}`)) return;
                      await api(`hotels/${hotelId}/staff/${s.username}`, { method: 'DELETE' });
                      load();
                    },
                  },
                  icon('trash', 18),
                  t('delete'),
                ),
              ),
            ),
            pwForm,
            pwErr,
            pwOk,
          );
          return row;
        }),
      ),
      form,
    );
  }

  // --- Réglages (director) ---
  function drawSettings() {
    const err = errorBox();
    const msg = h('p', { class: 'ok rooms-ok', hidden: true });
    const roomForm = h(
      'form',
      {
        class: 'card stack',
        onSubmit: async (e) => {
          e.preventDefault();
          const { numbers, floor } = formData(roomForm);
          try {
            const { created } = await api(`hotels/${hotelId}/rooms`, {
              method: 'POST',
              body: { numbers: parseRoomNumbers(numbers), floor },
            });
            await load();
            setTab('settings');
            const m = document.querySelector('.rooms-ok');
            if (m) {
              m.textContent = `${created.length} ${t('added')}`;
              m.hidden = false;
            }
          } catch (ex) {
            showError(err, errText(ex));
          }
        },
      },
      h('h2', null, t('addRooms')),
      h('label', null, t('roomNumbers'), h('input', { name: 'numbers', required: true, inputmode: 'numeric' })),
      h('label', null, t('floor'), h('input', { name: 'floor' })),
      err,
      msg,
      h('button', { class: 'btn-big btn-primary', type: 'submit' }, icon('plus'), t('create')),
    );

    // Langues du staff en plus (vietnamien, indonésien) : les messages des clients sont aussi traduits
    // dans ces langues. Désactivé par défaut, car chaque langue augmente le coût de traduction.
    const EXTRA_LANGS = [['vi', 'Tiếng Việt'], ['id', 'Bahasa Indonesia']];
    const staffLangs = h(
      'div',
      { class: 'card stack' },
      h('h2', null, t('staffLangs')),
      h('p', null, t('staffLangsHelp')),
      ...EXTRA_LANGS.map(([code, name]) => {
        const on = (data.hotel.staffLangs || []).includes(code);
        return h(
          'button',
          {
            class: 'btn-big ' + (on ? 'btn-success' : 'btn-neutral'),
            'aria-pressed': String(on),
            onClick: async () => {
              const list = on ? data.hotel.staffLangs.filter((l) => l !== code) : [...(data.hotel.staffLangs || []), code];
              const { hotel } = await api(`hotels/${hotelId}`, { method: 'PATCH', body: { staffLangs: list } });
              data.hotel = hotel;
              drawSettings();
            },
          },
          icon('globe'),
          h('span', { lang: code }, name),
          ` · ${on ? t('on') : t('off')}`,
        );
      }),
    );

    // Réponses de l'IA dans le chat (voir api/src/lib/ai.js). Désactivé par défaut.
    const ai = data.hotel.ai || { mode: 'off', afterMin: 5, nightFrom: '22:00', nightTo: '07:00', available: false };
    const aiErr = errorBox();
    const aiOk = h('p', { class: 'ok', hidden: true }, t('saved'));
    const saveAi = async (patch) => {
      aiErr.hidden = true;
      aiOk.hidden = true;
      try {
        const { hotel } = await api(`hotels/${hotelId}`, { method: 'PATCH', body: { ai: patch } });
        data.hotel = hotel;
        drawSettings();
      } catch (ex) {
        showError(aiErr, errText(ex));
      }
    };
    const aiCard = h(
      'div',
      { class: 'card stack' },
      h('h2', { class: 'with-icon' }, icon('sparkle', 22), t('aiTitle')),
      h('p', null, t('aiHelp')),
      ai.available ? null : h('p', { class: 'error' }, t('aiUnavailable')),
      h(
        'div',
        { class: 'segmented', role: 'radiogroup', 'aria-label': t('aiTitle') },
        ['off', 'draft', 'auto'].map((m) =>
          h('button', { type: 'button', role: 'radio', 'aria-checked': String(ai.mode === m), class: ai.mode === m ? 'active' : '', disabled: !ai.available && m !== 'off', onClick: () => saveAi({ mode: m }) }, t('aiMode_' + m)),
        ),
      ),
      h('p', { class: 'hint' }, t('aiModeHelp_' + ai.mode)),
      ai.mode === 'auto'
        ? h(
            'div',
            { class: 'stack-tight' },
            h(
              'label',
              { class: 'ai-delay' },
              t('aiAfter'),
              h('select', { onChange: (e) => saveAi({ afterMin: Number(e.target.value) }) }, [3, 5, 10, 15].map((n) => h('option', { value: n, selected: n === ai.afterMin }, t('aiMinutes').replace('{n}', n)))),
            ),
            h(
              'div',
              { class: 'time-range' },
              h('label', null, t('aiNightFrom'), h('input', { type: 'time', value: ai.nightFrom, onChange: (e) => saveAi({ nightFrom: e.target.value }) })),
              h('label', null, t('aiNightTo'), h('input', { type: 'time', value: ai.nightTo, onChange: (e) => saveAi({ nightTo: e.target.value }) })),
            ),
            h('p', { class: 'hint' }, t('aiNightHelp')),
          )
        : null,
      h('p', { class: 'hint with-icon' }, icon('info', 16), t('aiPrivacy')),
      aiErr,
      aiOk,
    );

    // Téléphone de la réception : le client voit un bouton d'appel et le numéro interne.
    const phoneErr = errorBox();
    const phoneOk = h('p', { class: 'ok', hidden: true }, t('saved'));
    const phoneForm = h(
      'form',
      {
        class: 'card stack',
        onSubmit: async (e) => {
          e.preventDefault();
          const { phone, extension } = formData(phoneForm);
          phoneErr.hidden = true;
          phoneOk.hidden = true;
          try {
            const { hotel } = await api(`hotels/${hotelId}`, { method: 'PATCH', body: { phone, extension } });
            data.hotel = hotel;
            phoneOk.hidden = false;
          } catch (ex) {
            showError(phoneErr, errText(ex));
          }
        },
      },
      h('h2', null, t('frontPhone')),
      h('p', null, t('frontPhoneHelp')),
      h('label', null, t('phoneNumber'), h('input', { name: 'phone', type: 'tel', inputmode: 'tel', autocomplete: 'off', maxlength: 24, placeholder: t('phonePlaceholder'), value: data.hotel.phone || '' })),
      h('label', null, t('phoneExtension'), h('input', { name: 'extension', inputmode: 'tel', autocomplete: 'off', maxlength: 8, placeholder: t('extensionPlaceholder'), value: data.hotel.extension || '' })),
      phoneErr,
      phoneOk,
      h('button', { class: 'btn-big btn-primary', type: 'submit' }, icon('phone'), t('save')),
    );

    const extraCards = () => [
      uses(data.hotel, 'crowd') ? crowdSettings(data, hotelId, drawSettings) : null,
      uses(data.hotel, 'ai') ? aiCard : null,
      uses(data.hotel, 'shop') ? catalogSettings(hotelId) : null,
    ];
    const extra = h('div', { class: 'stack extra' });
    fill(extra, extraCards());

    fill(body,
      h('a', { href: `/h/${hotelId}/qr`, 'data-link': true, class: 'btn-big btn-tile' }, icon('printer'), t('printQr')),
      // Les réglages d'une fonction éteinte disparaissent avec elle.
      featurePicker(data.hotel, (hotel) => {
        data.hotel = hotel;
        renderTabs();
        fill(extra, extraCards());
      }),
      phoneForm,
      extra,
      glossarySettings(data, hotelId),
      staffLangs,
      roomForm,
      data.rooms.length ? h('h2', null, t('roomsList')) : null,
      h(
        'ul',
        { class: 'list' },
        data.rooms.map((r) => {
          const row = h('li', { class: 'list-item-col' });
          const editErr = errorBox();
          const editForm = h(
            'form',
            {
              class: 'inline-form',
              hidden: true,
              onSubmit: async (e) => {
                e.preventDefault();
                try {
                  await api(`hotels/${hotelId}/rooms/${r.id}`, { method: 'PATCH', body: formData(editForm) });
                  await load();
                  setTab('settings');
                } catch (ex) {
                  showError(editErr, errText(ex));
                }
              },
            },
            h('label', null, t('number'), h('input', { name: 'number', value: r.number, required: true, maxlength: 10 })),
            h('label', null, t('floor'), h('input', { name: 'floor', value: r.floor ?? '', maxlength: 10 })),
            h('button', { class: 'btn-small btn-primary', type: 'submit' }, icon('check', 18), t('save')),
          );
          fill(
            row,
            h(
              'div',
              { class: 'list-row' },
              h('span', null, h('strong', null, r.number), r.floor ? ` · ${r.floor}F` : '', h('small', { class: 'mono' }, ` ${r.code}`)),
              h(
                'div',
                { class: 'row-actions' },
                h('a', { href: `/h/${hotelId}/qr?room=${r.id}`, 'data-link': true, class: 'btn-small btn-neutral', 'aria-label': `QR ${r.number}`, title: t('printQr') }, icon('qr', 18)),
                h(
                  'button',
                  {
                    class: 'btn-small btn-neutral',
                    'aria-label': `${t('edit')} ${r.number}`,
                    onClick: () => {
                      editForm.hidden = !editForm.hidden;
                    },
                  },
                  icon('pencil', 18),
                  t('edit'),
                ),
                h(
                  'button',
                  {
                    class: 'btn-small btn-danger',
                    'aria-label': `${t('delete')} ${r.number}`,
                    onClick: async () => {
                      if (!confirm(`${t('confirmDelete')} ${r.number}`)) return;
                      await api(`hotels/${hotelId}/rooms/${r.id}`, { method: 'DELETE' });
                      await load();
                      setTab('settings');
                    },
                  },
                  icon('trash', 18),
                ),
              ),
            ),
            editForm,
            editErr,
          );
          return row;
        }),
      ),
    );
  }

  mount(topBar('…'), loading());
  setPushHotel(hotelId, alertsEnabled());
  await load();

  // Temps réel : nouvelle demande, nouveau message ou chambre modifiée → on recharge l'onglet affiché.
  let pending = null;
  conn = live(`hotels/${hotelId}/live`, (ev) => {
    if (!data) return;
    if (ev.type === 'lost') {
      if (tab === 'lost') reloadLost?.();
      return;
    }
    if (ev.type === 'repair') {
      if (tab === 'repairs') reloadRepairs?.();
      return;
    }
    if (ev.type === 'alert') {
      api(`hotels/${hotelId}`).then((d) => ((data = d), renderAlert())).catch(() => {});
      return;
    }
    // Affluence changée par un collègue : seul l'onglet 客室 l'affiche.
    if (ev.type === 'crowd') {
      api(`hotels/${hotelId}`).then((d) => ((data = d), tab === 'rooms' && !importing && drawRooms())).catch(() => {});
      return;
    }
    staffAlert(ev, (roomId) => data.rooms.find((r) => r.id === roomId)?.code, { chat: can(data.me, 'front') });
    clearTimeout(pending); // plusieurs signaux d'affilée : un seul rechargement
    pending = setTimeout(async () => {
      if (tab === 'bookings') {
        // Une chambre qui change (arrivée, départ) compte aussi : la liste des chambres occupées change.
        if (ev.type === 'room') data = await api(`hotels/${hotelId}`).catch(() => data);
        if (ev.type === 'booking' || ev.type === 'room') reloadBookings?.();
      } else if (tab === 'rooms' || tab === 'requests') {
        try {
          data = await api(`hotels/${hotelId}`);
        } catch {
          return;
        }
        if (tab === 'rooms') drawRooms();
        else drawRequests();
      }
    }, 300);
  });

  return () => {
    clearInterval(timer);
    clearTimeout(pending);
    conn.stop();
  };
}
