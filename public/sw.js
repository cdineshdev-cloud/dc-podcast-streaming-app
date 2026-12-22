const SHELL_CACHE = "dc-podcast-shell-v7";
const PREVIOUS_SHELL_CACHE = "dc-podcast-shell-v6";
const NAVIGATION_TIMEOUT_MS = 2500;
const STATIC_PREFIXES = ["/_next/static/", "/icons/"];
const staticAsset = (path) => STATIC_PREFIXES.some((prefix) => path.startsWith(prefix));

async function previousMatch(request) {
  if (!(await caches.keys()).includes(PREVIOUS_SHELL_CACHE)) return undefined;
  return (await caches.open(PREVIOUS_SHELL_CACHE)).match(request);
}

async function publicShell() {
  const current = await caches.open(SHELL_CACHE);
  return (await current.match("/")) || previousMatch("/");
}

async function navigatePublic(request) {
  const fallback = await publicShell().catch(() => undefined);
  if (!fallback) return fetch(request);
  if (self.navigator?.onLine === false) return fallback;

  // A device can have a link but no Internet. Do not stall an installed app's
  // launch indefinitely while waiting for a failing connection.
  const controller = new AbortController();
  let timer;
  const deadline = new Promise((resolve) => {
    timer = setTimeout(() => {
      resolve(fallback);
      controller.abort();
    }, NAVIGATION_TIMEOUT_MS);
  });
  const network = (async () => {
    try {
      const response = await fetch(request, { signal: controller.signal });
      if (response.status >= 500 || response.type === "error") return fallback;
      // The small, public SSR shell can arrive in chunks. A stalled body must
      // not leave the installed app on a blank page after headers arrived.
      // Preserve non-success/auth responses; never substitute cached content
      // for a live 401, 403, redirect, or other deliberate access decision.
      if (response.ok && !response.redirected) await response.clone().arrayBuffer();
      return response;
    } catch {
      return fallback;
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
    const required = new Set();
    const optional = new Set();
    for (const [, value] of html.matchAll(/(?:src|href)="(\/[^"]+)"/g)) {
      const url = new URL(value, self.location.origin);
      if (url.origin !== self.location.origin) continue;
      if (url.pathname.startsWith("/_next/static/")) required.add(url.href);
      else if (url.pathname.startsWith("/icons/")) optional.add(url.href);
    }
    if (![...required].some((url) => new URL(url).pathname.endsWith(".js"))) {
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
