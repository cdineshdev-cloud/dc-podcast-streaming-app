import { expect, test, type Locator, type Page } from "@playwright/test";

const names = ["Home", "Search", "Library", "Downloads"] as const;
const themes = ["Retro", "Light", "Dark", "System", "Focus", "Sketch", "Dusk"] as const;

// The pseudo-element is the painted capsule; the parent reserves the safe
// area and is larger. Measure both rather than accepting the parent bounds.
async function geometry(nav:Locator,mobile:boolean){
 return nav.evaluate((el,mobile)=>{
  const r=el.getBoundingClientRect(),s=getComputedStyle(el),p=getComputedStyle(el,"::before");
  const n=(v:string)=>Number.parseFloat(v)||0;
  const capsule=mobile?{left:r.left+n(p.left),right:r.right-n(p.right),top:r.top+n(p.top),bottom:r.bottom-n(p.bottom)}:{left:r.left,right:r.right,top:r.top,bottom:r.bottom};
  const buttons=[...el.querySelectorAll("button")].map(b=>{
   const q=b.getBoundingClientRect(),style=getComputedStyle(b),label=b.querySelector("span"),l=label?.getBoundingClientRect(),hit=document.elementFromPoint(q.left+q.width/2,q.top+q.height/2);
   return {name:b.innerText.trim(),active:b.getAttribute("aria-current")==="page",width:q.width,height:q.height,left:q.left,right:q.right,top:q.top,bottom:q.bottom,hit:!!hit&&b.contains(hit),labelFits:!l||(l.left>=q.left-.1&&l.right<=q.right+.1&&l.top>=q.top-.1&&l.bottom<=q.bottom+.1),color:style.color,fontSize:n(style.fontSize)};
  });
  return {capsule,buttons,overflow:document.documentElement.scrollWidth>innerWidth+1,background:mobile?p.backgroundColor:s.backgroundColor,filter:mobile?p.backdropFilter:s.backdropFilter,width:innerWidth,height:innerHeight};
 },mobile);
}

async function pickTheme(page:Page,theme:string){
 await page.locator(".topbar-actions").getByRole("button",{name:"Choose theme"}).click();
 const d=page.getByRole("dialog",{name:"Choose theme"});
 await d.getByRole("button",{name:theme,exact:true}).click();
 await expect(d.getByRole("button",{name:theme,exact:true})).toHaveAttribute("aria-pressed","true");
 await d.getByRole("button",{name:"Close theme picker"}).click();await expect(d).not.toBeVisible();
}

// Compare real screenshot padding pixels to the actual computed label ink.
async function contrast(page:Page,nav:Locator){
 const data=(await page.screenshot({animations:"disabled"})).toString("base64");
 return nav.evaluate(async(el,data)=>{
  const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:"image/png"}));
  const canvas=new OffscreenCanvas(bitmap.width,bitmap.height),ctx=canvas.getContext("2d",{willReadFrequently:true})!;
  ctx.drawImage(bitmap,0,0);bitmap.close();const scale=canvas.width/innerWidth;
  const rgb=(v:string)=>v.match(/[\d.]+/g)?.slice(0,3).map(Number)??[];
  const lum=(v:number[])=>v.map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((a,x,i)=>a+x*[.2126,.7152,.0722][i],0);
  const ratio=(a:number[],b:number[])=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
  return [...el.querySelectorAll("button")].map(b=>{const r=b.getBoundingClientRect(),ink=rgb(getComputedStyle(b).color);
   const pixels=[.25,.5,.75].map(f=>Array.from(ctx.getImageData(Math.floor((r.left+r.width*f)*scale),Math.floor((r.bottom-6)*scale),1,1).data).slice(0,3));
   return {name:b.innerText.trim(),contrast:Math.min(...pixels.map(p=>ratio(ink,p))),ink,pixels};
  });
 },data);
}

test("public navigation glass contains every selected control and retains accessible themes",async({page,baseURL},testInfo)=>{
 test.setTimeout(180_000);
 const mobile=testInfo.project.name==="mobile-chromium",origin=new URL(baseURL!).origin;
 // Never make real audio, provider, catalog, API or auth requests.
 await page.route("**/*",r=>{const req=r.request(),u=new URL(req.url());if(u.origin===origin&&u.pathname==="/api/youtube"&&req.method()==="GET")return r.fulfill({json:{visible:false,available:false}});return u.origin===origin&&!u.pathname.startsWith("/api/")&&req.resourceType()!=="media"?r.continue():r.abort()});
 await page.emulateMedia({colorScheme:"light",reducedMotion:"reduce",forcedColors:"none"});await page.goto("/");
 await expect(page.getByRole("heading",{name:"Playlists",exact:true})).toBeVisible();
 const nav=page.getByRole("navigation",{name:mobile?"Mobile navigation":"Main navigation",exact:true});await expect(nav).toBeVisible();

 async function verify(theme:string,width:number,paint:boolean,solid=false){
  for(const name of names){
   const button=nav.getByRole("button",{name,exact:true});await(mobile?button.tap():button.click());await expect(button).toHaveAttribute("aria-current","page");
   const g=await geometry(nav,mobile);console.log("POD_NAV_GEOMETRY",JSON.stringify({theme,requestedWidth:width,active:name,mobile,...g}));
   expect(g.overflow).toBe(false);expect(g.buttons).toHaveLength(4);expect(g.buttons.filter(b=>b.active).map(b=>b.name)).toEqual([name]);
   for(const b of g.buttons){
    expect(b.width).toBeGreaterThanOrEqual(43.9);expect(b.height).toBeGreaterThanOrEqual(43.9);expect(b.hit).toBe(true);expect(b.labelFits).toBe(true);
    if(mobile){
     expect(b.top-g.capsule.top).toBeGreaterThanOrEqual(4.9);expect(g.capsule.bottom-b.bottom).toBeGreaterThanOrEqual(4.9);
     expect(b.left-g.capsule.left).toBeGreaterThanOrEqual(3.9);expect(g.capsule.right-b.right).toBeGreaterThanOrEqual(3.9);expect(b.fontSize).toBeGreaterThanOrEqual(11);
    }
   }
   if(mobile){
    expect(Math.max(...g.buttons.map(b=>b.width))-Math.min(...g.buttons.map(b=>b.width))).toBeLessThanOrEqual(.1);
    if(solid){expect(g.filter).toBe("none");expect(g.background).not.toMatch(/rgba\(/);}
    else{expect(g.filter).toMatch(/blur\(/);expect(g.background).toMatch(/rgba\(/);}
   }
   if(paint&&name==="Home"){
    const samples=await contrast(page,nav);console.log("POD_NAV_CONTRAST",JSON.stringify({theme,width,samples}));
    for(const item of samples)expect(item.contrast,theme+" "+item.name+" actual label contrast").toBeGreaterThanOrEqual(4.5);
    await page.screenshot({path:testInfo.outputPath(theme+"-"+width+"-home.png"),animations:"disabled"});
   }
  }
 }
 if(mobile){
  for(const width of [320,390,412]){
   await page.setViewportSize({width,height:844});
   for(const theme of width===390?themes:themes.slice(0,4)){await pickTheme(page,theme);await verify(theme,width,true);}
  }
  // Explicit CDP override of real CSS env values, not a physical device.
  await page.setViewportSize({width:844,height:390});await pickTheme(page,"Retro");const cdp=await page.context().newCDPSession(page);
  try{
   await cdp.send("Emulation.setSafeAreaInsetsOverride",{insets:{left:32,right:20,top:16,bottom:20}});
   await expect(nav).toHaveCSS("padding-left","40px");await expect(nav).toHaveCSS("padding-right","28px");await expect(nav).toHaveCSS("padding-bottom","30px");
   await verify("Retro safe cutout",844,false);const g=await geometry(nav,true);expect(g.capsule.bottom).toBeLessThanOrEqual(g.height-25);
  }finally{await cdp.send("Emulation.setSafeAreaInsetsOverride",{insets:{left:0,right:0,top:0,bottom:0}});await cdp.detach();}
  await page.setViewportSize({width:390,height:844});await page.emulateMedia({forcedColors:"active"});await verify("Retro forced colors",390,false,true);
 }else{
  await page.setViewportSize({width:1280,height:900});await expect(page.getByRole("navigation",{name:"Mobile navigation"})).not.toBeVisible();
  for(const theme of themes){await pickTheme(page,theme);await verify(theme,1280,false);}
 }
});

