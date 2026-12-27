// Traduction avec Azure AI Translator. Sans clé (en local par exemple), rien n'est traduit
// et l'interface affiche simplement le texte d'origine.
const KEY = process.env.TRANSLATOR_KEY;
const REGION = process.env.TRANSLATOR_REGION;
const ENDPOINT = 'https://api.cognitive.microsofttranslator.com/translate?api-version=3.0';

// Codes de l'app → codes de Translator : « zh » est le chinois simplifié, « zh-Hant » le traditionnel
// (Taïwan, Hong Kong), qui garde le même code des deux côtés.
const TO_AZURE = { zh: 'zh-Hans' };
const FROM_AZURE = { 'zh-Hans': 'zh' };

// Langues que le staff peut lire : chaque message client est traduit dans ces trois langues.
export const STAFF_LANGS = ['ja', 'en', 'fr'];
// Langues du staff en plus, choisies par le director (employés vietnamiens, indonésiens…) :
// seulement si l'hôtel en a besoin, car chaque langue ajoutée augmente le coût de traduction.
export const EXTRA_STAFF_LANGS = ['vi', 'id'];
export const extraStaffLangs = (hotel) => {
  try {
    return (hotel?.staffLangs ? JSON.parse(hotel.staffLangs) : []).filter((l) => EXTRA_STAFF_LANGS.includes(l));
  } catch {
    return [];
  }
};
export const staffLangsOf = (hotel) => [...STAFF_LANGS, ...extraStaffLangs(hotel)];

export const translationEnabled = () => !!KEY;

// ── Dictionnaire de noms propres de l'hôtel ───────────────────────────────────────────────
// Le director liste les noms à ne pas traduire mot à mot (nom de l'hôtel, d'un bain, d'une rue,
// d'un plat) avec, au besoin, leur forme en alphabet latin : « 湯けむり橋 » → « Yukemuri Bridge ».
// Translator reçoit ces noms balisés (dictionnaire dynamique, <mstrans:dictionary>) :
// - en japonais et en chinois (lisibles en kanji), le nom d'origine est gardé tel quel ;
// - dans les autres langues, c'est la forme latine (ou le nom d'origine s'il n'y en a pas).
// La forme latine écrite par un client (« Yukemuri Bridge ») redevient le nom d'origine pour le staff.
export const GLOSSARY_MAX = 40;
const KANJI_LANGS = new Set(['ja', 'zh', 'zh-Hant']);
const BAD = /[<>"&\n]/;

/** Liste propre { term, latin } (vide si rien de valide), au plus GLOSSARY_MAX noms. */
export function cleanGlossary(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const g of list) {
    const term = String(g?.term ?? '').trim().slice(0, 40);
    const latin = String(g?.latin ?? '').trim().slice(0, 60);
    if (!term || BAD.test(term) || BAD.test(latin) || seen.has(term)) continue;
    seen.add(term);
    out.push(latin && latin !== term ? { term, latin } : { term });
    if (out.length >= GLOSSARY_MAX) break;
  }
  return out;
}

export const glossaryOf = (hotel) => {
  try {
    return hotel?.glossary ? JSON.parse(hotel.glossary) : [];
  } catch {
    return [];
  }
};

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const tag = (src, out) => `<mstrans:dictionary translation="${out}">${src}</mstrans:dictionary>`;

// Balise le texte pour un groupe de langues. Les noms les plus longs d'abord (« 浅草寺 » avant « 浅草 »),
// et jamais à l'intérieur d'une balise déjà posée (les codes protégés par info.js, par exemple).
function markGlossary(text, glossary, kanji) {
  const pairs = [];
  for (const g of glossary) {
    pairs.push([g.term, kanji ? g.term : g.latin || g.term]);
    if (g.latin && kanji) pairs.push([g.latin, g.term]);
  }
  if (!pairs.length) return text;
  pairs.sort((a, b) => b[0].length - a[0].length);
  const map = new Map(pairs);
  // Les noms en alphabet latin ne sont reconnus que comme mots entiers (« Bath » ne touche pas « Bathroom »).
  const alt = pairs.map(([src]) => (/^[\w\s'-]+$/.test(src) ? `\\b${escapeRe(src)}\\b` : escapeRe(src))).join('|');
  const re = new RegExp(`(<mstrans:dictionary[^>]*>.*?</mstrans:dictionary>)|${alt}`, 'g');
  return text.replace(re, (m, kept) => kept || tag(m, map.get(m) ?? m));
}

// Les heures (« 6:30 ») passent telles quelles : en thaï, Translator a rendu « 6:30〜10:00 » par
// « 18:30 ถึง 10:00 ». On ne les balise pas si elles le sont déjà (codes protégés par info.js).
function protectTimes(text) {
  return text.replace(/(<mstrans:dictionary[^>]*>.*?<\/mstrans:dictionary>)|\b\d{1,2}:\d{2}\b/g, (m, kept) => kept || tag(m, m));
}

/**
 * Traduit `text` vers chaque langue de `targets`.
 * Renvoie { from, tr } : `from` est la langue détectée, `tr` un objet { langue: texte }.
 * `glossary` : noms propres de l'hôtel (voir plus haut). S'ils changent selon la langue,
 * Translator est appelé deux fois (langues en kanji, autres langues) : seulement quand le texte en contient.
 * En cas d'erreur, on renvoie un résultat vide : un message non traduit vaut mieux qu'un message perdu.
 */
export async function translate(text, targets, { from, log, glossary } = {}) {
  const wanted = [...new Set(targets.filter(Boolean))].filter((l) => l !== from);
  if (!KEY || !text || !wanted.length) return { from: from || null, tr: {} };
  text = protectTimes(text);
  if (glossary?.length) {
    const kanjiText = markGlossary(text, glossary, true);
    const latinText = markGlossary(text, glossary, false);
    if (kanjiText !== text || latinText !== text) {
      const kanji = wanted.filter((l) => KANJI_LANGS.has(l));
      const other = wanted.filter((l) => !KANJI_LANGS.has(l));
      if (kanjiText === latinText || !kanji.length || !other.length) {
        return callTranslator(kanji.length && !other.length ? kanjiText : latinText, wanted, from, log);
      }
      const [a, b] = await Promise.all([callTranslator(kanjiText, kanji, from, log), callTranslator(latinText, other, from, log)]);
      return { from: a.from || b.from, tr: { ...b.tr, ...a.tr } };
    }
  }
  return callTranslator(text, wanted, from, log);
}

async function callTranslator(text, wanted, from, log) {
  const url = new URL(ENDPOINT);
  for (const l of wanted) url.searchParams.append('to', TO_AZURE[l] || l);
  if (from) url.searchParams.set('from', TO_AZURE[from] || from);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': KEY,
        ...(REGION ? { 'Ocp-Apim-Subscription-Region': REGION } : {}),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([{ text }]),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`translator ${res.status}`);
    const [result] = await res.json();
    const detected = result.detectedLanguage?.language;
    const src = from || FROM_AZURE[detected] || detected || null;
    const tr = {};
    for (const t of result.translations || []) {
      const lang = FROM_AZURE[t.to] || t.to;
      if (lang !== src) tr[lang] = t.text;
    }
    return { from: src, tr };
  } catch (e) {
    log?.(`translation failed: ${e.message}`);
    return { from: from || null, tr: {} };
  }
}
