const SHELL_CACHE = "dc-podcast-shell-v9";
const PREVIOUS_SHELL_CACHE = "dc-podcast-shell-v8";
const NAVIGATION_TIMEOUT_MS = 2500;
const STATIC_PREFIXES = ["/_next/static/", "/icons/"];
const staticAsset = (path) => STATIC_PREFIXES.some((prefix) => path.startsWith(prefix));

// A browser may use unpartitioned storage/controller state in a same-Pod
// iframe. Never read/write the standalone shell cache for an embed client.
// This is a narrow per-request bypass, not unregistering or clearing caches.
const isEmbedUrl = (value) => {
  try {
    const u = new URL(value);
    return u.origin === self.location.origin && u.pathname.toLowerCase().replace(/\/$/, "") === "/embed/study-desktop";
  } catch { return false; }
};
async function fromEmbed(event) {
  if (isEmbedUrl(event.request.referrer)) return true;
  try {
    return !!event.clientId && isEmbedUrl((await self.clients.get(event.clientId))?.url);
  } catch { return false; }
}

async function previousMatch(request) {
  if (!(await caches.keys()).includes(PREVIOUS_SHELL_CACHE)) return undefined;
  return (await caches.open(PREVIOUS_SHELL_CACHE)).match(request);
}

async function publicShell() {
  const current = await caches.open(SHELL_CACHE);
  return (await current.match("/")) || previousMatch("/");
}

// Use the same direct asset discovery for installation and offline fallback.
function shellAssets(html) {
  const required = new Set();
  const optional = new Set();
  for (const [, value] of html.matchAll(/(?:src|href)="(\/[^"]+)"/g)) {
    const url = new URL(value, self.location.origin);
    if (url.origin !== self.location.origin) continue;
    if (url.pathname.startsWith("/_next/static/")) required.add(url.href);
    else if (url.pathname.startsWith("/icons/")) optional.add(url.href);
  }
  return { required, optional };
}

const containsScript = (required) => [...required].some((url) => new URL(url).pathname.endsWith(".js"));

function incompleteShell() {
  return new Response('<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pod · Offline setup</title><h1>Pod</h1><p>Offline app files are incomplete. Reconnect and open Pod again. Do not clear browser storage; your saved downloads have not been removed by this check.</p></html>', { status: 503, headers: {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Security-Policy": "default-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
  } });
}

// A cached HTML document is not a usable shell if its directly referenced
// mandatory scripts/styles have been evicted. Exact previous-cache URLs are
// still valid. This is not a transitive Next chunk manifest or byte audit.
async function offlineShell() {
  try {
    const current = await caches.open(SHELL_CACHE);
    const previous = (await caches.keys()).includes(PREVIOUS_SHELL_CACHE) ? await caches.open(PREVIOUS_SHELL_CACHE) : undefined;
    for (const cache of [current, previous]) {
      if (!cache) continue;
      const response = await cache.match("/");
      if (!response?.ok || response.redirected || !response.headers.get("Content-Type")?.includes("text/html")) continue;
      const { required } = shellAssets(await response.clone().text());
      if (!containsScript(required)) continue;
      const entries = await Promise.all([...required].map(async (url) => (await current.match(url)) || previous?.match(url)));
      if (entries.every((entry) => entry?.ok)) return response;
    }
  } catch { /* Cache unavailable: report a recoverable incomplete shell. */ }
  return incompleteShell();
}

async function navigatePublic(request) {
  const cached = await publicShell().catch(() => undefined);
  if (!cached) {
    try { return await fetch(request); } catch { return incompleteShell(); }
  }
  // Avoid parsing/checking a cached shell before a successful online response.
  let fallback;
  const getFallback = () => fallback ??= offlineShell();
  if (self.navigator?.onLine === false) return getFallback();

  // A device can have a link but no Internet. Do not stall an installed app's
  // launch indefinitely while waiting for a failing connection.
  const controller = new AbortController();
  let timer;
  const deadline = new Promise((resolve) => {
    timer = setTimeout(() => {
      resolve(getFallback());
      controller.abort();
    }, NAVIGATION_TIMEOUT_MS);
  });
  const network = (async () => {
    try {
      const response = await fetch(request, { signal: controller.signal });
      if (response.status >= 500 || response.type === "error") return getFallback();
      // The small, public SSR shell can arrive in chunks. A stalled body must
      // not leave the installed app on a blank page after headers arrived.
      // Preserve non-success/auth responses; never substitute cached content
      // for a live 401, 403, redirect, or other deliberate access decision.
      if (response.ok && !response.redirected) await response.clone().arrayBuffer();
      return response;
    } catch {
      return getFallback();
    }
  })();
  try {
    return await Promise.race([network, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    const response = await fetch("/", { cache: "reload", credentials: "omit" });
    if (!response.ok || response.redirected || !response.headers.get("Content-Type")?.includes("text/html")) {
      throw new Error("Public shell unavailable.");
    }
    const html = await response.clone().text();
    const { required, optional } = shellAssets(html);
    if (!containsScript(required)) {
      throw new Error("Public shell scripts unavailable.");
    }
    // Required code/styles must all succeed before publishing the shell. A
    // missing optional icon alone must not prevent offline app installation.
    await cache.addAll([...required].map((url) => new Request(url, { credentials: "omit" })));
    await cache.put("/", response);
    await Promise.allSettled([...optional].map(async (url) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), NAVIGATION_TIMEOUT_MS);
      try {
        const icon = await fetch(url, { credentials: "omit", signal: controller.signal });
        if (icon.ok) await cache.put(url, icon);
      } finally {
        clearTimeout(timer);
      }
    }));
    // Activate normally after older tabs close. Keep their hashed chunks usable while they play.
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith("dc-podcast-shell-") && key !== SHELL_CACHE && key !== PREVIOUS_SHELL_CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || request.headers.has("range")) return;
  if (request.mode === "navigate" && url.pathname === "/" && (!url.search || url.search === "?view=downloads" || url.search === "?view=search")) {
    event.respondWith(navigatePublic(request));
    return;
  }
  if (staticAsset(url.pathname)) {
    event.respondWith((async () => {
      if (await fromEmbed(event)) return fetch(request, { cache: "no-store" });
      const cache = await caches.open(SHELL_CACHE);
      const cached = await cache.match(request);
      if (cached) return cached;
      const previous = await previousMatch(request);
      if (previous) return previous;
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone()).catch(() => {});
      return response;
    })());
  }
});

