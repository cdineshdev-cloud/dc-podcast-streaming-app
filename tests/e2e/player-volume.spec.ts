import { expect, test } from "@playwright/test";

test("mute restores the listener's last audible volume rather than jumping to maximum", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "mobile-chromium", "Volume control is verified on desktop; touch devices use system volume.");
  test.setTimeout(75_000);
  // Local silent PCM fixture; no external track fetch or user content.
  const data = Buffer.alloc(44 + 8000 * 2 * 40);
  data.write("RIFF"); data.writeUInt32LE(data.length - 8, 4); data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22);
  data.writeUInt32LE(8000, 24); data.writeUInt32LE(16000, 28);
  data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34);
  data.write("data", 36); data.writeUInt32LE(data.length - 44, 40);
  await page.route("**/pod-volume-local.wav", route => route.fulfill({ contentType: "audio/wav", body: data }));
  await page.goto("/");
  await page.evaluate(async () => {
    const audioUrl = new URL("/pod-volume-local.wav", location.href).href;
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
        const tx = db.transaction(["downloads", "preferences"], "readwrite");
        tx.objectStore("downloads").put({ episodeId: "volume-local", title: "Silent volume test", audioUrl, downloadedAt: new Date(0).toISOString(), size: 640044, status: "complete" });
        tx.objectStore("preferences").put(0, "volume");
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error); };
      };
    });
  });
  await page.reload();
  await page.getByRole("button", { name: "Downloads", exact: true }).filter({ visible: true }).click();
  await page.getByRole("button", { name: "Play Silent volume test", exact: true }).click();
  const mini = page.getByRole("region", { name: "Audio player" });
  await expect(mini).toBeVisible();
  await expect.poll(() => page.locator("audio").evaluate((audio: HTMLAudioElement) => audio.currentSrc.startsWith("blob:") && audio.duration >= 40 && !audio.paused)).toBe(true);
  const currentVolume = () => page.locator("audio").evaluate((audio: HTMLAudioElement) => audio.volume);
  // Tap resize once to enter Priority 2 (Play/Pause, Expand, Volume, Close)
  await mini.getByRole("button", { name: "Resize mini player", exact: true }).click();
  const unmute = mini.getByRole("button", { name: "Unmute", exact: true });
  await expect(unmute).toBeVisible();
  // A previous session left volume at zero; unmute must not default to 100%.
  await unmute.click();
  await expect.poll(currentVolume).toBe(0.5);
  await mini.getByRole("button", { name: "Mute", exact: true }).click();
  await expect.poll(currentVolume).toBe(0);
  await mini.getByRole("button", { name: "Unmute", exact: true }).click();
  await expect.poll(currentVolume).toBe(0.5);
  // Tap resize once more to enter Priority 3 (Rewind 10, Play/Pause, Forward 10, Expand, Volume, Close)
  await mini.getByRole("button", { name: "Resize mini player", exact: true }).click();
  await expect(mini.getByRole("button", { name: "Rewind 10 seconds", exact: true })).toBeVisible();
  await expect(mini.getByRole("button", { name: "Forward 10 seconds", exact: true })).toBeVisible();
});
