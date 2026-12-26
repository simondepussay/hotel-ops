// Service worker : affiche les notifications push du staff (nouvelle demande, message client,
// annonce d'urgence) quand l'app n'est pas à l'écran. Rien n'est mis en cache.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let data = {};
  try {
    data = e.data ? e.data.json() : {};
  } catch {
    data = { title: 'Hotel Ops', body: e.data?.text() || '' };
  }
  e.waitUntil(
    (async () => {
      // Page déjà à l'écran : l'app a son propre son et son bandeau, pas besoin d'une notification en plus.
      const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      if (open.some((c) => c.visibilityState === 'visible')) return;
      await self.registration.showNotification(data.title || 'Hotel Ops', {
        body: data.body || '',
        tag: data.tag,
        renotify: !!data.tag,
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        data: { url: data.url || '/' },
      });
    })(),
  );
});

// Appui sur la notification : ouvre la chambre (ou l'hôtel), en réutilisant l'onglet déjà ouvert.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/', self.location.origin).href;
  e.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const win = wins.find((c) => new URL(c.url).origin === self.location.origin);
      if (win) {
        await win.focus();
        return win.navigate(url).catch(() => self.clients.openWindow(url));
      }
      return self.clients.openWindow(url);
    })(),
  );
});
