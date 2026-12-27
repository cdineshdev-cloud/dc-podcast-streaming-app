/** Native partial-shell eviction fixture. Exact Pod SW; synthetic HTML/CSS/JS
 * only, no audio, user records, production endpoints or external network.
 * POD_SHELL_EXPECT=baseline|safe (default baseline) selects acceptance mode.
 * POD_SHELL_REPORT=path.json (optional), first arg exact public/sw.js.
 * Explicit opt-in; no default CI/browser launch in preparation.
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, writeFile, mkdir, statfs } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { tmpdir, freemem } from "node:os";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
assert.equal(process.env.POD_SHELL_ALLOW, "YES", "Disposable synthetic fixture opt-in required");
const expected = process.env.POD_SHELL_EXPECT || "baseline";
assert.ok(["baseline", "safe"].includes(expected));
const workerPath = resolve(process.argv[2] || "public/sw.js"), sw = await readFile(workerPath, "utf8");
const current = sw.match(/const SHELL_CACHE = "([^"]+)"/)?.[1], previous = sw.match(/const PREVIOUS_SHELL_CACHE = "([^"]+)"/)?.[1];
assert.ok(current?.startsWith("dc-podcast-shell-") && previous?.startsWith("dc-podcast-shell-") && current !== previous);
const MiB = 1024 * 1024;
const available = async () => { try { const m = (await readFile("/proc/meminfo", "utf8")).match(/^MemAvailable:\s+(\d+) kB$/m); return m ? Number(m[1]) * 1024 : freemem(); } catch { return freemem(); } };
const initialRam = await available(), fs = await statfs(tmpdir()), disk = Number(fs.bavail) * Number(fs.bsize);
const report = { expected, workerSha: createHash("sha256").update(sw).digest("hex"), current, previous, status: "started", ramBefore: initialRam, availableDisk: disk, phases: {}, limitations: ["Synthetic loopback shell with directly referenced JS/CSS; not production app or full Next transitive bundle", "No real audio, Firebase, B2, user data or paid service", "Physical origin stop plus context offline; expected failed repair attempts may be observed, never claim zero attempts"] };
const publish = async () => { if (process.env.POD_SHELL_REPORT) { const file = resolve(process.env.POD_SHELL_REPORT); await mkdir(dirname(file), { recursive: true }); await writeFile(file, JSON.stringify(report, null, 2) + "\n"); } console.log(JSON.stringify(report, null, 2)); };
if (initialRam < 3072 * MiB || disk < 512 * MiB) { report.status = "guarded"; report.reason = "Host RAM/disk reserve"; await publish(); process.exit(0); }
const jsPath = "/_next/static/pod-fixture-a.js", cssPath = "/_next/static/pod-fixture-a.css";
const html = '<!doctype html><html lang="en"><meta charset="utf-8"><head><link rel="stylesheet" href="' + cssPath + '"></head><body><main id="boot">Loading synthetic Pod shell</main><script defer src="' + jsPath + '"></script></body></html>';
const script = 'document.getElementById("boot").textContent="Ready synthetic Pod shell";document.documentElement.dataset.syntheticReady="yes";';
const style = "#boot{color:rgb(10,20,30);}";
const markerCache = "dc-podcast-audio-v1", markerPath = "/synthetic-non-audio-marker", markerText = "SYNTHETIC CACHE SENTINEL ONLY (NOT AUDIO)";
const row = { episodeId: "synthetic-only", audioUrl: markerPath, title: "Synthetic download metadata sentinel", downloadedAt: "2000-01-01T00:00:00.000Z", size: markerText.length, status: "complete" };
const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" };
let mode = "ok", phase = "install";
const arrivals = [], browserEvents = [], browserByRequest = new WeakMap(), offsite = [], pageErrors = [];
const server = createServer((req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  arrivals.push({ phase, path, method: req.method, mode });
  const send = (status, type, body, extra = {}) => { res.writeHead(status, { ...headers, "Content-Type": type, ...extra }); res.end(body); };
  if (req.method !== "GET") return send(405, "text/plain", "Unsupported");
  if (path === "/sw.js") return send(200, "text/javascript", sw, { "Service-Worker-Allowed": "/" });
  if (path === jsPath) return send(200, "text/javascript", script);
  if (path === cssPath) return send(200, "text/css", style);
  if (path === "/blocked-target") return send(403, "text/html", "<main>synthetic redirect target forbidden</main>");
  if (path !== "/") return send(404, "text/plain", "Not found");
  if (mode === "redirect") return send(307, "text/html", "", { Location: "/blocked-target" });
  if (mode === "unauthorized") return send(401, "text/html", "<main>synthetic unauthorized</main>");
  if (mode === "forbidden") return send(403, "text/html", "<main>synthetic forbidden</main>");
  if (mode === "error") return send(503, "text/html", "<main>synthetic unavailable</main>");
  return send(200, "text/html", html);
});
const listen = async port => new Promise((ok, bad) => { const fail = e => bad(e); server.once("error", fail); server.listen(port, "127.0.0.1", () => { server.off("error", fail); ok(); }); });
const stop = async () => { if (server.listening) await new Promise((ok, bad) => { server.close(e => e ? bad(e) : ok()); server.closeAllConnections?.(); }); assert.equal(server.listening, false); };
await listen(0);
const port = server.address().port, origin = "http://127.0.0.1:" + port, root = origin + "/";
const req = createRequire(import.meta.url), { chromium } = req(process.env.POD_PLAYWRIGHT_MODULE || "playwright");
let browser, context, page, monitor, guardBusy = false, guardTripped = false;
const guard = async () => { if (await available() < 2560 * MiB) throw Object.assign(Error("RAM safety floor"), { guarded: true }); };
function track(request) {
  let item = browserByRequest.get(request);
  if (item) return item;
  const url = request.url();
  if (!/^https?:/.test(url)) return null;
  if (new URL(url).origin !== origin) offsite.push(url);
  item = { phase, url, source: request.serviceWorker()?.url() ? "service-worker" : request.isNavigationRequest() ? "navigation" : "page-or-browser", resourceType: request.resourceType(), status: null, fromServiceWorker: null, failure: null };
  browserByRequest.set(request, item); browserEvents.push(item); return item;
}
const seedSentinels = async () => page.evaluate(async ({ markerCache, markerPath, markerText, row }) => {
  const cache = await caches.open(markerCache); await cache.put(markerPath, new Response(markerText, { headers: { "Content-Type": "text/plain" } }));
  const db = await new Promise((ok, bad) => { const r = indexedDB.open("dc-podcast-listener-v1", 1); r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); r.onupgradeneeded = () => { for (const name of ["episodeState", "downloads"]) r.result.createObjectStore(name, { keyPath: "episodeId" }); r.result.createObjectStore("preferences"); }; });
  try { await new Promise((ok, bad) => { const tx = db.transaction("downloads", "readwrite"); tx.objectStore("downloads").add(row); tx.oncomplete = ok; tx.onabort = () => bad(tx.error); }); } finally { db.close(); }
}, { markerCache, markerPath, markerText, row });
const sentinelSnapshot = async () => page.evaluate(async ({ markerCache, markerPath }) => {
  const marker = await (await (await caches.open(markerCache)).match(markerPath))?.text();
  const db = await new Promise((ok, bad) => { const r = indexedDB.open("dc-podcast-listener-v1"); r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); r.onupgradeneeded = () => { r.transaction.abort(); bad(Error("unexpected metadata creation")); }; });
  try { const records = await new Promise((ok, bad) => { const r = db.transaction("downloads").objectStore("downloads").getAll(); r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); }); return { marker, records }; } finally { db.close(); }
}, { markerCache, markerPath });
const putFixtureAsset = (cacheName, path, body, type) => page.evaluate(async ({ cacheName, path, body, type }) => { await (await caches.open(cacheName)).put(path, new Response(body, { headers: { "Content-Type": type } })); }, { cacheName, path, body, type });
const deleteAsset = async (path, both = true) => page.evaluate(async ({ current, previous, path, both }) => { for (const name of both ? [current, previous] : [current]) if ((await caches.keys()).includes(name)) await (await caches.open(name)).delete(path); }, { current, previous, path, both });
const assetPresence = () => page.evaluate(async ({ current, previous, jsPath, cssPath }) => { const names = await caches.keys(), out = {}; for (const name of [current, previous]) { const c = names.includes(name) ? await caches.open(name) : null; out[name] = { js: !!await c?.match(jsPath), css: !!await c?.match(cssPath), root: !!await c?.match("/") }; } return out; }, { current, previous, jsPath, cssPath });
async function verifyOffline(label, response, expectedStatus, before) {
  assert.equal(response.status(), expectedStatus); assert.equal(response.fromServiceWorker(), true);
  assert.equal(server.listening, false); assert.equal(arrivals.length, before, JSON.stringify(arrivals.slice(before)));
  const events = browserEvents.filter(e => e.phase === label);
  assert.ok(events.some(e => e.url === root && e.resourceType === "document" && e.status === expectedStatus && e.fromServiceWorker === true));
  assert.deepEqual(events.filter(e => e.status !== null && e.status >= 200 && e.status < 400 && e.fromServiceWorker !== true), []);
  assert.deepEqual(offsite, []);
  return events;
}
const readyMarker = async () => { await page.waitForFunction(() => document.getElementById("boot")?.textContent === "Ready synthetic Pod shell"); assert.equal(await page.locator("#boot").evaluate(el => getComputedStyle(el).color), "rgb(10, 20, 30)"); };
async function offlineComplete(label) {
  phase = label; const before = arrivals.length, response = await page.goto(root);
  await readyMarker(); const events = await verifyOffline(label, response, 200, before);
  report.phases[label] = { status: 200, marker: true, assets: await assetPresence(), events };
}
async function offlinePartial(label, missingPath) {
  phase = label; const before = arrivals.length, response = await page.goto(root);
  if (expected === "baseline") {
    assert.equal(response.status(), 200); // exact current defect, not desired product behavior
    if (missingPath === jsPath) { assert.equal(await page.locator("#boot").innerText(), "Loading synthetic Pod shell"); assert.equal(await page.locator("html").getAttribute("data-synthetic-ready"), null); }
    else { await page.waitForFunction(() => document.getElementById("boot")?.textContent === "Ready synthetic Pod shell"); assert.notEqual(await page.locator("#boot").evaluate(el => getComputedStyle(el).color), "rgb(10, 20, 30)"); }
    await page.waitForFunction(() => document.readyState === "complete");
  } else {
    assert.equal(response.status(), 503); assert.match(await page.locator("body").innerText(), /reconnect/i); assert.match(await page.locator("body").innerText(), /download|saved|offline/i);
    assert.equal(await page.locator("#boot").count(), 0, "Incomplete shell must not masquerade as ready");
  }
  const events = await verifyOffline(label, response, expected === "baseline" ? 200 : 503, before);
  if (expected === "baseline") assert.ok(events.some(e => e.url === origin + missingPath && e.failure), "Missing required asset did not produce an observed failed request");
  report.phases[label] = { status: response.status(), body: (await page.locator("body").innerText()).slice(0, 400), assets: await assetPresence(), events };
}
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.POD_CHROMIUM });
  context = await browser.newContext({ viewport: { width: 800, height: 600 }, serviceWorkers: "allow" });
  monitor = setInterval(async () => { if (guardBusy || guardTripped) return; guardBusy = true; try { const ram = await available(); if (ram < 2560 * MiB) { guardTripped = true; report.guardTripAvailable = ram; clearInterval(monitor); await context.close().catch(() => {}); await browser.close().catch(() => {}); } } finally { guardBusy = false; } }, 500);
  context.on("request", track); context.on("response", r => { const e = track(r.request()); if (e) { e.status = r.status(); e.fromServiceWorker = r.fromServiceWorker(); } }); context.on("requestfailed", r => { const e = track(r); if (e) e.failure = r.failure()?.errorText ?? "failed"; });
  page = await context.newPage(); page.setDefaultTimeout(30000); page.on("pageerror", e => pageErrors.push(e.message));
  await page.goto(root); await readyMarker(); await seedSentinels();
  // Upgrade from an older shell without touching separately stored downloads.
  // Keep only the exact prior shell; older shell names can be discarded.
  await page.evaluate(async previous=>{
    await (await caches.open(previous)).put("/synthetic-old-shell-marker",new Response("previous shell"));
    await (await caches.open("dc-podcast-shell-obsolete-fixture")).put("/synthetic-obsolete-shell-marker",new Response("obsolete shell"));
  },previous);
  await page.evaluate(async () => { await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }); await navigator.serviceWorker.ready; });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const migrated=await page.evaluate(()=>caches.keys());
  assert.ok(migrated.includes(previous),"Previous shell cache retained for old hashed assets");
  assert.ok(migrated.includes(markerCache),"Audio cache retained");
  assert.ok(!migrated.includes("dc-podcast-shell-obsolete-fixture"),"Only obsolete shell names removed");
  report.migratedCacheNames=migrated;
  const initial = await assetPresence(); assert.deepEqual(initial[current], { js: true, css: true, root: true });
  const sentinel = await sentinelSnapshot(); assert.deepEqual(sentinel, { marker: markerText, records: [row] });
  report.initial = { assets: initial, sentinel }; await guard();
  // Real offline boundary: this local server has no pending asynchronous
  // reads; stop all listeners before cold navigations and keep the same port.
  await stop(); await context.setOffline(true); await offlineComplete("offline-complete");
  // Exact same hashed URL can legitimately be served by previous shell cache.
  await putFixtureAsset(previous, jsPath, script, "text/javascript"); await deleteAsset(jsPath, false);
  await offlineComplete("offline-previous-asset"); await putFixtureAsset(current, jsPath, script, "text/javascript");
  await deleteAsset(jsPath); await offlinePartial("offline-missing-js", jsPath); await putFixtureAsset(current, jsPath, script, "text/javascript");
  await deleteAsset(cssPath); await offlinePartial("offline-missing-css", cssPath);
  // Keep CSS missing while checking live access decisions; no cached shell
  // must substitute a 401/403/redirect. The root cache remains public only.
  await listen(port); await context.setOffline(false);
  for (const statusMode of ["unauthorized", "forbidden", "redirect"]) {
    mode = statusMode; phase = "online-" + statusMode;
    const response = await page.goto(root); const status = statusMode === "unauthorized" ? 401 : 403;
    assert.equal(response.status(), status);
    assert.match(await page.locator("body").innerText(), new RegExp("synthetic " + (statusMode === "redirect" ? "redirect target forbidden" : statusMode)));
    const cached = await page.evaluate(async current => (await (await caches.open(current)).match("/"))?.text(), current);
    assert.equal(cached, html, "Live access decision must not replace cached public root");
    report.phases[phase] = { status, body: await page.locator("body").innerText(), url: page.url() };
  }
  mode = "ok"; phase = "online-repair"; const repairBefore = arrivals.length;
  const repaired = await page.goto(root); assert.equal(repaired.status(), 200); await readyMarker();
  assert.ok(arrivals.slice(repairBefore).some(a => a.path === cssPath), "Missing CSS did not fetch online");
  assert.equal((await assetPresence())[current].css, true);
  report.phases[phase] = { status: 200, arrivals: arrivals.slice(repairBefore), assets: await assetPresence() };
  // Complete cache must remain usable on a transient server error.
  mode = "error"; phase = "online-server-error"; const fallback = await page.goto(root); assert.equal(fallback.status(), 200); assert.equal(fallback.fromServiceWorker(), true); await readyMarker();
  report.phases[phase] = { status: 200, cachedFallback: true };
  await stop(); await context.setOffline(true); await offlineComplete("offline-recovered");
  const final = await sentinelSnapshot(); assert.deepEqual(final, sentinel, "Synthetic download metadata/cache marker changed");
  report.final = { assets: await assetPresence(), sentinel: final }; assert.deepEqual(offsite, []); assert.deepEqual(pageErrors, []);
  report.offsite = offsite; report.pageErrors = pageErrors; report.status = "complete"; await guard();
} catch (e) {
  report.status = e.guarded || guardTripped ? "guarded" : "failed";
  report.error = guardTripped ? "Disposable browser stopped at RAM floor" : String(e.stack || e);
  report.recentArrivals = arrivals.slice(-20); report.recentBrowserEvents = browserEvents.slice(-20);
  if (report.status === "failed") process.exitCode = 1;
} finally {
  clearInterval(monitor); await context?.close().catch(() => {}); await browser?.close().catch(() => {}); await stop(); await publish();
}

