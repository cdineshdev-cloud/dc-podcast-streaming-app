import { devices, expect, test } from "@playwright/test";

test("Pod serves installable standalone metadata and correctly sized branded icons", async ({ page, request }) => {
  await page.goto("/");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/manifest.webmanifest");
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute("href", "/icons/apple-touch-icon.png?v=2");
  const response = await request.get("/manifest.webmanifest");
  expect(response.ok()).toBe(true);
  const manifest = await response.json();
  expect(manifest).toMatchObject({ name: "Pod", id: "/", scope: "/", start_url: "/", display: "standalone" });
  expect(manifest).not.toHaveProperty("orientation");
  expect(manifest.background_color).toBe("#090c0a");
  expect(manifest.theme_color).toBe(manifest.background_color);
  expect(manifest.icons).toEqual(expect.arrayContaining([expect.objectContaining({ sizes: "512x512", purpose: "maskable" })]));
  const sizes = [...manifest.icons, { src: "/icons/apple-touch-icon.png?v=2", sizes: "180x180" }];
  for (const icon of sizes) {
    const image = await request.get(icon.src);
    expect(image.ok()).toBe(true);
    const png = await image.body();
    expect([png.readUInt32BE(16), png.readUInt32BE(20)].join("x")).toBe(icon.sizes);
  }
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  const cdp = await page.context().newCDPSession(page);
  try {
    const result = await cdp.send("Page.getInstallabilityErrors");
    expect(result.installabilityErrors).toEqual([]);
  } finally {
    await cdp.detach();
  }
});

test("the Install icon uses Chromium's native prompt when available", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Playlists", exact: true })).toBeVisible();
  await expect(async () => {
    await page.evaluate(() => {
      const event = new Event("beforeinstallprompt", { cancelable: true });
      Object.defineProperty(event, "prompt", { value: async () => {
        document.body.dataset.podNativeInstallPrompt = "called";
        return { outcome: "accepted" };
      } });
      window.dispatchEvent(event);
    });
    await expect(page.getByRole("button", { name: "Install Pod", exact: true })).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 5000 });
  await page.getByRole("button", { name: "Install Pod", exact: true }).click();
  await expect(page.locator("body")).toHaveAttribute("data-pod-native-install-prompt", "called");
  await expect(page.getByRole("button", { name: "Install Pod", exact: true })).toHaveCount(0);
});

test("iPhone-sized browser shows clear install help and can dismiss it", async ({ browser, baseURL }) => {
  const { defaultBrowserType: _, ...phone } = devices["iPhone 13"];
  void _;
  const context = await browser.newContext({ ...phone, baseURL });
  try {
    const page = await context.newPage();
    await page.goto("/");
    await page.getByRole("button", { name: "Install Pod", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Install Pod", exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("Add to Home Screen", { exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "Done", exact: true }).click();
    await expect(dialog).not.toBeVisible();
  } finally {
    await context.close();
  }
});

test("home screen Search and Downloads shortcuts open the named screen", async ({ page }) => {
  await page.goto("/?view=search");
  await expect(page.getByRole("heading", { name: "Search", exact: true })).toBeVisible();
  await page.goto("/?view=downloads");
  await expect(page.getByRole("heading", { name: "Downloads", exact: true })).toBeVisible();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await page.context().setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Downloads", exact: true })).toBeVisible();
});

