// Independent, public listener shell. Never cache standalone, admin,
// catalog, media, user credentials or arbitrary embed variants.
const PATH = "/embed/study-desktop";
const CACHE = "dc-podcast-embed-shell-v1";
const PARENT = "https://study-desktop-dc.vercel.app";
const TIMEOUT = 3500;
const STATIC = "/_next/static/";
const staticUrl = (url) => url.origin === self.location.origin && url.pathname.startsWith(STATIC);
const exact = (url) => url.origin === self.location.origin && url.pathname === PATH && !url.search;
const forbidden = (headers) => ["rsc","next-router-state-tree","next-router-prefetch","next-router-segment-prefetch","range"].some(k => headers.has(k)) ||
  /prefetch|prerender/i.test((headers.get("purpose") || "") + " " + (headers.get("sec-purpose") || ""));
function accepted(response) {
  return response.status === 200 && !response.redirected && response.headers.get("content-type")?.includes("text/html") &&
    !response.headers.has("x-frame-options") &&
    response.headers.get("content-security-policy")?.split(";").some(s => s.trim() === "frame-ancestors " + PARENT);
}
function assets(html) {
  const result = new Set();
  for (const [,value] of html.matchAll(/(?:src|href)="(\/[^"]+)"/g)) {
    const url = new URL(value, self.location.origin);
    if (staticUrl(url)) result.add(url.href);
  }
  if (![...result].some(url => new URL(url).pathname.endsWith(".js"))) throw Error("Missing embed shell scripts");
  return [...result];
}
async function saveShell(response) {
  if (!accepted(response)) throw Error("Invalid public embed document");
  const required = assets(await response.clone().text());
  const cache = await caches.open(CACHE);
  const missing = [];
  for (const url of required) if (!(await cache.match(url))?.ok) missing.push(new Request(url, { credentials: "omit", redirect: "error" }));
  // Publish only after all required hashed static files are present.
  await cache.addAll(missing);
  await cache.put(PATH, response);
}
async function cachedShell() {
  try {
    const cache = await caches.open(CACHE);
    const response = await cache.match(PATH);
    if (response && accepted(response)) {
      const entries = await Promise.all(assets(await response.clone().text()).map(url => cache.match(url)));
      if (entries.every(entry => entry?.ok)) return response;
    }
  } catch { /* Report incomplete shell without touching saved audio. */ }
  return new Response('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pod offline</title><h1>Pod offline</h1><p>Reconnect to prepare the listener. Saved audio has not been removed.</p>', {status:503,headers:{
    "Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Content-Security-Policy":"default-src 'none'; frame-ancestors "+PARENT+"; base-uri 'none'; form-action 'none'","Referrer-Policy":"no-referrer"
  }});
}
async function fetchDocument() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT);
  try {
    // Public document only, no cookies or private response.
    const response = await fetch(PATH, {cache:"no-store",credentials:"omit",redirect:"manual",signal:controller.signal});
    if (response.ok) await response.clone().arrayBuffer();
    return response;
  } finally { clearTimeout(timer); }
}
self.addEventListener("install", event => {
  event.waitUntil((async () => {
    await saveShell(await fetchDocument());
    await self.skipWaiting();
  })());
});
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || forbidden(request.headers)) return;
  if (request.mode === "navigate" && exact(url)) {
    const network = fetchDocument().catch(() => null);
    event.waitUntil(network.then(response => response && accepted(response) ? saveShell(response.clone()).catch(() => {}) : undefined));
    event.respondWith((async () => {
      const response = await network;
      if (!response || response.status >= 500) return cachedShell();
      // Preserve live access denials and redirects. Never substitute a cache
      // for a deliberate restriction or an unexpected successful document.
      return response;
    })());
    return;
  }
  if (!staticUrl(url)) return;
  event.respondWith((async () => {
    // Scope matching is prefix-based. Require the exact listener client,
    // never serve cached assets to query variants or other documents.
    const client = event.clientId && await self.clients.get(event.clientId);
    if (!client || !exact(new URL(client.url))) return fetch(request);
    const cache = await caches.open(CACHE);
    const cached = await cache.match(request);
    if (cached?.ok) return cached;
    const response = await fetch(request, {credentials:"omit",redirect:"error"});
    if (response.ok) await cache.put(request, response.clone()).catch(() => {});
    return response;
  })());
});
