/* Retires the old J.A.R.V.I.S. Omni app's offline service worker.
 * Browsers that installed it check this file for updates; this version wipes every cache it left,
 * unregisters itself, and reloads open tabs so they show the current site. Keep it published
 * for a while so returning visitors get cleaned up; nothing registers it any more. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) await caches.delete(key);
    await self.registration.unregister();
    for (const client of await self.clients.matchAll({ type: "window" })) client.navigate(client.url);
  })());
});
