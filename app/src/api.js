import { store } from './dom.js';

const TOKEN = 'hotelops.token';
const USER = 'hotelops.user';

// Session de la démo : gardée dans l'onglet, elle passe avant celle du navigateur (localStorage).
const tabStore = (key, value) => {
  try {
    if (value === undefined) return sessionStorage.getItem(key);
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch {
    return null;
  }
};

export const session = {
  get token() {
    return tabStore(TOKEN) || store(TOKEN);
  },
  get user() {
    try {
      return JSON.parse((tabStore(TOKEN) ? tabStore(USER) : store(USER)) || 'null');
    } catch {
      return null;
    }
  },
  save({ token, user }) {
    store(TOKEN, token);
    store(USER, JSON.stringify(user));
  },
  saveTab({ token, user }) {
    tabStore(TOKEN, token);
    tabStore(USER, JSON.stringify(user));
  },
  // Dans une démo, seule la session de l'onglet se termine.
  clear() {
    const from = tabStore(TOKEN) ? tabStore : store;
    from(TOKEN, null);
    from(USER, null);
  },
};

export const guestToken = {
  get: (code) => store('hotelops.guest.' + code),
  set: (code, t) => store('hotelops.guest.' + code, t),
  clear: (code) => store('hotelops.guest.' + code, null),
};

// « ?guest » : un membre du staff connecté voit la page de la chambre comme un client.
const asGuest = () => new URLSearchParams(location.search).has('guest');

export async function api(path, { method = 'GET', body, guest } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (session.token && !asGuest()) headers['x-hotel-token'] = session.token;
  if (guest) headers['x-guest-token'] = guest;
  const res = await fetch('/api/' + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && data.error === 'not_logged_in') session.clear();
    const err = new Error(data.error || 'server_error');
    err.status = res.status;
    err.code = data.error || 'server_error';
    err.data = data; // détails éventuels (ex. colonnes manquantes)
    throw err;
  }
  return data;
}
