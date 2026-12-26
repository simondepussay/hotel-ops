// Alertes pour le staff : un petit son, une vibration et un bandeau en haut de l'écran
// quand une demande ou un message client arrive.
// Les navigateurs bloquent le son tant que la personne n'a pas touché la page :
// le son est « débloqué » au premier appui, n'importe où.
import { store } from './dom.js';
import { t, lang } from './i18n/staff.js';
import { kindLabel } from './i18n/guest.js';

const KEY = 'hotelops.alerts';
let audio = null;

export const alertsEnabled = () => store(KEY) !== 'off';
export function setAlertsEnabled(on) {
  store(KEY, on ? 'on' : 'off');
  if (on) unlock();
}

function unlock() {
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
  } catch {
    audio = null;
  }
}
document.addEventListener('pointerdown', unlock, { once: true, capture: true });

// Deux notes courtes, comme une sonnette de réception.
function chime() {
  if (!audio || audio.state !== 'running') return;
  const now = audio.currentTime;
  [
    [880, 0],
    [1320, 0.16],
  ].forEach(([freq, at]) => {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, now + at);
    gain.gain.exponentialRampToValueAtTime(0.35, now + at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.35);
    osc.connect(gain).connect(audio.destination);
    osc.start(now + at);
    osc.stop(now + at + 0.4);
  });
}

export function toast(text, href) {
  document.querySelector('.toast')?.remove();
  const el = document.createElement(href ? 'a' : 'div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.textContent = text;
  if (href) {
    el.href = href;
    el.dataset.link = '';
  }
  el.addEventListener('click', () => el.remove());
  document.body.append(el);
  setTimeout(() => el.remove(), 8000);
}

/**
 * Réagit à un signal temps réel. Ne fait rien pour les signaux qui ne demandent pas d'attention
 * (chambre modifiée, message envoyé par le staff, demande déjà traitée).
 * `codeOf(roomId)` donne le code QR de la chambre, pour que le bandeau ouvre la bonne page.
 */
// `chat` : false pour un rôle sans chat (ménage) : pas de son pour les messages des clients.
export function staffAlert(ev, codeOf = () => null, { banner = true, chat = true } = {}) {
  let text = null;
  if (ev.type === 'request' && ev.new) text = `${t('room')} ${ev.roomNumber} · ${kindLabel(ev.kind, lang) || t('newRequest')}`;
  if (chat && ev.type === 'message' && ev.from === 'guest') text = `${t('room')} ${ev.roomNumber} · ${t('newMessages')}`;
  if (!text || !alertsEnabled()) return;
  if (banner) {
    const code = codeOf(ev.roomId);
    toast(text, code ? `/r/${code}` : null);
  }
  chime();
  navigator.vibrate?.([180, 80, 180]);
}
