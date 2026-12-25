import { expect, test } from "@playwright/test";

test("mute restores the listener's last audible volume rather than jumping to maximum", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "mobile-chromium", "Volume slider is available on desktop; touch devices use system volume.");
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
  const volume = mini.getByRole("slider", { name: "Volume" });
  await expect(volume).toBeVisible();
  await expect.poll(() => page.locator("audio").evaluate((audio: HTMLAudioElement) => audio.currentSrc.startsWith("blob:") && audio.duration >= 40 && !audio.paused)).toBe(true);
  const currentVolume = () => page.locator("audio").evaluate((audio: HTMLAudioElement) => audio.volume);
  // A previous session left volume at zero; unmute must not default to 100%.
  await expect(volume).toHaveAttribute("aria-valuetext", "0%");
  await mini.getByRole("button", { name: "Unmute", exact: true }).click();
  await expect.poll(currentVolume).toBe(0.5);
  async function chooseVolume(value: number) {
    await volume.focus();
    await volume.press("Home");
    for (let n = 0; n < Math.round(value / .05); n++) await volume.press("ArrowRight");
    await expect.poll(currentVolume).toBeCloseTo(value, 2);
    await expect(volume).toHaveAttribute("aria-valuetext", Math.round(value * 100) + "%");
  }
  await chooseVolume(.3);
  await mini.getByRole("button", { name: "Mute", exact: true }).click();
  await expect.poll(currentVolume).toBe(0);
  await expect(volume).toHaveAttribute("aria-valuetext", "0%");
  await mini.getByRole("button", { name: "Unmute", exact: true }).click();
  await expect.poll(currentVolume).toBeCloseTo(.3, 2);
  await expect(volume).toHaveAttribute("aria-valuetext", "30%");
  // Keyboard zero on the range also retains the most recent positive choice.
  await chooseVolume(.6);
  await volume.press("Home");
  await expect.poll(currentVolume).toBe(0);
  await mini.getByRole("button", { name: "Unmute", exact: true }).click();
  await expect.poll(currentVolume).toBeCloseTo(.6, 2);
  await expect(volume).toHaveAttribute("aria-valuetext", "60%");
  // A fresh mounted player has no in-memory history, but a positive saved
  // volume still must be captured if the listener immediately sets zero.
  await page.reload();
  await page.getByRole("button", { name: "Downloads", exact: true }).filter({ visible: true }).click();
  await page.getByRole("button", { name: "Play Silent volume test", exact: true }).click();
  await expect(volume).toHaveAttribute("aria-valuetext", "60%");
  await volume.focus();
  await volume.press("Home");
  await expect.poll(currentVolume).toBe(0);
  await mini.getByRole("button", { name: "Unmute", exact: true }).click();
  await expect.poll(currentVolume).toBeCloseTo(.6, 2);
  await expect(volume).toHaveAttribute("aria-valuetext", "60%");
});
