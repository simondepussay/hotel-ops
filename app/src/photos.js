// Photos partagées par plusieurs écrans (objets trouvés, pannes, chat, demandes) :
// réduction avant l'envoi, chargement par l'API avec le bon jeton, affichage en grand.
// Les photos sont privées : jamais d'adresse publique, toujours un blob: local après vérification des droits.
import { h } from './dom.js';
import { icon } from './icons.js';

const urls = new Map(); // adresse de l'API → adresse blob: déjà chargée (gardée pendant la session)

// Réduit la photo avant l'envoi (1280 px de côté au plus, JPEG) : ≈ 150–250 Ko au lieu de plusieurs Mo.
export async function shrink(file) {
  const img = await createImageBitmap(file).catch(() => null);
  if (!img) throw Object.assign(new Error('bad_photo'), { code: 'bad_photo' });
  const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.75);
}

/** Charge `/api/{path}` avec les en-têtes donnés (jeton staff ou client) et renvoie une adresse blob:. */
export async function loadPhoto(path, headers) {
  if (!urls.has(path)) {
    const res = await fetch(`/api/${path}`, { headers });
    if (!res.ok) throw new Error('photo');
    urls.set(path, URL.createObjectURL(await res.blob()));
  }
  return urls.get(path);
}

// Photo en grand, par-dessus la page. Appui n'importe où ou Échap pour fermer.
export function lightbox(src, alt) {
  const close = () => {
    el.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e) => e.key === 'Escape' && close();
  const el = h('div', { class: 'lightbox', role: 'dialog', 'aria-label': alt, onClick: close }, h('img', { src, alt }));
  document.addEventListener('keydown', onKey);
  document.body.append(el);
}

/** Vignette qui se charge toute seule ; un appui l'ouvre en grand. `load()` renvoie l'adresse blob:. */
export function thumb(load, { alt = '', cls = 'photo-thumb', size = 28 } = {}) {
  const btn = h('button', { class: cls, type: 'button', 'aria-label': alt }, icon('camera', size));
  load()
    .then((src) => {
      btn.replaceChildren(h('img', { src, alt: '' }));
      btn.onclick = () => lightbox(src, alt);
    })
    .catch(() => {});
  return btn;
}

/**
 * Bouton « appareil photo » d'un formulaire : prend ou choisit une photo, la réduit, l'affiche en aperçu.
 * Renvoie { button, preview, get(), clear() }. `onError(e)` reçoit une erreur de lecture.
 */
export function photoPicker({ label, changeLabel, cls = 'photo-pick', onError, onPick } = {}) {
  let data = null;
  const text = h('span', null, label);
  const preview = h('div', { class: 'photo-preview', hidden: true });
  const file = h('input', {
    type: 'file',
    accept: 'image/*',
    class: 'visually-hidden',
    onChange: async () => {
      const f = file.files?.[0];
      if (!f) return;
      try {
        data = await shrink(f);
        preview.replaceChildren(
          h('img', { src: data, alt: '' }),
          h('button', { type: 'button', class: 'photo-remove', 'aria-label': 'x', onClick: () => clear() }, icon('close', 16)),
        );
        preview.hidden = false;
        if (changeLabel) text.textContent = changeLabel;
        onPick?.(data);
      } catch (e) {
        onError?.(e);
      }
      file.value = '';
    },
  });
  const button = h('label', { class: cls }, icon('camera', 20), text, file);
  function clear() {
    data = null;
    preview.hidden = true;
    preview.replaceChildren();
    text.textContent = label;
  }
  return { button, preview, get: () => data, clear };
}
