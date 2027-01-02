import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { once } from "node:events";
import { test, expect } from "@playwright/test";

test("dedicated embed worker survives a new offline document without caching private routes or overriding live denials", async ({ page }) => {
  const worker = await readFile("public/embed/study-desktop-sw.js");
  const doc = "/embed/study-desktop", script = "/_next/static/embed-test.js";
  const shell = '<!doctype html><script src="'+script+'"></script><h1>Public listener</h1>';
  let deny = false;
  const server = createServer((req,res) => {
    if (req.url === doc+"-sw.js") { res.writeHead(200,{"Content-Type":"application/javascript","Cache-Control":"no-store"}); return res.end(worker); }
    if (req.url === script) { res.writeHead(200,{"Content-Type":"application/javascript"}); return res.end("window.loadedEmbed=true;"); }
    if (req.url === doc && !deny) { res.writeHead(200,{"Content-Type":"text/html","Content-Security-Policy":"frame-ancestors https://study-desktop-dc.vercel.app; default-src 'self'; script-src 'self'","Cache-Control":"no-store"}); return res.end(shell); }
    res.writeHead(403,{"Content-Type":"text/html","X-Frame-Options":"DENY","Cache-Control":"no-store"}); res.end("<h1>Denied</h1>");
  });
  server.listen(0,"127.0.0.1"); await once(server,"listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error("fixture address unavailable");
  const origin = "http://127.0.0.1:"+address.port;
  try {
    await page.goto(origin+doc);
    await page.evaluate(async () => { await navigator.serviceWorker.register("/embed/study-desktop-sw.js",{scope:"/embed/study-desktop"}); await navigator.serviceWorker.ready; });
    await page.waitForFunction(() => navigator.serviceWorker.controller?.scriptURL.endsWith("/embed/study-desktop-sw.js"));
    await page.context().setOffline(true);
    try {
      expect((await page.reload())?.fromServiceWorker()).toBe(true);
      await expect(page.getByRole("heading",{name:"Public listener"})).toBeVisible();
      await page.waitForFunction(() => (window as Window & { loadedEmbed?: boolean }).loadedEmbed === true);
    } finally { await page.context().setOffline(false); }
    deny = true;
    expect((await page.reload())?.status()).toBe(403);
    await expect(page.getByRole("heading",{name:"Denied"})).toBeVisible();
    expect((await page.goto(origin+doc+"?private=1"))?.status()).toBe(403);
    expect((await page.goto(origin+"/admin"))?.status()).toBe(403);
    const entries = await page.evaluate(async () => {
      const cache = await caches.open("dc-podcast-embed-shell-v1");
      return (await cache.keys()).map(request => new URL(request.url).pathname).sort();
    });
    expect(entries).toEqual([script,doc].sort());
    // An evicted required script must never yield a misleading cached app.
    await page.evaluate(async path => (await caches.open("dc-podcast-embed-shell-v1")).delete(path),script);
    await page.context().setOffline(true);
    try {
      expect((await page.goto(origin+doc))?.status()).toBe(503);
      await expect(page.getByRole("heading",{name:"Pod offline"})).toBeVisible();
    } finally { await page.context().setOffline(false); }
  } finally { server.closeAllConnections(); server.close(); }
});
