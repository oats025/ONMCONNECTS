// Keeps the site installable and shows a friendly page if the connection drops. Pages and data are never cached.
self.addEventListener("install", (e) => { self.skipWaiting(); });
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  if (e.request.mode === "navigate") e.respondWith(fetch(e.request).catch(() => new Response(
    "<!doctype html><meta name=viewport content='width=device-width'><body style='background:#0a0a0a;color:#fff;font-family:sans-serif;text-align:center;padding:4rem 1rem'><h1>You are offline</h1><p>Reconnect to the internet to use ONMCONNECT.</p>",
    { headers: { "content-type": "text/html" } })));
});
