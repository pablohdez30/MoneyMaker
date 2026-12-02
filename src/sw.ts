/// <reference lib="webworker" />
import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';

declare const self: ServiceWorkerGlobalScope;

// Precarga de toda la aplicación: funciona sin conexión tras la primera visita.
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);
registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html')));

// La nueva versión solo toma el control cuando el usuario pulsa «Actualizar»,
// de modo que nunca se recarga la app a mitad de una edición.
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') void self.skipWaiting();
});
clientsClaim();

interface PushPayload {
  title?: string;
  body?: string;
  tag?: string;
  url?: string;
}

// Notificaciones push (solo si se configura el servidor opcional de avisos).
self.addEventListener('push', (event) => {
  let data: PushPayload = {};
  try {
    data = event.data ? (event.data.json() as PushPayload) : {};
  } catch {
    data = { title: 'Aula', body: event.data?.text() };
  }
  event.waitUntil(
    self.registration.showNotification(data.title ?? 'Aula', {
      body: data.body ?? '',
      tag: data.tag,
      icon: 'pwa-192.png',
      badge: 'badge-96.png',
      data: { url: data.url ?? '#/' },
    }),
  );
});

// Al tocar una notificación se abre (o se enfoca) la app en la pantalla adecuada.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = (event.notification.data as { url?: string } | undefined)?.url ?? '#/';
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const scope = self.registration.scope;
      for (const client of all) {
        if (client.url.startsWith(scope)) {
          await client.focus();
          client.postMessage({ type: 'NAVIGATE', url: target });
          return;
        }
      }
      await self.clients.openWindow(scope + target);
    })(),
  );
});
