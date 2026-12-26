// Notifications push du staff : abonne ce navigateur aux notifications de l'hôtel affiché,
// pour être prévenu même app fermée (voir public/sw.js et api/src/lib/push.js).
// Le bouton cloche de la barre du haut active ou coupe à la fois le son dans l'app et le push.
import { api } from './api.js';
import { lang } from './i18n/staff.js';

let hotelId = null; // hôtel affiché : celui dont on reçoit les notifications

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
// Sur iPhone, Web Push ne marche que si le site est ajouté à l'écran d'accueil.
export const needsHomeScreen = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) && !window.matchMedia('(display-mode: standalone)').matches;

async function registration() {
  return navigator.serviceWorker.register('/sw.js');
}

function keyBytes(base64url) {
  const b = atob(base64url.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

async function subscribe() {
  const { key } = await api('push/key');
  if (!key) return 'unavailable'; // push pas configuré sur le serveur
  const reg = await registration();
  let sub = await reg.pushManager.getSubscription();
  // Clé du serveur changée : l'ancien abonnement ne marche plus, on le remplace.
  if (sub && sub.options?.applicationServerKey) {
    const old = new Uint8Array(sub.options.applicationServerKey);
    const now = keyBytes(key);
    if (old.length !== now.length || old.some((b, i) => b !== now[i])) {
      await sub.unsubscribe();
      sub = null;
    }
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
  await api(`hotels/${hotelId}/push`, { method: 'POST', body: { subscription: sub.toJSON(), lang } });
  return 'on';
}

/**
 * Appelée par chaque page d'hôtel ou de chambre (staff). Si le push est déjà permis, l'abonnement
 * est (ré)enregistré pour cet hôtel, avec la langue actuelle. Ne demande jamais la permission :
 * le navigateur ne l'accepte qu'après un appui.
 */
export function setPushHotel(id, enabled) {
  hotelId = id;
  if (!enabled || !pushSupported() || Notification.permission !== 'granted') return;
  subscribe().catch(() => {});
}

/** Après un appui sur la cloche. Renvoie 'on', 'denied', 'homescreen', 'unsupported' ou 'unavailable'. */
export async function enablePush() {
  if (!hotelId) return 'on';
  if (!pushSupported()) return needsHomeScreen() ? 'homescreen' : 'unsupported';
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return 'denied';
  try {
    return await subscribe();
  } catch {
    return 'unavailable';
  }
}

export async function disablePush() {
  if (!pushSupported()) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/sw.js');
    const sub = await reg?.pushManager.getSubscription();
    if (!sub) return;
    if (hotelId) await api(`hotels/${hotelId}/push/remove`, { method: 'POST', body: { endpoint: sub.endpoint } }).catch(() => {});
    await sub.unsubscribe();
  } catch {
    /* rien à faire de plus */
  }
}
