import { expect, test } from "@playwright/test";
import type { DownloadRecord } from "@/types/podcast";

test("queue boundaries announce unavailable controls without losing keyboard focus, and seek reports actual time", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const touch = testInfo.project.name === "mobile-chromium";
  // Synthetic local silent audio; no real catalogue track is requested.
  const data = Buffer.alloc(44 + 8000 * 2 * 40);
  data.write("RIFF"); data.writeUInt32LE(data.length - 8, 4); data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22);
  data.writeUInt32LE(8000, 24); data.writeUInt32LE(16000, 28);
  data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34);
  data.write("data", 36); data.writeUInt32LE(data.length - 44, 40);
  await page.route("**/pod-queue-local-*.wav", route => route.fulfill({ contentType: "audio/wav", body: data }));
  if (touch) await page.setViewportSize({ width: 320, height: 690 });
  await page.goto("/");
  await page.evaluate(async () => {
    const cache = await caches.open("dc-podcast-audio-v1");
    const records: DownloadRecord[] = [];
    for (const i of [1, 2]) {
      const audioUrl = new URL("/pod-queue-local-" + i + ".wav", location.href).href;
      await cache.put(audioUrl, await fetch(audioUrl));
      records.push({ episodeId: "queue-local-" + i, title: "Silent queue test " + i, audioUrl, downloadedAt: new Date(i * 1000).toISOString(), size: 640044, status: "complete" });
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
  await page.getByRole("button", { name: "Downloads", exact: true }).filter({ visible: true }).click();
  const rows = page.locator(".episode-row");
  await expect(rows).toHaveCount(2);
  const firstTitle = (await rows.first().locator("h3").textContent())!;
  const lastTitle = (await rows.last().locator("h3").textContent())!;
  await rows.first().getByRole("button", { name: "Play " + firstTitle, exact: true }).click();
  const mini = page.getByRole("region", { name: "Audio player" });
  const dockBounds = (await mini.boundingBox())!;
  expect(dockBounds.width).toBeLessThanOrEqual(224);
  expect(dockBounds.x + dockBounds.width).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
  expect(dockBounds.x).toBeGreaterThan(0);
  if (touch) {
    const navBounds = (await page.getByRole("navigation", {name:"Mobile navigation"}).boundingBox())!;
    expect(dockBounds.y + dockBounds.height).toBeLessThanOrEqual(navBounds.y);
  }
  await expect(mini.locator(".pod-audio-mini-stage")).toBeVisible();
  await expect(mini.locator("video, iframe")).toHaveCount(0);
  for (const name of ["Previous episode","Next episode","Rewind 10 seconds","Forward 10 seconds","Close audio player"]) {
    const control = mini.getByRole("button",{name,exact:true});
    await expect(control).toBeVisible();
    const box = (await control.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  await page.screenshot({path:testInfo.outputPath("audio-mini-dock.png"),animations:"disabled"});
  const miniNext = mini.getByRole("button", { name: "Next episode", exact: true });
  await expect(miniNext).toBeEnabled();
  if (!touch) await expect(mini.getByRole("button", { name: "Previous episode", exact: true })).toBeDisabled();
  await expect.poll(() => page.locator("audio").evaluate((audio: HTMLAudioElement) => audio.currentSrc.startsWith("blob:") && audio.duration >= 40 && !audio.paused)).toBe(true);
  // The Media Session API exposes real audio metadata and state. A hidden
  // document event must not tear down or pause the actual HTMLAudio.
  await expect.poll(()=>page.evaluate(()=>navigator.mediaSession.metadata?.title)).toBe(firstTitle);
  await expect.poll(()=>page.evaluate(()=>navigator.mediaSession.playbackState)).toBe("playing");
  const audibleBefore=await page.locator("audio").evaluate((audio:HTMLAudioElement)=>({src:audio.currentSrc,time:audio.currentTime}));
  await page.evaluate(()=>{Object.defineProperty(document,"visibilityState",{configurable:true,get:()=>"hidden"});document.dispatchEvent(new Event("visibilitychange"));});
  await expect.poll(()=>page.locator("audio").evaluate((audio:HTMLAudioElement)=>audio.currentTime)).toBeGreaterThan(audibleBefore.time);
  expect(await page.locator("audio").evaluate((audio:HTMLAudioElement)=>({src:audio.currentSrc,paused:audio.paused}))).toEqual({src:audibleBefore.src,paused:false});
  await page.evaluate(()=>{Object.defineProperty(document,"visibilityState",{configurable:true,get:()=>"visible"});document.dispatchEvent(new Event("visibilitychange"));});
  await expect.poll(()=>page.evaluate(()=>navigator.mediaSession.playbackState)).toBe("playing");
  await mini.getByRole("button", { name: "Pause", exact: true }).click();
  await expect.poll(() => page.locator("audio").evaluate((audio: HTMLAudioElement) => audio.paused)).toBe(true);
  const miniSeek = mini.getByRole("slider", { name: "Playback position" });
  await miniSeek.focus();
  await miniSeek.press("Home");
  await miniSeek.press("ArrowRight");
  await expect.poll(() => page.locator("audio").evaluate((audio: HTMLAudioElement) => audio.currentTime)).toBeCloseTo(1, 1);
  await expect(miniSeek).toHaveAttribute("aria-valuetext", "1 second elapsed, 39 seconds remaining");
  await expect(mini.locator(".pod-playback-strip > span")).toHaveAttribute("style", /width: 2.5%/);
  await mini.getByRole("button", { name: "Open Now Playing" }).click();
  const full = page.getByRole("dialog", { name: "Now Playing" });
  await expect(full.getByRole("region", { name: "Up next" }).getByRole("button", { name: "Play next " + lastTitle })).toBeVisible();
  const stage = await full.locator(".pod-audio-stage").boundingBox();
  expect(stage!.width / stage!.height).toBeCloseTo(16/9, 1);
  const titleBox = (await full.locator(".now-playing-copy").boundingBox())!;
  const actions = (await full.getByRole("group", { name: "Episode actions" }).boundingBox())!;
  const thumbnail = (await full.locator(".pod-next-thumbnail").first().boundingBox())!;
  const body = (await full.locator(".now-playing-body").boundingBox())!;
  expect(Math.abs(stage!.x - body.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(stage!.width - body.width)).toBeLessThanOrEqual(1);
  expect(titleBox.y - stage!.y - stage!.height).toBeLessThanOrEqual(16);
  expect(actions.y - titleBox.y - titleBox.height).toBeLessThanOrEqual(12);
  expect(thumbnail.width).toBeGreaterThanOrEqual(98);
  expect(thumbnail.width / thumbnail.height).toBeCloseTo(16/9, 1);
  expect(await full.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(full.locator("video, iframe")).toHaveCount(0);
  const imageFrame = await full.locator(".pod-audio-stage .cover-hero").boundingBox();
  expect(imageFrame!.width).toBeCloseTo(stage!.width,0);
  await page.screenshot({path:testInfo.outputPath("audio-watch.png"),animations:"disabled"});
  await full.getByRole("region", { name: "Up next" }).scrollIntoViewIfNeeded();
  await page.screenshot({path:testInfo.outputPath("audio-watch-queue.png"),animations:"disabled"});
  const prev = full.getByRole("button", { name: "Previous episode", exact: true });
  const next = full.getByRole("button", { name: "Next episode", exact: true });
  await expect(full.getByRole("slider", { name: "Playback position" })).toHaveAttribute("aria-valuetext", "1 second elapsed, 39 seconds remaining");
  await expect(prev).toBeDisabled();
  await expect(next).toBeEnabled();
  await prev.focus();
  await prev.press("Enter");
  await expect(full.getByRole("heading", { name: firstTitle, exact: true })).toBeVisible();
  await next.focus();
  await next.press("Enter");
  await expect(full.getByRole("heading", { name: lastTitle, exact: true })).toBeVisible();
  await expect(next).toBeDisabled();
  await expect(full.getByText("No more episodes in this queue.")).toBeVisible();
  await expect(next).toBeFocused();
  await expect(prev).toBeEnabled();
  await next.press("Enter");
  await expect(full.getByRole("heading", { name: lastTitle, exact: true })).toBeVisible();
  await full.getByRole("button", { name: "Close Now Playing", exact: true }).click();
  await expect(miniNext).toBeDisabled();
  await mini.getByRole("button", { name: "Open Now Playing" }).click();
  await prev.focus();
  await prev.press("Enter");
  await expect(full.getByRole("heading", { name: firstTitle, exact: true })).toBeVisible();
  await expect(prev).toBeDisabled();
  await expect(prev).toBeFocused();
  await expect(next).toBeEnabled();
  await full.getByRole("button", { name: "Close Now Playing", exact: true }).click();
  await mini.getByRole("button", { name: "Pause", exact: true }).click();
  const seek = mini.getByRole("slider", { name: "Playback position" });
  await seek.focus(); await seek.press("Home"); for (let i=0;i<7;i++) await seek.press("ArrowRight");
  await expect.poll(() => page.locator("audio").evaluate((a:HTMLAudioElement) => a.currentTime)).toBeCloseTo(7,1);
  await mini.getByRole("button", { name: "Close audio player" }).click();
  await expect(mini).toHaveCount(0);
  await expect(page.locator(".app-shell")).not.toHaveClass(/has-audio-dock/);
  await expect.poll(() => page.locator("audio").evaluate((a:HTMLAudioElement) => !a.getAttribute("src") && a.paused)).toBe(true);
  await expect(rows).toHaveCount(2);
  await rows.first().getByRole("button", { name: "Play " + firstTitle, exact:true }).click();
  await expect(mini).toBeVisible();
  await expect.poll(() => page.locator("audio").evaluate((a:HTMLAudioElement) => a.currentTime)).toBeGreaterThanOrEqual(7);
  await expect(miniNext).toBeEnabled();
});

