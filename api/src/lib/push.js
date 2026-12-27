// Notifications push au staff (Web Push, standard des navigateurs), quand l'app n'est pas à l'écran :
// nouvelle demande, message d'un client, annonce d'urgence.
// Marche sur Android, ordinateur, et iPhone si le site est ajouté à l'écran d'accueil (iOS 16.4+).
// Sans clés VAPID (variables VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY), rien n'est envoyé.
// Table `pushsubs` : un abonnement par navigateur, rangé par hôtel (PartitionKey = hotelId).
import webpush from 'web-push';
import { createHash } from 'node:crypto';
import { get, list, put, remove } from './db.js';
import { JOBS, jobOf } from './auth.js';

const PUBLIC = process.env.VAPID_PUBLIC_KEY || '';
const PRIVATE = process.env.VAPID_PRIVATE_KEY || '';
// Adresse de contact demandée par les services push (Google, Apple, Mozilla) : l'URL du site.
const SUBJECT = process.env.VAPID_SUBJECT || 'https://orange-coast-0d9dde800.5.azurestaticapps.net';
const enabled = !!(PUBLIC && PRIVATE);
if (enabled) webpush.setVapidDetails(SUBJECT, PUBLIC, PRIVATE);

export const pushPublicKey = () => (enabled ? PUBLIC : null);
export const subKey = (endpoint) => createHash('sha256').update(endpoint).digest('hex').slice(0, 40);

// Textes des notifications, dans la langue choisie par l'employé dans l'app.
const TEXT = {
  ja: { room: (n) => `${n}号室`, request: '新しいリクエスト', message: '新しいメッセージ', alert: '緊急アナウンス', redo: '点検：やり直し', repair: '修理：新しい報告', photo: '写真が届きました', repaired: '修理済', survey: (n) => `アンケート：評価 ${n}/5`, aiHandoff: 'AI：スタッフの対応が必要です', kinds: { towels: 'タオル', cleaning: '清掃', amenities: 'アメニティ', problem: '不具合', order: 'ご注文', other: 'メッセージ' } },
  en: { room: (n) => `Room ${n}`, request: 'New request', message: 'New message', alert: 'Emergency announcement', redo: 'Inspection: redo', repair: 'Repair: new report', photo: 'Photo received', repaired: 'Repaired', survey: (n) => `Survey: rated ${n}/5`, aiHandoff: 'AI: staff needed', kinds: { towels: 'Towels', cleaning: 'Cleaning', amenities: 'Amenities', problem: 'Problem', order: 'Order', other: 'Message' } },
  vi: { room: (n) => `Phòng ${n}`, request: 'Yêu cầu mới', message: 'Tin nhắn mới', alert: 'Thông báo khẩn cấp', redo: 'Kiểm tra: làm lại', repair: 'Sửa chữa: báo cáo mới', photo: 'Đã nhận ảnh', repaired: 'Đã sửa xong', survey: (n) => `Khảo sát: ${n}/5 sao`, aiHandoff: 'AI: cần nhân viên hỗ trợ', kinds: { towels: 'Khăn tắm', cleaning: 'Dọn phòng', amenities: 'Đồ dùng', problem: 'Sự cố', order: 'Đơn hàng', other: 'Tin nhắn' } },
  id: { room: (n) => `Kamar ${n}`, request: 'Permintaan baru', message: 'Pesan baru', alert: 'Pengumuman darurat', redo: 'Inspeksi: ulangi', repair: 'Perbaikan: laporan baru', photo: 'Foto diterima', repaired: 'Sudah diperbaiki', survey: (n) => `Survei: nilai ${n}/5`, aiHandoff: 'AI: perlu staf', kinds: { towels: 'Handuk', cleaning: 'Pembersihan', amenities: 'Amenitas', problem: 'Masalah', order: 'Pesanan', other: 'Pesan' } },
  fr: { room: (n) => `Chambre ${n}`, request: 'Nouvelle demande', message: 'Nouveau message', alert: 'Annonce d’urgence', redo: 'Contrôle : à refaire', repair: 'Panne : nouveau signalement', photo: 'Photo reçue', repaired: 'Réparé', survey: (n) => `Enquête : note ${n}/5`, aiHandoff: 'IA : réponse du staff nécessaire', kinds: { towels: 'Serviettes', cleaning: 'Ménage', amenities: 'Produits', problem: 'Problème', order: 'Commande', other: 'Message' } },
};
export const pushText = (lang) => TEXT[lang] || TEXT.ja;

// Texte d'un client dans la langue de l'employé : la traduction si elle existe, sinon l'anglais
// (langue vietnamienne ou indonésienne pas activée par l'hôtel), sinon l'original.
export const inLang = (l, text, from, tr) => (from === l ? text : tr?.[l] || (from !== 'en' && tr?.en) || text);

export async function saveSubscription(hotelId, user, sub, lang) {
  if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) return false;
  if (!/^https:\/\//.test(sub.endpoint) || sub.endpoint.length > 1000) return false;
  await put('pushsubs', {
    partitionKey: hotelId,
    rowKey: subKey(sub.endpoint),
    userId: user.sub,
    endpoint: sub.endpoint,
    p256dh: String(sub.keys.p256dh).slice(0, 200),
    auth: String(sub.keys.auth).slice(0, 100),
    lang: TEXT[lang] ? lang : 'ja',
    at: new Date().toISOString(),
  });
  return true;
}

export const removeSubscription = (hotelId, endpoint) => remove('pushsubs', hotelId, subKey(endpoint));

// Droit de l'employé relu dans la base au moment d'envoyer : un compte supprimé, désactivé
// ou qui a changé de métier ne reçoit plus ce qu'il n'a plus le droit de voir.
async function allowed(s, hotelId, right, cache) {
  if (!cache.has(s.userId)) cache.set(s.userId, await get('users', 'user', s.userId));
  const u = cache.get(s.userId);
  if (!u || u.disabled) return false;
  if (u.role === 'director') return true; // l'abonnement d'un director n'est enregistré que pour ses hôtels
  if (u.hotelId !== hotelId) return false;
  return !right || (JOBS[jobOf(u)] || []).includes(right);
}

/**
 * Envoie une notification à chaque navigateur abonné de l'hôtel qui a le droit `right`.
 * `make(lang)` renvoie { title, body, url, tag }. `except` : l'employé à ne pas notifier (l'auteur) ;
 * `only` : le seul employé à notifier (ex. celui qui a fait le ménage).
 * Une panne ici ne doit jamais faire échouer la requête.
 */
export async function pushToHotel(hotelId, right, make, { except, only, log: rawLog } = {}) {
  if (!enabled) return;
  const log = (m) => {
    try {
      rawLog?.(m);
    } catch {
      /* un journal qui plante ne doit pas faire échouer la requête */
    }
  };
  try {
    const subs = await list('pushsubs', hotelId);
    const cache = new Map();
    await Promise.all(
      subs.map(async (s) => {
        if (s.userId === except || (only && s.userId !== only) || !(await allowed(s, hotelId, right, cache))) return;
        try {
          await webpush.sendNotification(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            JSON.stringify(make(s.lang)),
            { TTL: 3600, urgency: 'high' },
          );
        } catch (e) {
          // 404 / 410 : le navigateur a retiré l'abonnement (app désinstallée, permission retirée).
          if (e.statusCode === 404 || e.statusCode === 410) await remove('pushsubs', hotelId, s.rowKey);
          else log?.(`push failed: ${e.statusCode || e.message}`);
        }
      }),
    );
  } catch (e) {
    log?.(`push failed: ${e.message}`);
  }
}
