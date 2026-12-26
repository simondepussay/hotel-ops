// Tableau de bord des demandes des clients (onglet 統計 → リクエスト) et export CSV.
// Pour le responsable et le director (droit « manage »). Les données viennent de la table `requests`.
// Temps de réponse = traitée (`doneAt`) − envoyée (`at`) ; les demandes traitées avant l'ajout de
// `doneAt` comptent dans les totaux, pas dans les temps.
import { route } from '../lib/http.js';
import { list } from '../lib/db.js';
import { requireUser, requireRight } from '../lib/auth.js';
import { loadHotel } from '../lib/model.js';

const TIME_ZONE = 'Asia/Tokyo';
const KINDS = ['towels', 'cleaning', 'amenities', 'problem', 'order', 'other'];
// Une demande traitée plus de 24 h après veut dire qu'on a oublié de la marquer : hors moyennes.
const MAX_RESPONSE_SEC = 24 * 3600;

const dayKey = (iso) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: TIME_ZONE });
const hourOf = (iso) => Number(new Date(iso).toLocaleString('en-GB', { timeZone: TIME_ZONE, hour: '2-digit', hourCycle: 'h23' }));
const average = (xs) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};
const responseSec = (r) => {
  if (r.status !== 'done' || !r.doneAt) return null;
  const s = Math.round((Date.parse(r.doneAt) - Date.parse(r.at)) / 1000);
  return s >= 0 && s <= MAX_RESPONSE_SEC ? s : null;
};

async function load(request, params) {
  const user = await requireUser(request);
  const hotel = await loadHotel(params.hotelId, user);
  requireRight(user, 'manage');
  const days = [7, 30, 90].includes(Number(request.query.get('days'))) ? Number(request.query.get('days')) : 30;
  const since = new Date(Date.now() - days * 864e5).toISOString();
  // Plus récentes d'abord (clé inversée) : on s'arrête dès qu'on sort de la période.
  const all = await list('requests', hotel.rowKey, { limit: 20000 });
  return { hotel, days, all, items: all.filter((r) => r.at >= since) };
}

route('hotel-requests-stats', ['GET'], 'hotels/{hotelId}/requests-stats', async ({ request, params }) => {
  const { days, all, items } = await load(request, params);
  const times = items.map(responseSec).filter((s) => s != null);

  const byKind = KINDS.map((kind) => {
    const xs = items.filter((r) => (r.kind || 'other') === kind);
    return { kind, count: xs.length, avgSec: average(xs.map(responseSec).filter((s) => s != null)) };
  }).filter((k) => k.count);
  byKind.sort((a, b) => b.count - a.count);

  const byHour = Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 }));
  for (const r of items) byHour[hourOf(r.at)].count++;

  const langs = new Map();
  for (const r of items) langs.set(r.lang || '?', (langs.get(r.lang || '?') || 0) + 1);
  const byLang = [...langs].map(([lang, count]) => ({ lang, count })).sort((a, b) => b.count - a.count);

  const rooms = new Map();
  for (const r of items) rooms.set(r.roomNumber, (rooms.get(r.roomNumber) || 0) + 1);
  const byRoom = [...rooms].map(([number, count]) => ({ number, count })).sort((a, b) => b.count - a.count).slice(0, 10);

  const counts = new Map();
  for (const r of items) counts.set(dayKey(r.at), (counts.get(dayKey(r.at)) || 0) + 1);
  const byDay = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = dayKey(new Date(Date.now() - i * 864e5).toISOString());
    byDay.push({ date: d, count: counts.get(d) || 0 });
  }

  return {
    days,
    total: items.length,
    openNow: all.filter((r) => r.status === 'open').length, // toutes périodes : ce qui attend encore
    timedCount: times.length,
    avgSec: average(times),
    medianSec: median(times),
    within15: times.length ? Math.round((times.filter((s) => s <= 15 * 60).length / times.length) * 100) : null,
    byKind,
    byHour,
    byLang,
    byRoom,
    byDay,
    // Commandes du catalogue (« ajoutées à la note ») de la période, annulées exclues.
    orders: (() => {
      const xs = items.filter((r) => r.kind === 'order' && r.status !== 'cancelled');
      const top = new Map();
      for (const r of xs) for (const i of JSON.parse(r.items || '[]')) top.set(i.name, (top.get(i.name) || 0) + i.qty);
      return {
        count: xs.length,
        total: xs.reduce((n, r) => n + (r.total || 0), 0),
        top: [...top].map(([name, qty]) => ({ name, qty })).sort((a, b) => b.qty - a.qty).slice(0, 5),
      };
    })(),
  };
});

// Export CSV de la période (une ligne par demande), avec BOM UTF-8 pour qu'Excel lise le japonais.
const KIND_JA = { towels: 'タオル', cleaning: '清掃', amenities: 'アメニティ', problem: '不具合', order: 'ご注文', other: 'メッセージ' };
const cell = (v) => {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const localDateTime = (iso) => (iso ? new Date(iso).toLocaleString('sv-SE', { timeZone: TIME_ZONE }).slice(0, 16) : '');

route('hotel-requests-export', ['GET'], 'hotels/{hotelId}/requests-export', async ({ request, params }) => {
  const { days, items } = await load(request, params);
  const head = ['日時', 'お部屋', '種類', '内容（原文）', '内容（日本語）', '言語', '状態', '完了日時', '対応者', '対応時間（分）', '注文内容', '金額（円）'];
  const rows = [...items].reverse().map((r) => {
    const tr = r.tr ? JSON.parse(r.tr) : {};
    const sec = responseSec(r);
    return [
      localDateTime(r.at),
      r.roomNumber,
      KIND_JA[r.kind] || r.kind,
      r.text,
      r.lang === 'ja' ? r.text : tr.ja || '',
      r.lang || '',
      r.status === 'done' ? '完了' : r.status === 'cancelled' ? '取消' : '対応中',
      localDateTime(r.doneAt),
      r.doneBy || '',
      sec == null ? '' : Math.round(sec / 60),
      r.items ? JSON.parse(r.items).map((i) => `${i.name}×${i.qty}`).join(' / ') : '',
      r.kind === 'order' && r.status !== 'cancelled' ? r.total ?? '' : '',
    ];
  });
  const csv = '﻿' + [head, ...rows].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
  const name = `requests-${dayKey(new Date().toISOString())}-${days}d.csv`;
  return {
    raw: {
      status: 200,
      body: csv,
      headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${name}"`, 'cache-control': 'no-store' },
    },
  };
});
