const SHELL_CACHE = "dc-podcast-shell-v6";
const STATIC_PREFIXES = ["/_next/static/", "/icons/"];
const staticAsset = (path) => STATIC_PREFIXES.some((prefix) => path.startsWith(prefix));

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    const response = await fetch("/", { cache: "reload", credentials: "omit" });
    if (!response.ok || response.redirected) throw new Error("Public shell unavailable.");
    const html = await response.clone().text();
    const assets = new Set();
    for (const [, value] of html.matchAll(/(?:src|href)="(\/[^"]+)"/g)) {
      const url = new URL(value, self.location.origin);
      if (url.origin === self.location.origin && staticAsset(url.pathname)) assets.add(url.href);
    }
    await cache.addAll([...assets]);
    await cache.put("/", response);
    // Activate normally after older tabs close. Keep their hashed chunks usable while they play.
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith("dc-podcast-shell-") && key !== SHELL_CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || request.headers.has("range")) return;
  if (request.mode === "navigate" && url.pathname === "/" && (!url.search || url.search === "?view=downloads" || url.search === "?view=search")) {
    event.respondWith(fetch(request).catch(async () => {
      const cache = await caches.open(SHELL_CACHE);
      return (await cache.match("/")) || Response.error();
    }));
    return;
  }
  if (staticAsset(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL_CACHE);
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone()).catch(() => {});
      return response;
    })());
  }
});
