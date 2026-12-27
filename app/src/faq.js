// Questions fréquentes (info « よくある質問 ») : trouver celles qui ressemblent à un message.
// Sans IA et sans appel au serveur : on compare des morceaux de mots, dans une langue commune
// (le message et la question existent tous deux en anglais, en japonais, etc., grâce aux traductions).
// Le résultat n'est qu'une proposition : le client peut quand même envoyer son message,
// et le staff relit la réponse avant de l'envoyer.

// Mots trop courants pour dire quelque chose (anglais, français, indonésien, vietnamien).
const STOP = new Set(
  'the and for you your are can what how when where which with this that have from there please thanks thank hello does could would will about any our its get got need want like also some more two one les des une est pour que qui avec dans pas vous votre sur est-ce quel quelle quand comment bonjour merci yang dan untuk ini itu ada apa bisa saya dengan tidak của và là có cho không được tôi bạn này những các một'.split(
    ' ',
  ),
);

// Écritures sans espaces entre les mots : on découpe en paires de caractères.
const NO_SPACE = /[぀-ヿ㐀-鿿豈-﫿가-힯฀-๿]/;

function tokens(text) {
  const s = String(text || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[-‐‑–—・]/g, '');
  const set = new Set();
  for (const part of s.split(/[^\p{L}\p{M}\p{N}]+/u)) {
    if (!part) continue;
    if (NO_SPACE.test(part)) {
      for (let i = 0; i < part.length - 1; i++) set.add(part.slice(i, i + 2));
      if (part.length === 1) set.add(part);
    } else if (part.length >= 3 && !STOP.has(part)) {
      // Pluriel simple (towels → towel, tattoos → tattoo) : assez pour l'anglais, le français et l'espagnol.
      set.add(part.length > 4 && /[^s]s$/.test(part) ? part.slice(0, -1) : part);
    } else if (/^(wi|tv|uv)$/.test(part)) set.add(part);
  }
  return set;
}

// Part de la question retrouvée dans le message, et nombre de morceaux en commun.
function score(msg, q) {
  if (!msg.size || !q.size) return 0;
  let common = 0;
  for (const x of q) if (msg.has(x)) common++;
  if (common < 2 && !(common === 1 && q.size === 1)) return 0;
  return (2 * common) / (msg.size + q.size);
}

// Toutes les versions d'un texte : { ja: '…', en: '…', … } (original + traductions).
function versions(text, lang, tr, field) {
  const out = {};
  if (text && lang) out[lang] = text;
  for (const [l, v] of Object.entries(tr || {})) {
    const x = field ? v?.[field] : v;
    if (x) out[l] = x;
  }
  if (text && !lang) out.und = text;
  return out;
}

/**
 * Questions fréquentes de l'hôtel, à plat : [{ q, a, lang, tr }], depuis la liste des infos.
 */
export function faqEntries(infoItems) {
  return (infoItems || []).flatMap((it) => it.qa || []);
}

/**
 * Les questions qui ressemblent le plus au message (au plus `max`, de la plus proche à la moins proche).
 * `msg` = { text, lang, tr } : tr comme celui d'un message du chat ({ en: '…', ja: '…' }).
 */
export function matchFaq(entries, msg, { max = 2, min = 0.28 } = {}) {
  const mv = versions(msg.text, msg.lang, msg.tr);
  const mt = Object.fromEntries(Object.entries(mv).map(([l, x]) => [l, tokens(x)]));
  const found = [];
  for (const e of entries) {
    const qv = versions(e.q, e.lang, e.tr, 'q');
    let best = 0;
    for (const [l, x] of Object.entries(qv)) {
      // Langue inconnue du message (le client n'a pas encore envoyé) : on compare avec toutes.
      const m = mt[l] || mt.und;
      if (m) best = Math.max(best, score(m, tokens(x)));
    }
    if (best >= min) found.push([best, e]);
  }
  return found
    .sort((a, b) => b[0] - a[0])
    .slice(0, max)
    .map(([, e]) => e);
}

/**
 * Question et réponse dans une langue : la traduction si elle existe, sinon l'anglais, sinon l'original.
 * Renvoie { q, a, lang, translated }.
 */
export function faqIn(e, lang) {
  if (!lang || e.lang === lang) return { q: e.q, a: e.a, lang: e.lang, translated: false };
  const tr = e.tr?.[lang] || (lang === 'zh-Hant' ? e.tr?.zh : null);
  if (tr) return { q: tr.q, a: tr.a, lang, translated: true };
  if (e.lang !== 'en' && e.tr?.en) return { q: e.tr.en.q, a: e.tr.en.a, lang: 'en', translated: true };
  return { q: e.q, a: e.a, lang: e.lang, translated: false };
}
