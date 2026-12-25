// @vitest-environment node
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const origin="https://dc-podcast-streaming-app.vercel.app";
function worker(){
  const handlers=new Map<string,(evt:unknown)=>void>();
  const fetch=vi.fn(async()=>new Response("network"));
  const cached=new Response("standalone cached");
  const cache={match:vi.fn(async()=>cached),put:vi.fn()};
  const caches={open:vi.fn(async()=>cache),keys:vi.fn(async()=>[])};
  const clients={get:vi.fn(async(id:string)=>({url:origin+(id==="embedded"?"/embed/study-desktop":"/")}))};
  const self={location:{origin},clients,addEventListener:(event:string,fn:(evt:unknown)=>void)=>handlers.set(event,fn)};
  runInNewContext(readFileSync("public/sw.js","utf8"),{self,URL,fetch,caches,Request,Response,AbortController,setTimeout,clearTimeout});
  const request=(path:string,clientId="",referrer="",mode="cors")=>{
    const respondWith=vi.fn();
    handlers.get("fetch")!({request:{url:origin+path,method:"GET",mode,referrer,headers:new Headers()},clientId,respondWith});
    return respondWith;
  };
  return {request,fetch,cache,caches,clients};
}
describe("embedded listener service-worker isolation",()=>{
  it("does not intercept embed navigation, even with queries",()=>{
    const w=worker();
    expect(w.request("/embed/study-desktop","","","navigate")).not.toHaveBeenCalled();
    expect(w.request("/embed/study-desktop?other=1","","","navigate")).not.toHaveBeenCalled();
  });
  it("bypasses both standalone cache reads and writes for an embed client or referrer",async()=>{
    for(const [client,ref] of [["embedded",""],["",origin+"/embed/study-desktop"],["",origin+"/embed/study-desktop/"]]){
      const w=worker();const respond=w.request("/_next/static/a.js",client,ref);const result=await respond.mock.calls[0][0];
      expect(await result.text()).toBe("network");expect(w.fetch).toHaveBeenCalledWith(expect.anything(),{cache:"no-store"});
      expect(w.caches.open).not.toHaveBeenCalled();expect(w.cache.put).not.toHaveBeenCalled();
    }
  });
  it("retains normal offline cache behavior for standalone clients",async()=>{
    const w=worker();const respond=w.request("/_next/static/a.js","standalone");
    expect(await (await respond.mock.calls[0][0]).text()).toBe("standalone cached");
    expect(w.cache.match).toHaveBeenCalledOnce();expect(w.fetch).not.toHaveBeenCalled();
  });
});
