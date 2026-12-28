// Fil de discussion, partagé entre la vue client et la vue staff.
// Les messages de l'autre côté s'affichent traduits dans la langue de la personne qui lit,
// avec un bouton pour voir le texte d'origine.
import { h } from './dom.js';
import { icon } from './icons.js';
import { thumb } from './photos.js';

/**
 * Traduction d'un texte pour une personne qui lit en `l` : [texte, langue], ou null (afficher l'original).
 * Repli sur l'anglais quand la langue manque (vietnamien ou indonésien pas activés par l'hôtel,
 * ancien message traduit avant leur ajout).
 */
export function pickTr(tr, from, l) {
  if (!tr || from === l) return null;
  if (tr[l]) return [tr[l], l];
  if (from !== 'en' && tr.en) return [tr.en, 'en'];
  return null;
}

/**
 * @param messages  liste renvoyée par l'API
 * @param me        'guest' ou 'staff' : mes messages sont à droite
 * @param viewLang  langue de la personne qui lit
 * @param labels    { original, translation, empty, staff, guest }
 * @param time      fonction qui formate l'heure
 * @param isNew     (id) => vrai pour un message arrivé depuis le dernier dessin (animé)
 * @param photo     (m) => Promise<adresse blob:> pour un message avec photo
 */
export function chatThread(messages, { me, viewLang, labels, time, photo, isNew }) {
  if (!messages.length) return h('p', { class: 'chat-empty' }, labels.empty);
  return h(
    'ol',
    { class: 'chat-thread' },
    messages.map((m) => {
      const mine = m.from === me;
      // Les réponses de l'IA sont écrites dans la langue du client : le staff les lit traduites.
      const picked = mine && !m.ai ? null : pickTr(m.tr, m.lang, viewLang);
      const translated = picked?.[0];
      const trLang = picked?.[1];
      const textEl = h('p', { class: 'chat-text', lang: translated ? trLang : m.lang || null }, translated || m.text);
      let showingOriginal = false;
      const toggle = translated
        ? h(
            'button',
            {
              type: 'button',
              class: 'chat-toggle',
              onClick: () => {
                showingOriginal = !showingOriginal;
                textEl.textContent = showingOriginal ? m.text : translated;
                textEl.lang = showingOriginal ? m.lang || '' : trLang;
                toggle.lastChild.textContent = showingOriginal ? labels.translation : labels.original;
              },
            },
            icon('globe', 14),
            h('span', null, labels.original),
          )
        : null;
      const who = m.ai ? labels.ai || 'AI' : m.from === 'staff' ? m.byName || labels.staff : labels.guest;
      return h(
        'li',
        { class: 'chat-msg ' + (mine ? 'mine' : 'theirs') + (m.ai ? ' ai' : '') + (isNew?.(m.id) ? ' new' : '') },
        h(
          'div',
          { class: 'chat-bubble' + (m.hasPhoto ? ' with-photo' : '') },
          m.hasPhoto && photo ? thumb(() => photo(m), { alt: labels.photo || '', cls: 'chat-photo', size: 32 }) : null,
          m.text ? textEl : null,
          m.text ? toggle : null,
        ),
        h('small', { class: 'chat-meta' }, mine && !m.ai ? time(m.at) : `${who} · ${time(m.at)}`),
      );
    }),
  );
}

// Fait défiler le fil jusqu'au dernier message.
export function scrollToEnd(el) {
  requestAnimationFrame(() => {
    el.scrollTop = el.scrollHeight;
  });
}
