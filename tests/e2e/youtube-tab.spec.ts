import { expect, test, type Locator } from "@playwright/test";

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
    if (u.origin === origin && u.pathname === "/api/youtube") {
      if (r.method() === "GET") { visibilityRequests++; return route.fulfill({ json: { visible: enabled, available: enabled, contact: "privacy@example.invalid" } }); }
      const payload=r.postDataJSON();
      if(payload.action==="search" && payload.query==="podcast interviews learning") return route.fulfill({json:{results:[{id:syntheticId,title:"Recommended podcast fixture",channel:"Fixture"}]}});
      metadataRequests++;
      if(payload.action==="search"){expect(payload.query).toBe("synthetic fixtures");return route.fulfill({json:{results:[{id:syntheticId,title:"Synthetic video fixture",channel:"Fixture"},{id:nextId,title:"Synthetic next fixture",channel:"Fixture"}]}});}
      expect(payload.action).toBe("lookup");expect([syntheticId,nextId]).toContain(payload.id);
      return route.fulfill({ json: { id: payload.id, title: payload.id===syntheticId?"Synthetic video fixture":"Synthetic next fixture", approved: true } });
    }
    if(u.origin==="https://www.youtube.com"&&u.pathname==="/iframe_api")return route.fulfill({contentType:"application/javascript",body:`window.YT={Player:class{constructor(frame,options){this.state=2;this.rate=1;this.time=0;this.events=options.events;setTimeout(()=>this.events.onReady({target:this}),0)}getPlayerState(){return this.state}getCurrentTime(){return this.time}getDuration(){return 100}getPlaybackRate(){return this.rate}getAvailablePlaybackRates(){return [0.5,1,1.5,2]}playVideo(){this.state=1;this.events.onStateChange()}pauseVideo(){this.state=2;this.events.onStateChange()}seekTo(n){this.time=n}setPlaybackRate(n){this.rate=n;this.events.onPlaybackRateChange()}destroy(){}}}`});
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
    const controls=page.getByRole("group",{name:"YouTube playback controls"});await expect(controls.getByRole("button",{name:"Play",exact:true})).toBeEnabled();await controls.getByRole("button",{name:"Play",exact:true}).click();await expect(controls.getByRole("button",{name:"Pause",exact:true})).toBeVisible();await controls.getByRole("button",{name:"Pause",exact:true}).click();await expect(controls.getByRole("button",{name:"Play",exact:true})).toBeVisible();await controls.getByLabel("YouTube playback speed").selectOption("1.5");await expect(controls.getByLabel("YouTube playback speed")).toHaveValue("1.5");
    await expect(frame).toHaveAttribute("allowfullscreen","");
    const full=controls.getByRole("button",{name:"Full screen",exact:true});await expect(full).toBeVisible();
    if(await page.evaluate(()=>document.fullscreenEnabled)){await full.click();await expect.poll(()=>page.evaluate(()=>document.fullscreenElement?.tagName)).toBe("IFRAME");await page.evaluate(()=>document.exitFullscreen());await expect.poll(()=>page.evaluate(()=>document.fullscreenElement!==null)).toBe(false);await expect(frame).toBeVisible();}
    const box = await frame.boundingBox(); expect(box?.width).toBeGreaterThanOrEqual(200); expect(box?.height).toBeGreaterThanOrEqual(200);
    expect(box?.x).toBeGreaterThanOrEqual(0); expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await expect(page.locator("audio")).toHaveCount(0);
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




test("initial YouTube availability waits for the actual server decision", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let queries = 0;
  await page.context().route("**/*", async route => {
    const r = route.request(), url = new URL(r.url());
    if (url.origin === origin && url.pathname === "/api/youtube") {
      if (r.method() === "GET") { await gate; return route.fulfill({ json: { visible: true, available: true } }); }
      queries++;
      return route.fulfill({ json: { results: [] } });
    }
    if (url.origin === origin && !url.pathname.startsWith("/api/") && r.resourceType() !== "media") return route.continue();
    return route.abort();
  });
  try {
    await page.goto("/youtube", { waitUntil: "domcontentloaded" });
    await expect(page.getByText("Checking YouTube availability…", { exact: true })).toBeVisible();
    await expect(page.getByText("YouTube is disabled or unavailable.", { exact: true })).toHaveCount(0);
    await expect(page.getByLabel("Search YouTube", { exact: true })).toHaveCount(0);
    expect(queries).toBe(0);
  } finally { release(); }
  await expect(page.getByLabel("Search YouTube", { exact: true })).toBeEnabled();
  await expect(page.getByText("Checking YouTube availability…", { exact: true })).toHaveCount(0);
  await expect(page.getByText("YouTube is disabled or unavailable.", { exact: true })).toHaveCount(0);
});
