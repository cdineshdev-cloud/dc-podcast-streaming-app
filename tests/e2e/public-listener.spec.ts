import { expect, test } from "@playwright/test";

test("home shows the playlist grid without demo content or a listener login", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Playlists", exact: true })).toBeVisible();
  await expect(page.getByText("Download pannitu kealunga bandwidth poirum 🥺", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ideas that stay with you." })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /sign in/i })).toHaveCount(0);
});

test("a listener can search published titles and recover from an empty result", async ({ page }) => {
  await page.goto("/");
  const search = page.getByRole("button", { name: "Search", exact: true }).filter({ visible: true });
  await search.click();
  const input = page.getByRole("textbox", { name: "Search podcasts and episodes" });
  await expect(input).toBeFocused();
  await input.fill("pod-qa-no-such-title-2026");
  await expect(page.getByRole("heading", { name: "No matching episodes" })).toBeVisible();
  await input.clear();
  await expect(page.getByRole("heading", { name: "Search Pod playlists & episodes" })).toBeVisible();
});

test("Now Playing scrubs offline, closes by keyboard and fits the listener viewport", async ({ page }, testInfo) => {
  test.setTimeout(75_000);
  await page.route("**/pod-qa-tone.wav", async (route) => {
    const data = Buffer.alloc(44 + 8000 * 2 * 40);
    data.write("RIFF"); data.writeUInt32LE(data.length - 8, 4); data.write("WAVEfmt ", 8);
    data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22);
    data.writeUInt32LE(8000, 24); data.writeUInt32LE(16000, 28);
    data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34);
    data.write("data", 36); data.writeUInt32LE(data.length - 44, 40);
    await route.fulfill({ contentType: "audio/wav", body: data });
  });
  await page.goto("/");
  const title = "தமிழ் • " + "LongEpisodeTitle".repeat(10);
  await page.evaluate(async (title) => {
    const audioUrl = new URL("/pod-qa-tone.wav", location.href).href;
    const response = await fetch(audioUrl);
    await (await caches.open("dc-podcast-audio-v1")).put(audioUrl, response);
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open("dc-podcast-listener-v1", 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore("episodeState", { keyPath: "episodeId" });
        request.result.createObjectStore("downloads", { keyPath: "episodeId" });
        request.result.createObjectStore("preferences");
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction("downloads", "readwrite");
        tx.objectStore("downloads").put({ episodeId: "qa-tone", title, audioUrl, downloadedAt: new Date(0).toISOString(), size: 640044, status: "complete" });
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error); };
      };
    });
  }, title);
  await page.reload();
  await page.getByRole("button", { name: "Downloads", exact: true }).filter({ visible: true }).click();

  await page.locator(".topbar-actions").getByRole("button", { name: "Choose theme" }).click();
  const themes = page.getByRole("dialog", { name: "Choose theme" });
  await themes.getByRole("button", { name: "Dusk", exact: true }).click();
  await themes.getByRole("button", { name: "Close theme picker" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dusk");
  await page.getByRole("button", { name: "Play " + title }).click();
  const trigger = page.getByRole("button", { name: "Open Now Playing" });
  await expect(trigger).toBeVisible();
  await trigger.focus();
  await trigger.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Now Playing" });
  await expect(dialog).toBeVisible();
  await expect(page.locator(".app-shell")).toHaveClass(/has-player/);
  await expect(dialog.locator(".cover-hero")).toHaveCSS("border-radius", "50%");
  // The circular Dusk artwork must not clip its duplicate fallback caption.
  // The complete, accessible authored title remains the actual heading below.
  const decorativeCaption = dialog.locator(".cover-hero > span");
  await expect(decorativeCaption).toHaveCount(1);
  await expect(decorativeCaption).toBeHidden();
  await expect(dialog.getByRole("heading", { name: title, exact: true })).toBeVisible();
  await expect(dialog.getByRole("slider", { name: "Playback position" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Close Now Playing" })).toBeFocused();
  const slider = dialog.getByRole("slider", { name: "Playback position" });
  await expect.poll(() => page.locator("audio").evaluate((audio: HTMLAudioElement) => audio.currentSrc.startsWith("blob:") && audio.duration >= 40 && !audio.paused)).toBe(true);
  await page.context().setOffline(true);
  await slider.scrollIntoViewIfNeeded();
  const box = (await slider.boundingBox())!;
  const startX = Math.round(box.x + box.width * .15);
  const endX = Math.round(box.x + box.width * .75);
  const y = Math.round(box.y + box.height / 2);
  const before = await page.locator("audio").evaluate((audio: HTMLAudioElement) => audio.currentTime);
  const mobile = testInfo.project.name === "mobile-chromium";
  const cdp = mobile ? await page.context().newCDPSession(page) : null;
  if (cdp) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: startX, y }] });
    for (let i = 1; i <= 6; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: Math.round(startX + (endX - startX) * i / 6), y }] });
  } else {
    await page.mouse.move(startX, y);
    await page.mouse.down();
    await page.mouse.move(endX, y, { steps: 6 });
  }
  await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(22);
  expect(await page.locator("audio").evaluate((audio: HTMLAudioElement) => audio.currentTime)).toBeLessThan(before + 4);
  await expect(dialog.getByText("Buffering…", { exact: true })).toHaveCount(0);
  if (cdp) await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  else await page.mouse.up();
  await expect.poll(() => page.locator("audio").evaluate((audio: HTMLAudioElement) => audio.currentTime)).toBeGreaterThan(22);
  await page.context().setOffline(false);
  const beforeKey = Number(await slider.inputValue());
  await slider.press("ArrowRight");
  await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(beforeKey);

  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await dialog.getByRole("button", { name: "Like", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Like", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.screenshot({ path: testInfo.outputPath("now-playing.png"), animations: "disabled" });
  for (const width of [320, 360, 375, 390, 414, 480, 768, 961, 1024, 1280, 1440, 1920, 2560]) {
    await page.setViewportSize({ width, height: width < 768 ? 740 : 900 });
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth), `player width ${width}`).toBe(true);
    expect(await dialog.getByRole("button", { name: "Next episode" }).evaluate((el) => el.getBoundingClientRect().right <= innerWidth)).toBe(true);
  }
  await page.setViewportSize({ width: 740, height: 390 });
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("public Pod exposes no Admin navigation on mobile or desktop", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Admin sign-in", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Admin", exact: true })).toHaveCount(0);
  await expect(page.locator('a[href="/admin"], .mobile-admin-link')).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Playlists", exact: true })).toBeVisible();
  await page.goto("/?admin=1");
  await expect(page.getByRole("heading", { name: "Playlists", exact: true })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Guess admin email" })).toHaveCount(0);
});

test("short Home does not scroll merely to reserve a player", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const home = page.getByRole("heading", { name: "Playlists", exact: true });
  await expect(home).toBeVisible();
  await expect(page.locator(".app-shell")).not.toHaveClass(/has-player/);
  const before = await page.evaluate(() => ({
    height: document.documentElement.scrollHeight,
    viewport: innerHeight,
  }));
  expect(before.height).toBeLessThanOrEqual(before.viewport);
});


test("embedded Pod plays cached synthetic episode offline and exports a portable saved-list link", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/embed/study-desktop");
  const title = "Synthetic embedded audio";
  await page.evaluate(async (title) => {
    const bytes = new Uint8Array(44 + 8000 * 2 * 10);
    const v = new DataView(bytes.buffer);
    const label = (n: number, s: string) => [...s].forEach((c, i) => { bytes[n + i] = c.charCodeAt(0); });
    label(0, "RIFF"); v.setUint32(4, bytes.length - 8, true); label(8, "WAVEfmt ");
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    label(36, "data"); v.setUint32(40, bytes.length - 44, true);
    const audioUrl = new URL("/qa-embedded-silent.wav", location.href).href;
    await (await caches.open("dc-podcast-audio-v1")).put(audioUrl, new Response(bytes, { headers: { "Content-Type": "audio/wav" } }));
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open("dc-podcast-listener-v1", 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore("episodeState", { keyPath: "episodeId" });
        request.result.createObjectStore("downloads", { keyPath: "episodeId" });
        request.result.createObjectStore("preferences");
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction("downloads", "readwrite");
        tx.objectStore("downloads").put({ episodeId: "qa-embedded", title, audioUrl, downloadedAt: new Date(0).toISOString(), size: bytes.length, status: "complete" });
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error); };
      };
    });
  }, title);
  await page.reload();
  await page.getByRole("button", { name: "Downloads", exact: true }).filter({ visible: true }).click();
  await expect(page.getByLabel("Pod backup link")).toHaveValue("https://dc-podcast-streaming-app-hygu.vercel.app/?view=downloads#saved=qa-embedded");
  await expect(page.getByText("Offline ready")).toBeVisible();
  await page.waitForFunction(() => navigator.serviceWorker.controller?.scriptURL.endsWith("/embed/study-desktop-sw.js"), undefined, { timeout: 60_000 });
  await page.context().setOffline(true);
  try {
    // Reopen in a fresh document, not just a still-mounted player.
    const cold = await page.reload({ waitUntil: "domcontentloaded" });
    expect(cold?.fromServiceWorker()).toBe(true);
    await expect(page.getByLabel("Pod backup link")).toHaveValue("https://dc-podcast-streaming-app-hygu.vercel.app/?view=downloads#saved=qa-embedded");
    await page.getByRole("button", { name: "Play " + title }).click();
    await expect.poll(() => page.locator("audio").evaluate((a: HTMLAudioElement) => a.currentSrc.startsWith("blob:") && a.duration >= 10 && !a.paused)).toBe(true);
  } finally { await page.context().setOffline(false); }
  await page.getByRole("button", { name: "Remove offline download: " + title }).click();
  await expect(page.getByLabel("Pod backup link")).toHaveCount(0);
});


