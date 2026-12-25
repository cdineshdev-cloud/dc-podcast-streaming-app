import { expect, test, type Locator, type Page } from "@playwright/test";
import type { DownloadRecord } from "@/types/podcast";

// Compare actual browser paint at the inactive range and the surrounding glass.
// A screenshot, not computed CSS alone, proves the native control colors.
async function trackPaint(page: Page, slider: Locator) {
  await slider.scrollIntoViewIfNeeded();
  const rect = (await slider.boundingBox())!;
  const photo = await page.screenshot({ animations: "disabled" });
  return page.evaluate(async ({ data, rect }) => {
    const im = await createImageBitmap(new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], { type: "image/png" }));
    const c = new OffscreenCanvas(im.width, im.height), g = c.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(im, 0, 0); im.close();
    const scale = c.width / innerWidth;
    const color = (x: number, y: number) => Array.from(g.getImageData(Math.round(x * scale), Math.round(y * scale), 1, 1).data).slice(0, 3);
    const lum = (rgb: number[]) => rgb.map(n => n / 255).map(n => n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4).reduce((s, n, i) => s + n * [.2126, .7152, .0722][i], 0);
    const contrast = (a: number[], b: number[]) => (Math.max(lum(a), lum(b)) + .05) / (Math.min(lum(a), lum(b)) + .05);
    const y = rect.y + rect.height / 2;
    function sample(fraction: number) {
      const x = rect.x + rect.width * fraction;
      const immediate = [color(x, y - 7), color(x, y + 7)];
      // Scan real device-pixel rows. At fractional DPR, integer CSS-pixel
      // samples can skip a genuine one-CSS-pixel edge entirely. Require both
      // top and bottom painted edges, each against its immediate background.
      const px = Math.round(x * scale), py = Math.round(y * scale), radius = Math.ceil(5 * scale);
      const pixels = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => Array.from(g.getImageData(px, py + from + i, 1, 1).data).slice(0, 3));
      const topEdge = Math.max(...pixels(-radius, -1).map(track => contrast(track, immediate[0])));
      const bottomEdge = Math.max(...pixels(1, radius).map(track => contrast(track, immediate[1])));
      return { x, y, background: immediate, center: color(x, y), edge: Math.min(topEdge, bottomEdge), topEdge, bottomEdge };
    }
    const active = sample(.2), inactive = sample(.8), thumb = color(rect.x + rect.width / 2, y);
    const thumbGlass = [color(rect.x + rect.width / 2, y - 10), color(rect.x + rect.width / 2, y + 10)];
    // At half-progress, fill, remaining range and thumb are all real raster.
    return { active, inactive, progressContrast: contrast(active.center, inactive.center), thumb, thumbGlass, thumbContrast: Math.min(...thumbGlass.map(background => contrast(thumb, background))), rect };
  }, { data: photo.toString("base64"), rect });
}

async function selectedTheme(page: Page, theme: string) {
  await page.locator(".topbar-actions").getByRole("button", { name: "Choose theme" }).click();
  const d = page.getByRole("dialog", { name: "Choose theme" });
  await d.getByRole("button", { name: theme, exact: true }).click();
  await expect(d.getByRole("button", { name: theme, exact: true })).toHaveAttribute("aria-pressed", "true");
  await d.getByRole("button", { name: "Close theme picker" }).click();
  await expect(d).not.toBeVisible();
}

test("Light native playback range has discernible contrast and retains trusted seeking", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const mobile = testInfo.project.name === "mobile-chromium";
  if (mobile) await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/");
  const title = "Synthetic native contrast episode";
  // Cache a synthetic 40-second silent PCM WAV; no audio URL is requested.
  await page.evaluate(async title => {
    const b = new Uint8Array(44 + 8000 * 2 * 40), v = new DataView(b.buffer), t = (offset: number, value: string) => { for (let i = 0; i < value.length; i++) b[offset + i] = value.charCodeAt(i); };
    t(0, "RIFF"); v.setUint32(4, b.length - 8, true); t(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); t(36, "data"); v.setUint32(40, b.length - 44, true);
    const audioUrl = new URL("/native-range-contrast-local.wav", location.href).href;
    await (await caches.open("dc-podcast-audio-v1")).put(audioUrl, new Response(b, { headers: { "Content-Type": "audio/wav", "Content-Length": String(b.length) } }));
    const record: DownloadRecord = { episodeId: "native-range-contrast", title, audioUrl, downloadedAt: new Date(0).toISOString(), size: b.length, status: "complete" };
    await new Promise<void>((resolve, reject) => { const r = indexedDB.open("dc-podcast-listener-v1", 1); r.onupgradeneeded = () => { r.result.createObjectStore("episodeState", { keyPath: "episodeId" }); r.result.createObjectStore("downloads", { keyPath: "episodeId" }); r.result.createObjectStore("preferences"); }; r.onerror = () => reject(r.error); r.onsuccess = () => { const db = r.result, tx = db.transaction("downloads", "readwrite"); tx.objectStore("downloads").put(record); tx.oncomplete = () => { db.close(); resolve(); }; tx.onerror = () => { db.close(); reject(tx.error); }; }; });
  }, title);
  await page.reload(); await page.getByRole("button", { name: "Downloads", exact: true }).filter({ visible: true }).click();
  await page.getByRole("button", { name: "Play " + title, exact: true }).click();
  const mini = page.getByRole("region", { name: "Audio player" });
  await expect.poll(() => page.locator("audio").evaluate((a: HTMLAudioElement) => a.currentSrc.startsWith("blob:") && a.duration >= 40 && !a.paused)).toBe(true);
  await mini.getByRole("button", { name: "Pause", exact: true }).click();
  const miniSlider = mini.getByRole("slider", { name: "Playback position" });
  await miniSlider.focus(); await miniSlider.press("Home");
  for (let i = 0; i < 20; i++) await miniSlider.press("ArrowRight");
  await expect.poll(() => page.locator("audio").evaluate((a: HTMLAudioElement) => a.currentTime)).toBeCloseTo(20, 1);
  await expect(miniSlider).toHaveAttribute("aria-valuetext", "20 seconds elapsed, 20 seconds remaining");
  for (const name of ["Light", "System"]) {
    await page.emulateMedia({ colorScheme: "light", forcedColors: "none" }); await selectedTheme(page, name);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(miniSlider).toHaveCSS("appearance", "none");
    await expect(miniSlider).toHaveAttribute("type", "range");
    expect(await miniSlider.evaluate(el => (el as HTMLElement).style.getPropertyValue("--pod-range-progress"))).toBe("50%");
    const miniPaint = await trackPaint(page, miniSlider);
    console.log("NATIVE_RANGE_PAINT", JSON.stringify({ theme: name, mobile, stage: "mini", ...miniPaint }));
    expect.soft(miniPaint.inactive.edge, "Inactive range against its immediate glass").toBeGreaterThanOrEqual(3);
    expect.soft(miniPaint.progressContrast, "Elapsed/remaining track colors must be distinct").toBeGreaterThanOrEqual(3);
    expect.soft(miniPaint.thumbContrast, "Thumb must remain discernible against glass").toBeGreaterThanOrEqual(3);
    await mini.getByRole("button", { name: "Open Now Playing", exact: true }).click();
    const full = page.getByRole("dialog", { name: "Now Playing" }), slider = full.getByRole("slider", { name: "Playback position" });
    await expect(slider).toHaveCSS("appearance", "none");
    await expect(slider).toHaveAttribute("type", "range");
    expect(await slider.evaluate(el => (el as HTMLElement).style.getPropertyValue("--pod-range-progress"))).toBe("50%");
    const fullPaint = await trackPaint(page, slider);
    console.log("NATIVE_RANGE_PAINT", JSON.stringify({ theme: name, mobile, stage: "expanded", ...fullPaint }));
    expect.soft(fullPaint.inactive.edge).toBeGreaterThanOrEqual(3); expect.soft(fullPaint.progressContrast).toBeGreaterThanOrEqual(3); expect.soft(fullPaint.thumbContrast).toBeGreaterThanOrEqual(3);
    await page.screenshot({ path: testInfo.outputPath(name + "-native-range.png"), animations: "disabled" });
    await slider.focus();
    await slider.press("ArrowRight");
    expect(await slider.evaluate(el => ({ focused: document.activeElement === el && el.matches(":focus-visible"), outline: getComputedStyle(el).outlineStyle, width: parseFloat(getComputedStyle(el).outlineWidth) }))).toEqual({ focused: true, outline: "solid", width: 3 });
    await expect.poll(() => page.locator("audio").evaluate((a: HTMLAudioElement) => a.currentTime)).toBeCloseTo(21, 1);
    await expect.poll(() => slider.evaluate(el => parseFloat((el as HTMLElement).style.getPropertyValue("--pod-range-progress")))).toBeCloseTo(52.5, 1);
    await slider.press("ArrowLeft"); await expect.poll(() => page.locator("audio").evaluate((a: HTMLAudioElement) => a.currentTime)).toBeCloseTo(20, 1);
    // Trusted real drag must still advance the actual paused audio and the
    // same native keyboard path can restore half progress for the next theme.
    const bounds = (await slider.boundingBox())!, x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2, target = bounds.x + bounds.width * .75;
    if (mobile) { const cdp = await page.context().newCDPSession(page); try { await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); for (let i = 1; i <= 6; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + (target - x) * i / 6, y }] }); await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); } finally { await cdp.detach(); } }
    else { await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(target, y, { steps: 6 }); await page.mouse.up(); }
    await expect.poll(() => page.locator("audio").evaluate((a: HTMLAudioElement) => a.currentTime)).toBeGreaterThan(27);
    await slider.focus(); await slider.press("Home"); for (let i = 0; i < 20; i++) await slider.press("ArrowRight");
    await expect.poll(() => page.locator("audio").evaluate((a: HTMLAudioElement) => a.currentTime)).toBeCloseTo(20, 1);
    await full.getByRole("button", { name: "Close Now Playing", exact: true }).click();
  }
  await page.emulateMedia({ colorScheme: "dark" }); await selectedTheme(page, "System");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(miniSlider).toHaveCSS("appearance", "auto"); // Actual OS-resolved dark remains native.
  await page.emulateMedia({ forcedColors: "active", colorScheme: "light" }); await selectedTheme(page, "Light");
  await expect(miniSlider).toHaveCSS("appearance", "auto");
  await expect(miniSlider).toHaveAttribute("aria-valuetext", "20 seconds elapsed, 20 seconds remaining");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});
