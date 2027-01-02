import { expect, test } from "@playwright/test";
const path="/embed/study-desktop", parent="https://study-desktop-dc.vercel.app";

test("only canonical listener GET/HEAD can be framed; private and non-document variants remain denied",async({request})=>{
  for(const method of ["GET","HEAD"]){
    const r=await request.fetch(path,{method,maxRedirects:0});
    expect(r.status()).toBe(200);expect(r.headers()["x-frame-options"]).toBeUndefined();
    const csp=r.headers()["content-security-policy"];
    expect(csp).toContain("frame-ancestors "+parent+";");
    expect(csp).toContain("worker-src 'self'");expect(csp.split(";").map(directive => directive.trim()).find(directive => directive.startsWith("frame-src "))).toBe("frame-src https://www.youtube.com https://www.youtube-nocookie.com");expect(csp).toContain("form-action 'none'");
    expect(r.headers()["cache-control"]).toContain("no-store");
  }
  const variants:[string,{method?:string,headers?:Record<string,string>}][]=[
    ["/",{}],["/admin",{}],["/api/admin/content",{}],["/api/auth/session",{}],
    [path+"?a=1",{}],[path+"?_rsc=test",{}],["/Embed/Study-Desktop",{}],
    [path,{method:"POST"}],[path,{headers:{RSC:"1"}}],
    [path,{headers:{"next-router-state-tree":"[]"}}],[path,{headers:{"next-router-prefetch":"1"}}],
    [path,{headers:{"next-router-segment-prefetch":"1"}}],[path,{headers:{Purpose:"prefetch"}}],
    [path,{headers:{"Sec-Purpose":"prefetch;prerender"}}]
  ];
  for(const [url,opts] of variants){
    const r=await request.fetch(url,{...opts,maxRedirects:0});
    expect(r.headers()["x-frame-options"],url+" "+JSON.stringify(opts)).toBe("DENY");
    expect(r.headers()["content-security-policy"]||"").not.toContain("frame-ancestors "+parent);
    if(url.startsWith("/api/admin")||url.startsWith("/api/auth"))expect(r.headers()["cache-control"]).toContain("no-store");
  }
});

