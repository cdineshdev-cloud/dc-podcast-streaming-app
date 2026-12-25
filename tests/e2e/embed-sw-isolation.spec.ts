import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { once } from "node:events";
import { test, expect } from "@playwright/test";

test("actual standalone service worker preserves its shell while embed static fetch bypasses same-controller cache", async ({ page }) => {
  const sw=await readFile("public/sw.js");
  let embedAssetRequests=0;
  const server=createServer((req,res)=>{
    const path=new URL(req.url||"/","http://127.0.0.1").pathname;
    if(path==="/sw.js"){res.writeHead(200,{"Content-Type":"application/javascript","Cache-Control":"no-store"});return res.end(sw);}
    if(path==="/"){res.writeHead(200,{"Content-Type":"text/html"});return res.end('<!doctype html><script src="/_next/static/standalone.js"></script><p>synthetic standalone</p>');}
    if(path==="/embed/study-desktop"){res.writeHead(200,{"Content-Type":"text/html","Cache-Control":"no-store","Referrer-Policy":"no-referrer"});return res.end("<!doctype html><p>synthetic embed</p>");}
    if(path==="/_next/static/standalone.js"){res.writeHead(200,{"Content-Type":"application/javascript"});return res.end("window.syntheticStandalone=true;");}
    if(path==="/_next/static/shared.js"){embedAssetRequests++;res.writeHead(200,{"Content-Type":"text/plain","Cache-Control":"no-store"});return res.end("network embed asset");}
    res.writeHead(404);res.end();
  });
  server.listen(0,"127.0.0.1");await once(server,"listening");
  const address=server.address();if(!address||typeof address==="string")throw new Error("fixture address missing");
  const origin="http://127.0.0.1:"+address.port;
  try{
    await page.goto(origin+"/");
    await page.evaluate(async()=>{
      await navigator.serviceWorker.register("/sw.js",{scope:"/"});
      await navigator.serviceWorker.ready;
      if(!navigator.serviceWorker.controller)await new Promise<void>(resolve=>navigator.serviceWorker.addEventListener("controllerchange",()=>resolve(),{once:true}));
    });
    const cacheBefore=await page.evaluate(async()=>{
      const keys=(await caches.keys()).sort(),shell=keys.find(x=>x.startsWith("dc-podcast-shell-"));if(!shell)throw Error("missing shell");
      const cache=await caches.open(shell);await cache.put("/_next/static/shared.js",new Response("standalone saved asset"));
      return {keys,shell,entries:(await cache.keys()).map(x=>x.url).sort()};
    });
    expect(await page.evaluate(async()=>await (await fetch("/_next/static/shared.js")).text())).toBe("standalone saved asset");
    expect(embedAssetRequests).toBe(0);
    const response=await page.goto(origin+"/embed/study-desktop");
    expect(response?.fromServiceWorker()).toBe(false);
    // Force same-origin top-level client here to prove bypass even when a browser
    // shares a root-scope controller with the embed. No-referrer forces client URL detection.
    expect(await page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
    expect(await page.evaluate(async()=>await (await fetch("/_next/static/shared.js",{referrerPolicy:"no-referrer"})).text())).toBe("network embed asset");
    expect(embedAssetRequests).toBe(1);
    const after=await page.evaluate(async shell=>{
      const cache=await caches.open(shell);return {keys:(await caches.keys()).sort(),shell,entries:(await cache.keys()).map(x=>x.url).sort(),shared:await (await cache.match("/_next/static/shared.js"))?.text()};
    },cacheBefore.shell);
    expect(after).toEqual({...cacheBefore,shared:"standalone saved asset"});
    await page.goto(origin+"/");
    expect(await page.evaluate(async()=>await (await fetch("/_next/static/shared.js")).text())).toBe("standalone saved asset");
    expect(embedAssetRequests).toBe(1);
  }finally{server.closeAllConnections();server.close();}
});
