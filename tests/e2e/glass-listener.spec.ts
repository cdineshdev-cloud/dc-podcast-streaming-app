import { expect, test } from "@playwright/test";
import type { DownloadRecord } from "@/types/podcast";

test("glass listener adapts the real mini-player and desktop artwork without losing playback actions", async ({ page, baseURL }, testInfo) => {
  test.setTimeout(90_000);
  const touch = testInfo.project.name === "mobile-chromium";
  // Synthetic silence, never a public audio request or fixture user data.
  const data = Buffer.alloc(44 + 8000 * 2 * 40);
  data.write("RIFF"); data.writeUInt32LE(data.length - 8, 4); data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22);
  data.writeUInt32LE(8000, 24); data.writeUInt32LE(16000, 28);
  data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34);
  data.write("data", 36); data.writeUInt32LE(data.length - 44, 40);
  await page.route("**/pod-glass-local-*.wav", route => route.fulfill({ contentType: "audio/wav", body: data }));
  await page.context().addCookies([{ name: "pod-theme", value: "light", url: baseURL! }]);
  if (touch) await page.setViewportSize({ width: 320, height: 690 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Playlists", exact: true })).toBeVisible();
  await page.evaluate(async () => {
    const cache = await caches.open("dc-podcast-audio-v1");
    const records: DownloadRecord[] = [];
    for (const i of [1, 2]) {
      const audioUrl = new URL("/pod-glass-local-" + i + ".wav", location.href).href;
      const response = await fetch(audioUrl);
      await cache.put(audioUrl, response);
      records.push({ episodeId: "glass-local-" + i, title: "தமிழ் Local episode " + i, audioUrl, downloadedAt: new Date(i * 1000).toISOString(), size: 640044, status: "complete" });
    }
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
        records.forEach(record => tx.objectStore("downloads").put(record));
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error); };
      };
    });
  });
  await page.reload();
  const downloads = page.getByRole("button", { name: "Downloads", exact: true }).filter({ visible: true });
  await downloads.click();
  // Follow the actual downloaded-episode list order, rather than assume the
  // storage implementation's sort order.
  const rows = page.locator(".episode-row");
  await expect(rows).toHaveCount(2);
  const title = (await rows.first().locator("h3").textContent())!;
  const nextTitle = (await rows.nth(1).locator("h3").textContent())!;
  await rows.first().getByRole("button", { name: "Play " + title, exact: true }).click();
  const mini = page.getByRole("region", { name: "Audio player" });
  await expect(mini).toBeVisible();
  await expect.poll(() => page.locator("audio").evaluate((audio: HTMLAudioElement) => audio.currentSrc.startsWith("blob:") && audio.duration >= 40 && !audio.paused)).toBe(true);
  const summary = mini.getByRole("button", { name: "Open Now Playing", exact: true });
  await expect(summary).toHaveAccessibleDescription(title + " Downloaded for offline listening.");
  await expect(mini).toHaveCSS("background-color", "rgba(255, 255, 255, 0.87)");
  await expect(mini).toHaveCSS("backdrop-filter", /blur\(12px\)/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (touch) {
    const nav = page.getByRole("navigation", { name: "Mobile navigation" });
    await expect(nav).toBeVisible();
    const next = mini.getByRole("button", { name: "Next episode", exact: true });
    await expect(next).toBeVisible();
    const box = (await next.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    await next.click();
    await expect(summary.locator("strong")).toHaveText(nextTitle);
    await expect(summary).toHaveAccessibleDescription(new RegExp(nextTitle));
  }
  const trigger = mini.getByRole("button", { name: "Open Now Playing" });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Now Playing" });
  await expect(dialog).toBeVisible();
  // Watch-page redesign intentionally puts the media above the title and
  // controls on both desktop and mobile, with the same aspect ratio.
  // Sample one visual frame atomically; independent async boundingBox calls
  // during the entrance animation compare different transforms.
  const {stage,art,controls,titleBox}=await dialog.evaluate(el=>{
    const rect=(selector:string)=>{const r=el.querySelector(selector)!.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};};
    return {stage:rect(".pod-audio-stage"),art:rect(".cover-hero"),controls:rect(".full-controls"),titleBox:rect(".now-playing-copy")};
  });
  expect(stage.width / stage.height).toBeCloseTo(16 / 9, 1);
  expect(stage.y + stage.height).toBeLessThanOrEqual(titleBox.y);
  expect(titleBox.y + titleBox.height).toBeLessThan(controls.y);
  expect(art.x).toBeGreaterThanOrEqual(stage.x);
  expect(art.x + art.width).toBeLessThanOrEqual(stage.x + stage.width + 1);
  for (const name of ["Previous episode", "Next episode", "Rewind 10 seconds", "Forward 10 seconds"]) {
    await expect(dialog.getByRole("button", { name, exact: true })).toBeVisible();
  }
  await expect(dialog.getByRole("slider", { name: "Playback position" })).toBeVisible();
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await dialog.getByRole("button", { name: "Close Now Playing" }).click();
  await expect(dialog).not.toBeVisible();
  const themeTrigger = page.locator(".topbar-actions").getByRole("button", { name: "Choose theme" });
  await themeTrigger.click();
  const picker = page.getByRole("dialog", { name: "Choose theme" });
  await picker.getByRole("button", { name: "Dark", exact: true }).click();
  await picker.getByRole("button", { name: "Close theme picker" }).click();
  await expect(mini).toHaveCSS("background-color", "rgba(41, 41, 51, 0.886)");
  await expect(mini).toHaveCSS("backdrop-filter", /blur\(12px\)/);
  await page.emulateMedia({ forcedColors: "active" });
  await expect(mini).toHaveCSS("backdrop-filter", "none");
  await expect(mini.getByRole("button", { name: "Open Now Playing" })).toBeVisible();
  await expect(downloads).toHaveCSS("outline-style", "solid");
});

