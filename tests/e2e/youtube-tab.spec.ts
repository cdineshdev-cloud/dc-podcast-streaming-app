import { expect, test, type Locator } from "@playwright/test";

test.use({ serviceWorkers: "block" });
const syntheticId = "synthetic01";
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
      metadataRequests++;
      expect(r.postDataJSON()).toEqual({ action: "lookup", id: syntheticId });
      return route.fulfill({ json: { id: syntheticId, title: "Synthetic video fixture", approved: true } });
    }
    if (u.origin === "https://www.youtube.com" && u.pathname === "/embed/" + syntheticId) {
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
    const input = page.getByLabel("YouTube or YouTube Music video link");
    await expect(input).toBeVisible(); await input.fill("https://music.youtube.com/watch?v=" + syntheticId);
    expect(metadataRequests).toBe(0); expect(iframeRequests).toBe(0);
    const watch = page.getByRole("button", { name: "Watch", exact: true }); await expect(watch).toBeEnabled();
    await (mobile ? watch.tap() : watch.click());
    const frame = page.locator("iframe[title='Synthetic video fixture']");
    await expect(frame).toBeVisible(); await expect.poll(() => iframeRequests).toBe(1);
    expect(metadataRequests).toBe(1);
    await expect(frame).toHaveAttribute("src", "https://www.youtube.com/embed/" + syntheticId + "?autoplay=0&playsinline=1");
    await expect(frame).toHaveAttribute("referrerpolicy", "strict-origin-when-cross-origin");
    const box = await frame.boundingBox(); expect(box?.width).toBeGreaterThanOrEqual(200); expect(box?.height).toBeGreaterThanOrEqual(200);
    expect(box?.x).toBeGreaterThanOrEqual(0); expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await expect(page.locator("audio")).toHaveCount(0);
    enabled = false;
    // Simulate foreground event, invokes actual availability refresh immediately.
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(frame).toHaveCount(0); await expect(input).toHaveCount(0);
    const before = visibilityRequests;
    await page.goto("/embed/study-desktop");
    await expect(nav.getByRole("button", { name: "Home", exact: true })).toBeVisible();
    await expect(nav.getByRole("button")).toHaveCount(3);
    await expect(nav.getByRole("button", { name: "YouTube", exact: true })).toHaveCount(0);
    await expect.poll(() => visibilityRequests).toBeGreaterThan(before);
    expect(await nav.getByRole("button", { name: "YouTube", exact: true }).count()).toBe(0);
    enabled = true;
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(nav.getByRole("button", { name: "YouTube", exact: true })).toBeVisible();
    await expect(nav.getByRole("button")).toHaveCount(4);
    const childGeometry = await geometry(nav);
    expect(childGeometry.overflow).toBe(false);
    expect(childGeometry.buttons.map(b => b.name)).toEqual(["Home", "Search", "Library", "YouTube"]);
    for (const b of childGeometry.buttons) { expect(b.width).toBeGreaterThanOrEqual(43.9); expect(b.height).toBeGreaterThanOrEqual(43.9); expect(b.fit).toBe(true); expect(b.hit).toBe(true); }
    const childYoutube = nav.getByRole("button", { name: "YouTube", exact: true });
    await (mobile ? childYoutube.tap() : childYoutube.click());
    await expect(page).toHaveURL(origin + "/embed/study-desktop");
    const childInput = page.getByLabel("YouTube or YouTube Music video link");
    await expect(childInput).toBeVisible(); await childInput.fill("https://www.youtube.com/watch?v=" + syntheticId);
    const childWatch = page.getByRole("button", { name: "Watch", exact: true }); await expect(childWatch).toBeEnabled();
    const beforeMetadata = metadataRequests, beforeFrames = iframeRequests;
    await (mobile ? childWatch.tap() : childWatch.click());
    await expect(frame).toBeVisible(); await expect.poll(() => iframeRequests).toBe(beforeFrames + 1);
    expect(metadataRequests).toBe(beforeMetadata + 1);
    const childBox = await frame.boundingBox(); expect(childBox?.width).toBeGreaterThanOrEqual(200); expect(childBox?.height).toBeGreaterThanOrEqual(200);
    enabled = false;
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(frame).toHaveCount(0); await expect(childInput).toHaveCount(0);
    await expect(nav.getByRole("button")).toHaveCount(3);
    console.log("YOUTUBE_NATIVE_MOCKED", JSON.stringify({ width, buttons: g.buttons, iframe: box, childGeometry, childBox, offUnloaded: true, childTabs: 4 }));
  }
  expect(external).toEqual([]); expect(errors).toEqual([]);
});
