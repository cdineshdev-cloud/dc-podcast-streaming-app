import { expect, test, type Locator } from "@playwright/test";
import { PODCAST_DISCOVERY_QUERY } from "../../src/lib/youtube-link";

test.use({ serviceWorkers: "block" });
const syntheticId = "synthetic01", nextId="synthetic02";
async function geometry(nav: Locator) {
  return nav.evaluate(el => ({
    overflow: document.documentElement.scrollWidth > innerWidth + 1,
    buttons: [...el.querySelectorAll("button")].map(button => {
      const r = button.getBoundingClientRect(), span = button.querySelector("span"), text = span?.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { name: button.innerText.trim(), width: r.width, height: r.height, label: text ? { width: text.width, left: text.left, right: text.right, scrollWidth: span?.scrollWidth } : null, buttonLeft: r.left, buttonRight: r.right, paddingInline: getComputedStyle(button).paddingInline, fontWeight: getComputedStyle(button).fontWeight, fontFamily: getComputedStyle(button).fontFamily,
        fit: !text || (text.left >= r.left - .1 && text.right <= r.right + .1 && text.width >= (span?.scrollWidth ?? 0) - 1),
        hit: !!hit && button.contains(hit), fontSize: parseFloat(getComputedStyle(button).fontSize) };
    }),
  }));
}
test("optional YouTube fits standalone and embedded navs; approved players stop when OFF", async ({ page, baseURL }, info) => {
  const mobile = info.project.name === "mobile-chromium", origin = new URL(baseURL!).origin;
  let enabled = true, metadataRequests = 0, visibilityRequests = 0, iframeRequests = 0;
  const external: string[] = [], errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.context().route("**/*", async route => {
    const r = route.request(), u = new URL(r.url());
    if (u.origin === origin && u.pathname === "/api/youtube/saved") return route.fulfill({ status: 200, json: { visible: false, items: [], isAdmin: false } });
    if (u.origin === origin && u.pathname === "/api/youtube") {
      if (r.method() === "GET") { visibilityRequests++; return route.fulfill({ json: { visible: enabled, available: enabled, contact: "privacy@example.invalid" } }); }
      const payload=r.postDataJSON();
      if(payload.action==="recommendations" && payload.query===PODCAST_DISCOVERY_QUERY) return route.fulfill({json:{results:[{id:syntheticId,title:"Recommended podcast fixture",channel:"Fixture"}]}});
      metadataRequests++;
      if(payload.action==="search"){expect(payload.query).toBe("synthetic fixtures");return route.fulfill({json:{results:[{id:syntheticId,title:"Synthetic video fixture",channel:"Fixture"},{id:nextId,title:"Synthetic next fixture",channel:"Fixture"}]}});}
      expect(payload.action).toBe("lookup");expect([syntheticId,nextId]).toContain(payload.id);
      return route.fulfill({ json: { id: payload.id, title: payload.id===syntheticId?"Synthetic video fixture":"Synthetic next fixture", approved: true } });
    }
    if(u.origin==="https://www.youtube.com"&&u.pathname==="/iframe_api")return route.fulfill({contentType:"application/javascript",body:`window.YT={Player:class{constructor(frame,options){this.state=2;this.rate=1;this.time=Number(new URL(frame.src).searchParams.get("start")||0);this.events=options.events;setTimeout(()=>this.events.onReady({target:this}),0)}getPlayerState(){return this.state}getCurrentTime(){return this.time}getDuration(){return 100}getPlaybackRate(){return this.rate}getAvailablePlaybackRates(){return [0.5,1,1.5,2]}playVideo(){this.state=1;this.events.onStateChange()}pauseVideo(){this.state=2;this.events.onStateChange()}seekTo(n){this.time=n}setPlaybackRate(n){this.rate=n;this.events.onPlaybackRateChange()}destroy(){}}}`});
    if (u.origin === "https://www.youtube.com" && [syntheticId,nextId].some(id=>u.pathname==="/embed/"+id)) {
      iframeRequests++;
      // Respond locally: never contact YouTube or request any video/audio bytes.
      return route.fulfill({ status: 200, contentType: "text/html", body: "<p>Mocked official iframe, no media.</p>" });
    }
    if (u.origin === origin && !u.pathname.startsWith("/api/") && r.resourceType() !== "media") return route.continue();
    external.push(r.url()); return route.abort();
  });
  for (const width of mobile ? [320, 390] : [1280]) {
    enabled = true; metadataRequests = 0; iframeRequests = 0;
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");
    await page.evaluate(() => sessionStorage.removeItem("pod:youtube-session-positions:v1"));
    const nav = page.getByRole("navigation", { name: mobile ? "Mobile navigation" : "Main navigation", exact: true });
    const youtube = nav.getByRole("button", { name: "YouTube", exact: true });
    await expect(youtube).toBeVisible(); await page.evaluate(() => document.fonts.ready);
    const g = await geometry(nav);
    console.log("YOUTUBE_NAV_GEOMETRY_BEFORE_ASSERTION", JSON.stringify({ width, mobile, ...g }));
    expect(g.overflow).toBe(false); expect(g.buttons.map(b => b.name)).toEqual(["Home", "Search", "Library", "Downloads", "YouTube"]);
    for (const b of g.buttons) { expect(b.width).toBeGreaterThanOrEqual(43.9); expect(b.height).toBeGreaterThanOrEqual(43.9); expect(b.fit).toBe(true); expect(b.hit).toBe(true); expect(b.fontSize).toBeGreaterThanOrEqual(11); }
    if (mobile && width <= 360) {
      const downloads = g.buttons.find(b => b.name === "Downloads")!;
      const others = g.buttons.filter(b => b.name !== "Downloads");
      // Narrow five-tab layout intentionally distributes extra width ONLY to
      // the full Downloads label. All other columns stay equal, all labels
      // and targets still pass the exact fit/hit assertions above.
      expect(downloads.width).toBeGreaterThanOrEqual(65.9);
      expect(downloads.width).toBeGreaterThanOrEqual(Math.max(...others.map(b => b.width)));
      expect(Math.max(...others.map(b => b.width)) - Math.min(...others.map(b => b.width))).toBeLessThanOrEqual(.1);
    } else if (mobile) expect(Math.max(...g.buttons.map(b => b.width)) - Math.min(...g.buttons.map(b => b.width))).toBeLessThanOrEqual(.1);
    await (mobile ? youtube.tap() : youtube.click());
    await expect(page).toHaveURL(origin + "/youtube");
    await expect(page.getByRole("button", { name: "Watch Recommended podcast fixture (result 1)" })).toBeVisible();
    await page.getByRole("button", {name:"Open video link"}).click();
    const input = page.getByLabel("YouTube or YouTube Music video link");
    await expect(input).toBeVisible(); await input.fill("https://music.youtube.com/watch?v=" + syntheticId);
    expect(metadataRequests).toBe(0); expect(iframeRequests).toBe(0);
    const watch = page.getByRole("button", { name: "Watch", exact: true }); await expect(watch).toBeEnabled();
    await (mobile ? watch.tap() : watch.click());
    const frame = page.locator("iframe[title='Synthetic video fixture']");
    await expect(frame).toBeVisible(); await expect.poll(() => iframeRequests).toBe(1);
    expect(metadataRequests).toBe(1);
    await expect(frame).toHaveAttribute("src", "https://www.youtube.com/embed/" + syntheticId + "?autoplay=0&playsinline=1&enablejsapi=1&origin="+encodeURIComponent(origin));
    await expect(frame).toHaveAttribute("referrerpolicy", "strict-origin-when-cross-origin");
    await expect(frame).toHaveAttribute("allow", /picture-in-picture/);
    const controls=page.getByRole("group",{name:"YouTube playback controls"});await expect(controls.getByRole("button",{name:"Play",exact:true})).toBeEnabled();await controls.getByRole("button",{name:"Play",exact:true}).click();await expect(controls.getByRole("button",{name:"Pause",exact:true})).toBeVisible();await controls.getByRole("button",{name:"Pause",exact:true}).click();await expect(controls.getByRole("button",{name:"Play",exact:true})).toBeVisible();await controls.getByLabel("YouTube playback speed").selectOption("1.5");await expect(controls.getByLabel("YouTube playback speed")).toHaveValue("1.5");
    await expect(frame).toHaveAttribute("allowfullscreen","");
    await expect(page.getByRole("dialog", {name:"YouTube Now Playing"})).toBeVisible();
    await controls.getByRole("button",{name:"Forward 10 seconds",exact:true}).click();
    await expect(page.getByLabel("Seek YouTube playback")).toHaveValue("10");
    await page.getByRole("button",{name:"Close player",exact:true}).click();
    await expect(frame).toHaveCount(0);
    await page.getByRole("button",{name:"Watch Recommended podcast fixture (result 1)"}).click();
    await expect(frame).toBeVisible();
    await expect(frame).toHaveAttribute("src", new RegExp("[&?]start=10(?:&|$)"));
    await expect(page.getByRole("group",{name:"YouTube playback controls"}).getByRole("button",{name:"Pause",exact:true})).toBeEnabled();
    await expect(page.getByLabel("Seek YouTube playback")).toHaveValue("10");
    const full=controls.getByRole("button",{name:"Full screen",exact:true});await expect(full).toBeVisible();
    if(await page.evaluate(()=>document.fullscreenEnabled)){await full.click();await expect.poll(()=>page.evaluate(()=>document.fullscreenElement?.tagName)).toBe("IFRAME");await page.evaluate(()=>document.exitFullscreen());await expect.poll(()=>page.evaluate(()=>document.fullscreenElement!==null)).toBe(false);await expect(frame).toBeVisible();}
    const box = await frame.boundingBox(); expect(box?.width).toBeGreaterThanOrEqual(200); expect(box?.height).toBeGreaterThanOrEqual(200);
    expect(box?.x).toBeGreaterThanOrEqual(0); expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await expect(page.locator("audio")).toHaveCount(1);
    expect(await page.locator("audio").evaluate((audio:HTMLAudioElement)=>audio.paused)).toBe(true);
    enabled = false;
    // Simulate foreground event, invokes actual availability refresh immediately.
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(frame).toHaveCount(0); await expect(page.getByRole("button", {name:"Open video link"})).toHaveCount(0);
    const before = visibilityRequests;
    await page.goto("/embed/study-desktop");
    await expect(nav.getByRole("button", { name: "Home", exact: true })).toBeVisible();
    await expect(nav.getByRole("button")).toHaveCount(4);
    await expect(nav.getByRole("button", { name: "YouTube", exact: true })).toHaveCount(0);
    await expect.poll(() => visibilityRequests).toBeGreaterThan(before);
    expect(await nav.getByRole("button", { name: "YouTube", exact: true }).count()).toBe(0);
    enabled = true;
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(nav.getByRole("button", { name: "YouTube", exact: true })).toBeVisible();
    await expect(nav.getByRole("button")).toHaveCount(5);
    const childGeometry = await geometry(nav);
    expect(childGeometry.overflow).toBe(false);
    expect(childGeometry.buttons.map(b => b.name)).toEqual(["Home", "Search", "Library", "Downloads", "YouTube"]);
    for (const b of childGeometry.buttons) { expect(b.width).toBeGreaterThanOrEqual(43.9); expect(b.height).toBeGreaterThanOrEqual(43.9); expect(b.fit).toBe(true); expect(b.hit).toBe(true); }
    const childYoutube = nav.getByRole("button", { name: "YouTube", exact: true });
    await (mobile ? childYoutube.tap() : childYoutube.click());
    await expect(page).toHaveURL(origin + "/embed/study-desktop");
    await expect(page.getByRole("button", { name: "Watch Recommended podcast fixture (result 1)" })).toBeVisible();
    await page.getByRole("button", {name:"Open video link"}).click();
    const childInput = page.getByLabel("YouTube or YouTube Music video link");
    await expect(childInput).toBeVisible();
    await page.getByRole("button", {name:"Cancel",exact:true}).click();
    await expect(childInput).toHaveCount(0);
    await page.getByLabel("Search YouTube").fill("synthetic fixtures");
    await page.getByLabel("Search YouTube").locator("..").getByRole("button",{name:"Search",exact:true}).click();
    const childWatch = page.getByRole("button", { name: "Watch Synthetic video fixture (result 1)", exact: true }); await expect(childWatch).toBeEnabled();
    const beforeMetadata = metadataRequests, beforeFrames = iframeRequests;
    await (mobile ? childWatch.tap() : childWatch.click());
    await expect(frame).toBeVisible(); await expect.poll(() => iframeRequests).toBe(beforeFrames + 1);
    expect(metadataRequests).toBe(beforeMetadata + 1);
    const childBox = await frame.boundingBox(); expect(childBox?.width).toBeGreaterThanOrEqual(200); expect(childBox?.height).toBeGreaterThanOrEqual(200);
    const childControls=page.getByRole("group",{name:"YouTube playback controls"});
    await expect(childControls.getByRole("button",{name:"Next",exact:true})).toBeEnabled();
    await childControls.getByRole("button",{name:"Next",exact:true}).click();
    const nextFrame=page.locator("iframe[title='Synthetic next fixture']");await expect(nextFrame).toBeVisible();
    await expect(childControls.getByRole("button",{name:"Previous",exact:true})).toBeEnabled();await childControls.getByRole("button",{name:"Previous",exact:true}).click();await expect(frame).toBeVisible();
    enabled = false;
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(frame).toHaveCount(0); await expect(page.getByRole("button", {name:"Open video link"})).toHaveCount(0);
    await expect(nav.getByRole("button")).toHaveCount(4);
    console.log("YOUTUBE_NATIVE_MOCKED", JSON.stringify({ width, buttons: g.buttons, iframe: box, childGeometry, childBox, offUnloaded: true, childTabs: 5 }));
  }
  expect(external).toEqual([]); expect(errors).toEqual([]);
});





test("one shared player switches between cached Pod audio and visible YouTube without restarting or mixing", async ({page}) => {
  test.setTimeout(90_000);
  await page.route("**/api/youtube", route => {
    if(route.request().method()==="GET")return route.fulfill({json:{visible:true,available:true}});
    const payload=route.request().postDataJSON();
    return route.fulfill({json:payload.action==="shorts"?{results:[{id:syntheticId,title:"First short fixture",channel:"Fixture"},{id:nextId,title:"Next short fixture",channel:"Fixture"}]}:payload.action==="recommendations"||payload.action==="search"?{results:[{id:syntheticId,title:"Video focus fixture",channel:"Fixture"}]}:{id:payload.id,title:payload.id===nextId?"Next short fixture":"Video focus fixture",approved:true}});
  });
  await page.route("https://www.youtube.com/iframe_api", route => route.fulfill({contentType:"application/javascript",body:`window.YT={Player:class{constructor(frame,options){this.state=2;this.time=Number(new URL(frame.src).searchParams.get("start")||0);this.events=options.events;setTimeout(()=>this.events.onReady({target:this}),0)}getPlayerState(){return this.state}getCurrentTime(){return this.time}getDuration(){return 100}getPlaybackRate(){return 1}getAvailablePlaybackRates(){return [1]}playVideo(){this.state=1;this.events.onStateChange()}pauseVideo(){this.state=2;this.events.onStateChange()}seekTo(n){this.time=n}setPlaybackRate(){}destroy(){}}}`}));
  await page.route("https://www.youtube.com/embed/**",route=>route.fulfill({contentType:"text/html",body:"<p>Synthetic visible player, no media.</p>"}));
  await page.goto("/");
  const title="Pod focus fixture";
  await page.evaluate(async title=>{
    const data=new Uint8Array(44+8000*2*40),v=new DataView(data.buffer);
    const tag=(at:number,s:string)=>[...s].forEach((c,i)=>data[at+i]=c.charCodeAt(0));
    tag(0,"RIFF");v.setUint32(4,data.length-8,true);tag(8,"WAVEfmt ");v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,8000,true);v.setUint32(28,16000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);tag(36,"data");v.setUint32(40,data.length-44,true);
    const audioUrl=new URL("/focus-synthetic.wav",location.href).href;
    await (await caches.open("dc-podcast-audio-v1")).put(audioUrl,new Response(data,{headers:{"Content-Type":"audio/wav"}}));
    await new Promise<void>((resolve,reject)=>{
      const open=indexedDB.open("dc-podcast-listener-v1",1);
      open.onupgradeneeded=()=>{open.result.createObjectStore("episodeState",{keyPath:"episodeId"});open.result.createObjectStore("downloads",{keyPath:"episodeId"});open.result.createObjectStore("preferences");};
      open.onerror=()=>reject(open.error);
      open.onsuccess=()=>{const db=open.result,tx=db.transaction("downloads","readwrite");tx.objectStore("downloads").put({episodeId:"focus-audio",title,audioUrl,downloadedAt:new Date(0).toISOString(),size:data.length,status:"complete"});tx.oncomplete=()=>{db.close();resolve()};tx.onerror=()=>{db.close();reject(tx.error)};};
    });
  },title);
  await page.reload();
  const nav = (name: string) => page.getByRole("button",{name,exact:true}).filter({visible:true});
  await nav("Downloads").click();
  await page.getByRole("button",{name:"Play "+title,exact:true}).click();
  const audio=page.locator("audio");
  await expect.poll(()=>audio.evaluate((a:HTMLAudioElement)=>!a.paused)).toBe(true);
  await nav("YouTube").click();
  await expect(page.getByRole("region",{name:"Audio player"})).toBeVisible();
  expect(await audio.evaluate((a:HTMLAudioElement)=>!a.paused)).toBe(true);
  await page.getByRole("button",{name:"Watch Video focus fixture (result 1)"}).click();
  const player=page.getByRole("dialog",{name:"YouTube Now Playing"});
  await expect(player.locator("iframe")).toBeVisible();
  expect(await audio.evaluate((a:HTMLAudioElement)=>a.paused)).toBe(true);
  await expect(player.getByRole("button",{name:"Pause",exact:true})).toBeVisible();
  await player.getByRole("button",{name:"Pause",exact:true}).click();
  await expect(player.getByRole("button",{name:"Play",exact:true})).toBeVisible();
  await player.getByRole("button",{name:"Play",exact:true}).click();
  await expect(player.getByRole("button",{name:"Pause",exact:true})).toBeVisible();
  await player.locator("iframe").evaluate(el=>el.setAttribute("data-focus-fixture","same-instance"));
  await player.getByRole("button",{name:"Minimize player",exact:true}).click();
  const dock=page.getByRole("dialog",{name:"Visible YouTube mini player"});
  await expect(dock).toBeVisible();
  await expect(dock.locator("iframe")).toHaveAttribute("data-focus-fixture","same-instance");
  const dockBox=await dock.locator("iframe").boundingBox();expect(dockBox?.width).toBeGreaterThanOrEqual(200);expect(dockBox?.height).toBeGreaterThanOrEqual(200);
  await nav("Downloads").click();
  await expect(dock.locator("iframe")).toBeVisible();
  expect(await audio.evaluate((a:HTMLAudioElement)=>a.paused)).toBe(true);
  const miniControls=dock.getByRole("group",{name:"Mini video controls"});
  await expect(miniControls.getByRole("button",{name:"Pause",exact:true})).toBeVisible();
  await miniControls.getByRole("button",{name:"Pause",exact:true}).click();
  await expect(miniControls.getByRole("button",{name:"Play",exact:true})).toBeVisible();
  await miniControls.getByRole("button",{name:"Play",exact:true}).click();
  await expect(miniControls.getByRole("button",{name:"Pause",exact:true})).toBeVisible();
  await dock.getByRole("button",{name:"Open Now Playing",exact:true}).click();
  await expect(player.locator("iframe")).toHaveAttribute("data-focus-fixture","same-instance");
  await expect(player.getByRole("button",{name:"Pause",exact:true})).toBeVisible();
  await player.getByRole("button",{name:"Forward 10 seconds"}).click();
  await expect(player.getByLabel("Seek YouTube playback")).toHaveValue("10");
  await expect(player.getByRole("region", {name:"Up next"})).toBeVisible();
  await expect(player.getByRole("button", {name:"Copy link", exact:true})).toBeVisible();
  await expect(player.getByRole("button", {name:"Download", exact:true})).toHaveCount(0);
  await player.getByRole("button",{name:"Close player"}).click();
  await expect(page.locator("iframe")).toHaveCount(0);
  const videoMini=page.getByRole("region",{name:"Video player"});
  await expect(videoMini).toHaveCount(0);
  await nav("YouTube").click();
  await page.getByRole("button",{name:"Watch Video focus fixture (result 1)"}).click();
  await expect(player.locator("iframe")).toHaveAttribute("src", /[&?]start=10(?:&|$)/);
  await player.getByRole("button",{name:"Minimize player"}).click();
  await expect(dock.locator("iframe")).toBeVisible();
  await dock.getByRole("button",{name:"Close player"}).click();
  await expect(dock).toHaveCount(0);
  await expect(videoMini).toHaveCount(0);
  await expect(page.locator("iframe")).toHaveCount(0);
  await nav("Downloads").click();
  await page.getByRole("button",{name:"Play "+title,exact:true}).click();
  await expect(videoMini).toHaveCount(0);
  await expect(page.locator("iframe")).toHaveCount(0);
  await expect.poll(()=>audio.evaluate((a:HTMLAudioElement)=>!a.paused)).toBe(true);
  await nav("YouTube").click();
  await page.getByRole("button",{name:"Shorts",exact:true}).click();
  await page.getByRole("button",{name:"Watch First short fixture (result 1)"}).click();
  await expect(player.locator("iframe")).toBeVisible();
  await expect(player).toHaveAttribute("data-short","true");
  expect(await audio.evaluate((a:HTMLAudioElement)=>a.paused)).toBe(true);
  await player.locator(".youtube-now-body").evaluate(el=>el.scrollTop=el.scrollHeight);
  const nextShort=player.locator("iframe[title='Next short fixture']");
  await expect(nextShort).toBeVisible();
  await expect(player.locator("iframe")).toHaveCount(1);
  await expect(player.getByRole("button",{name:"Close player"})).toBeVisible();
});

test("YouTube privacy information is on a dedicated reading page",async({page})=>{
 await page.goto("/youtube/privacy");
 await expect(page.getByRole("heading",{name:"YouTube privacy & terms"})).toBeVisible();
 await expect(page.getByRole("link",{name:"Back to YouTube"})).toHaveAttribute("href","/youtube");
 await expect(page.getByRole("link",{name:"YouTube Terms of Service"})).toHaveAttribute("href","https://www.youtube.com/t/terms");
 await expect(page.getByRole("link",{name:"Google Privacy Policy"})).toHaveAttribute("href","https://policies.google.com/privacy");
});


test("browser Back and dialog cancel keep the visible video playing; Enter submits and Shorts has no duplicate player chrome",async({page,baseURL},info)=>{
  const origin=new URL(baseURL!).origin;
  const searchQueries:string[]=[];
  await page.context().route("**/*",async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin===origin&&url.pathname==="/api/youtube"){
      if(req.method()==="GET")return route.fulfill({json:{visible:true,available:true}});
      const payload=req.postDataJSON();
      if(payload.action==="lookup")return route.fulfill({json:{id:payload.id,title:"Test video",approved:true}});
      if(payload.action==="search")searchQueries.push(payload.query);
      return route.fulfill({json:{results:[{id:syntheticId,title:"Browser back fixture",channel:"Fixture"},{id:nextId,title:"Next short fixture",channel:"Fixture"}]}});
    }
    if(url.origin==="https://www.youtube.com"&&url.pathname==="/iframe_api")return route.fulfill({contentType:"application/javascript",body:`window.YT={Player:class{constructor(frame,options){this.state=2;this.events=options.events;setTimeout(()=>this.events.onReady({target:this}),0)}getPlayerState(){return this.state}getCurrentTime(){return 0}getDuration(){return 4500}getPlaybackRate(){return 1}getAvailablePlaybackRates(){return [1]}playVideo(){this.state=1;this.events.onStateChange()}pauseVideo(){this.state=2;this.events.onStateChange()}seekTo(){}setPlaybackRate(){}destroy(){}}}`});
    if(url.origin==="https://www.youtube.com"&&url.pathname.startsWith("/embed/"))return route.fulfill({contentType:"text/html",body:"<p>Synthetic visible player</p>"});
    return url.origin===origin?route.continue():route.abort();
  });
  const nav=page.getByRole("navigation",{name:info.project.name==="mobile-chromium"?"Mobile navigation":"Main navigation"});
  await page.goto("/");
  await nav.getByRole("button",{name:"Search",exact:true}).click();
  await expect(page.getByRole("textbox",{name:"Search podcasts and episodes"})).toBeVisible();
  await page.goBack();await expect(page.getByRole("heading",{name:"Playlists",exact:true})).toBeVisible();
  await nav.getByRole("button",{name:"YouTube",exact:true}).click();
  const card=page.getByRole("button",{name:"Watch Browser back fixture (result 1)"});
  await expect(card).toBeVisible();await card.click();
  const player=page.getByRole("dialog",{name:"YouTube Now Playing"});
  await expect(player.locator("iframe")).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>history.state?.podLayer)).toBe("video");
  expect(await player.evaluate(el=>el.matches(":modal"))).toBe(true);
  await expect(player.getByRole("button",{name:"Pause",exact:true})).toBeVisible();
  // Android Back can dispatch a dialog cancel instead of a browser popstate.
  // Escape exercises the actual native dialog cancel path in Chromium.
  await player.locator("iframe").evaluate(el=>el.setAttribute("data-back-instance","same"));
  await page.keyboard.press("Escape");
  const dock=page.getByRole("dialog",{name:"Visible YouTube mini player"});
  await expect(dock.locator("iframe")).toHaveAttribute("data-back-instance","same");
  await expect(dock.getByRole("group",{name:"Mini video controls"}).getByRole("button",{name:"Pause",exact:true})).toBeVisible();
  await expect(page).toHaveURL(origin+"/youtube");
  await expect(page.getByRole("region",{name:"Video player"})).toHaveCount(0);
  await expect.poll(()=>page.evaluate(()=>history.state?.podLayer)).toBe(null);
  await dock.getByRole("button",{name:"Open Now Playing"}).click();
  await expect.poll(()=>page.evaluate(()=>history.state?.podLayer)).toBe("video");
  await page.goBack();
  await expect(dock.locator("iframe")).toHaveAttribute("data-back-instance","same");
  await expect(dock.getByRole("group",{name:"Mini video controls"}).getByRole("button",{name:"Pause",exact:true})).toBeVisible();
  await expect(page).toHaveURL(origin+"/youtube");
  for(let cycle=0;cycle<3;cycle++){
    await dock.getByRole("button",{name:"Open Now Playing"}).click();
    await expect(player.locator("iframe")).toHaveAttribute("data-back-instance","same");
    await player.getByRole("button",{name:"Minimize player"}).click();
    await expect(dock.locator("iframe")).toHaveAttribute("data-back-instance","same");
    await expect(dock.getByRole("group",{name:"Mini video controls"}).getByRole("button",{name:"Pause",exact:true})).toBeVisible();
    await expect(page.locator("iframe")).toHaveCount(1);
  }
  await dock.getByRole("button",{name:"Close player",exact:true}).click();
  await expect(dock).toHaveCount(0);
  await expect(page.getByRole("region",{name:"Video player"})).toHaveCount(0);
  const search=page.getByRole("textbox",{name:"Search YouTube"});
  await search.fill("test query");await search.press("Enter");
  await expect(page.getByRole("heading",{name:"Results for “test query”"})).toBeVisible();
  expect(searchQueries).toContain("test query");
  await page.getByRole("button",{name:"Shorts",exact:true}).click();
  await card.click();
  await expect(player).toHaveAttribute("data-short","true");
  await expect(player.locator("iframe")).toBeVisible();
  await expect(player.getByRole("group",{name:"YouTube playback controls"})).toHaveCount(0);
  await page.goBack();await expect(player).toHaveCount(0);
  await expect(page).toHaveURL(origin+"/youtube");
});

test("watch page pins edge-to-edge playback, restores foreground, copies links and respects orientation", async ({page,baseURL}, info) => {
  const origin=new URL(baseURL!).origin;
  const lookups:string[]=[];
  await page.context().route("**/*", async route=>{
    const url=new URL(route.request().url());
    if(url.origin===origin&&url.pathname==="/api/youtube"){
      if(route.request().method()==="GET")return route.fulfill({json:{visible:true,available:true}});
      const payload=route.request().postDataJSON();
      if(payload.action==="lookup")lookups.push(payload.id);
      return route.fulfill({json:payload.action==="lookup"?{id:payload.id,title:payload.id===syntheticId?"Watch fixture":"Next fixture",approved:true}:{results:[{id:syntheticId,title:"Watch fixture",channel:"Fixture"},{id:nextId,title:"Next fixture",channel:"Fixture"},{id:"synthetic03",title:"Third fixture",channel:"Fixture"},{id:"synthetic04",title:"Fourth fixture",channel:"Fixture"}]}});
    }
    if(url.origin==="https://www.youtube.com"&&url.pathname==="/iframe_api")return route.fulfill({contentType:"application/javascript",body:`window.YT={Player:class{constructor(frame,options){this.state=2;this.events=options.events;setTimeout(()=>this.events.onReady({target:this}),0)}getPlayerState(){return this.state}getCurrentTime(){return 25}getDuration(){return 100}getPlaybackRate(){return 1}getAvailablePlaybackRates(){return [1]}playVideo(){this.state=1;this.events.onStateChange()}pauseVideo(){this.state=2;this.events.onStateChange()}seekTo(){}setPlaybackRate(){}destroy(){}}}`});
    if(url.origin==="https://www.youtube.com"&&url.pathname.startsWith("/embed/")) return route.fulfill({contentType:"text/html",body:"<p>Local synthetic frame</p>"});
    return url.origin===origin?route.continue():route.abort();
  });
  await page.context().grantPermissions(["clipboard-read","clipboard-write"],{origin});
  if(info.project.name==="mobile-chromium")await page.setViewportSize({width:390,height:844});
  await page.goto("/youtube");
  await page.getByRole("button",{name:"Watch Watch fixture (result 1)"}).click();
  const player=page.getByRole("dialog",{name:"YouTube Now Playing"});
  const iframe=player.locator("iframe");
  await expect(iframe).toBeVisible();
  await expect(player.getByRole("region",{name:"Up next"}).getByRole("button",{name:"Play next Next fixture"})).toBeVisible();
  await expect(player.getByRole("button",{name:"Pause",exact:true})).toBeVisible();
  // Playback uses a plain dim backdrop, never a GPU-intensive blur layer.
  expect(await player.evaluate(el=>getComputedStyle(el,"::backdrop").backdropFilter)).toBe("none");
  const first=await iframe.boundingBox(), dialogBounds=await player.boundingBox();
  expect(first!.width).toBeGreaterThanOrEqual(dialogBounds!.width-2);
  const card=await player.locator(".youtube-up-next-thumb").first().boundingBox();
  expect(card!.width).toBeGreaterThanOrEqual(dialogBounds!.width-2);
  expect(card!.width/card!.height).toBeCloseTo(16/9,1);
  await iframe.evaluate(el=>el.setAttribute("data-watch-pinned","original"));
  // Actual IntersectionObserver transition within a visible document:
  // the iframe must pause while offscreen and resume once fully visible.
  await player.locator(".youtube-official-frame").evaluate(el=>{(el as HTMLElement).style.transform="translateY(-2000px)";});
  await expect(player.getByRole("button",{name:"Play",exact:true})).toBeVisible();
  await player.locator(".youtube-official-frame").evaluate(el=>{(el as HTMLElement).style.transform="";});
  await expect(player.getByRole("button",{name:"Pause",exact:true})).toBeVisible();
  await expect(iframe).toHaveAttribute("data-watch-pinned","original");
  await player.locator(".youtube-now-body").evaluate(el=>el.scrollTop=el.scrollHeight);
  await expect.poll(async()=>Math.abs((await iframe.boundingBox())!.y-first!.y)).toBeLessThan(3);
  await expect(iframe).toHaveAttribute("data-watch-pinned","original");
  await expect(player.getByRole("button",{name:"Pause",exact:true})).toBeVisible();
  await player.locator(".youtube-now-body").evaluate(el=>el.scrollTop=0);
  await page.screenshot({path:info.outputPath("watch-reference.png"),animations:"disabled"});
  // Simulate returning to the same tab after OS app switching. The iframe
  // must be absent while hidden; foreground makes fresh approval and restores.
  const prior=lookups.length;
  await page.evaluate(()=>{Object.defineProperty(document,"visibilityState",{configurable:true,get:()=>"hidden"});document.dispatchEvent(new Event("visibilitychange"));});
  await expect(iframe).toHaveCount(0);
  await expect(player.getByRole("button",{name:"Resume video"})).toHaveCount(0);
  await page.evaluate(()=>{Object.defineProperty(document,"visibilityState",{configurable:true,get:()=>"visible"});document.dispatchEvent(new Event("visibilitychange"));});
  await expect(iframe).toHaveAttribute("src", /[&?]start=25(?:&|$)/);
  await expect(player.getByRole("button",{name:"Pause",exact:true})).toBeVisible();
  expect(lookups.length).toBe(prior+1);
  // A deliberately paused video restores paused, rather than autoplay.
  await player.getByRole("button",{name:"Pause",exact:true}).click();
  await expect(player.getByRole("button",{name:"Play",exact:true})).toBeVisible();
  await page.evaluate(()=>{Object.defineProperty(document,"visibilityState",{configurable:true,get:()=>"hidden"});document.dispatchEvent(new Event("visibilitychange"));});
  await expect(iframe).toHaveCount(0);
  await expect(player.getByRole("button",{name:"Resume video"})).toHaveCount(0);
  await page.evaluate(()=>{Object.defineProperty(document,"visibilityState",{configurable:true,get:()=>"visible"});document.dispatchEvent(new Event("visibilitychange"));});
  await expect(iframe).toHaveAttribute("src", /[&?]start=25(?:&|$)/);
  await expect(player.getByRole("button",{name:"Play",exact:true})).toBeVisible();
  await player.getByRole("button",{name:"Play",exact:true}).click();
  await expect(player.getByRole("button",{name:"Pause",exact:true})).toBeVisible();
  const beforeGeometry=lookups.length;
  // A transient host viewport below YouTube's minimum must not trap the
  // user in a custom Resume screen after the size becomes eligible again.
  await player.locator(".youtube-frame-box").evaluate(el=>{(el as HTMLElement).style.width="180px";});
  await expect(iframe).toHaveCount(0);
  await expect(player.getByRole("button",{name:"Resume video"})).toHaveCount(0);
  await player.locator(".youtube-frame-box").evaluate(el=>{(el as HTMLElement).style.width="";});
  await expect(iframe).toHaveAttribute("src", /[&?]start=25(?:&|$)/);
  await expect(player.getByRole("button",{name:"Pause",exact:true})).toBeVisible();
  expect(lookups.length).toBe(beforeGeometry+1);
  await player.getByRole("button",{name:"Copy link",exact:true}).click();
  await expect(player.getByText("Link copied")).toBeVisible();
  expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe("https://www.youtube.com/watch?v="+syntheticId);
  await player.locator(".youtube-now-body").evaluate(el=>el.scrollTop=0);
  // Native Fullscreen API: no orientation lock calls. The frame follows the viewport.
  await player.getByRole("button",{name:"Full screen",exact:true}).click();
  await expect.poll(()=>iframe.evaluate(el=>document.fullscreenElement===el)).toBe(true);
  const dimensions=await iframe.boundingBox();
  const fsViewport=await page.evaluate(()=>({width:innerWidth,height:innerHeight}));
  expect(Math.abs(dimensions!.width-fsViewport.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(dimensions!.height-fsViewport.height)).toBeLessThanOrEqual(1);
  expect(dimensions!.width).toBeGreaterThanOrEqual(200);
  expect(dimensions!.height).toBeGreaterThanOrEqual(200);
  if(info.project.name==="mobile-chromium"){
    expect(dimensions!.height).toBeGreaterThan(dimensions!.width);
    // Chromium forbids window resizing in native fullscreen. Emulate device
    // rotation rather than changing the fullscreen browser window bounds.
    const cdp=await page.context().newCDPSession(page);
    await cdp.send("Emulation.setDeviceMetricsOverride",{width:844,height:390,deviceScaleFactor:1,mobile:true,screenOrientation:{type:"landscapePrimary",angle:90}});
    await expect.poll(async()=>{const b=await iframe.boundingBox();return b!.width>b!.height;}).toBe(true);
    await page.evaluate(()=>document.exitFullscreen());
    await page.setViewportSize({width:844,height:390});
    await player.getByRole("button",{name:"Full screen",exact:true}).click();
    await expect.poll(()=>iframe.evaluate(el=>document.fullscreenElement===el)).toBe(true);
    await expect.poll(async()=>{const b=await iframe.boundingBox();return b!.width>b!.height;}).toBe(true);
  }
  await page.evaluate(()=>document.exitFullscreen());
  await player.getByRole("button",{name:"Minimize player",exact:true}).click();
  const dock=page.getByRole("dialog",{name:"Visible YouTube mini player"});
  await expect(dock.locator(".pod-playback-strip>span")).toHaveAttribute("style", /width: 25%/);
  await expect(dock.locator(".youtube-now-header")).toBeHidden();
  const dockBounds=await dock.boundingBox();expect(dockBounds!.width).toBeLessThanOrEqual(225);
  expect(dockBounds!.height).toBeLessThanOrEqual(310);
  await page.screenshot({path:info.outputPath("watch-mini-reference.png"),animations:"disabled"});
  await dock.getByRole("button",{name:"Open Now Playing",exact:true}).click();
  await player.getByRole("region",{name:"Up next"}).getByRole("button",{name:"Play next Next fixture"}).click();
  await expect(player.locator("iframe[title='Next fixture']")).toBeVisible();
});
