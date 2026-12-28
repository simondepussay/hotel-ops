// Prévient le développeur quand le serveur a une erreur (réponse 500).
// Réglage ALERT_WEBHOOK_URL : adresse d'un webhook Discord ou Slack. Sans ce réglage, rien n'est envoyé.
// Le message ne contient que le nom de la route et le type d'erreur : jamais de texte de client,
// de code de chambre ni de message d'erreur complet (qui pourrait en contenir).
const URL_ = process.env.ALERT_WEBHOOK_URL || '';
const EVERY_MS = 10 * 60 * 1000; // au plus une alerte par route toutes les 10 minutes
const last = new Map();

export function alarmText(routeName, e) {
  const type = [e?.name || 'Error', e?.statusCode, e?.code].filter((x) => x && /^[\w.-]{1,60}$/.test(String(x))).join(' ');
  return `Hotel Ops : erreur serveur sur « ${routeName} » (${type}). Détails dans les journaux Azure.`;
}

/** Ne lance jamais d'erreur et attend au plus 3 secondes : l'alerte ne doit pas aggraver la panne. */
export async function alarm(routeName, e, { url = URL_, now = Date.now() } = {}) {
  if (!url || now - (last.get(routeName) ?? -Infinity) < EVERY_MS) return false;
  last.set(routeName, now);
  const text = alarmText(routeName, e);
  try {
    // Discord lit `content`, Slack lit `text`.
    const body = JSON.stringify(url.includes('discord') ? { content: text } : { text });
    await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(3000) });
    return true;
  } catch {
    return false;
  }
}
