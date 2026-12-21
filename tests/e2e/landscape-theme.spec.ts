import { expect, test } from "@playwright/test";

test("mobile rotation keeps navigation and the selected theme without reloading", async ({ page, baseURL }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-chromium", "Uses a touch viewport.");
  await page.context().addCookies([{name:"pod-theme",value:"retro",url:baseURL!}]);
  await page.setViewportSize({ width: 393, height: 851 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Playlists", exact: true })).toBeVisible();
  const html = page.locator("html");
  const navbar = page.locator(".mobile-nav");
  const theme = page.locator('meta[name="theme-color"]');
  const expectedColor = "#fff3d9";
  await page.evaluate(() => { document.documentElement.dataset.rotationProof = "same-page"; });

  for (const [width, height] of [[393,851], [851,393], [844,390], [393,851]]) {
    await page.setViewportSize({ width, height });
    await expect(navbar).toBeVisible();
    await expect(html).toHaveAttribute("data-theme", "retro");
    await expect(html).toHaveAttribute("data-rotation-proof", "same-page");
    await expect(theme).toHaveAttribute("content", expectedColor);
    await expect(html).toHaveCSS("background-color", "rgb(255, 243, 217)");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  await page.setViewportSize({ width: 851, height: 393 });
  // Simulate cutout insets that stock browser emulation reports as zero.
  await html.evaluate(el => {
    el.style.setProperty("--pod-safe-left", "32px");
    el.style.setProperty("--pod-safe-right", "20px");
    el.style.setProperty("--pod-safe-top", "16px");
  });
  await expect(page.locator(".topbar")).toHaveCSS("padding-top", "16px");
  await expect(page.locator(".topbar")).toHaveCSS("padding-left", "48px");
  await expect(navbar).toHaveCSS("padding-right", "28px");
});

test("the first document paints the saved theme without client JavaScript", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false, viewport: { width: 851, height: 393 } });
  try {
    await context.addCookies([{ name: "pod-theme", value: "sketch", url: baseURL! }]);
    const page = await context.newPage();
    await page.goto("/");
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#f7f7f5");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "sketch");
    await expect(page.locator("html")).toHaveCSS("background-color", "rgb(247, 247, 245)");
    expect(await page.locator("html").getAttribute("style")).toContain("var(--bg, #f7f7f5)");
  } finally {
    await context.close();
  }
});
