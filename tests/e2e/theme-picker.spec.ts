import { expect, test } from "@playwright/test";

test("theme picker shows all Pod palettes, checks the active choice and remembers it", async ({ page }, testInfo) => {
  await page.goto("/");
  const trigger = page.locator(".topbar-actions").getByRole("button", { name: "Choose theme", exact: true });
  await trigger.press("Enter");
  const picker = page.getByRole("dialog", { name: "Choose theme", exact: true });
  await expect(picker).toBeVisible();
  await expect(picker.getByRole("button", { name: "Dark", exact: true })).toHaveAttribute("aria-pressed", "true");
  for (const [name, id, background] of [["Focus","focus","rgb(24, 24, 21)"],["Retro","retro","rgb(255, 243, 217)"],["Sketch","sketch","rgb(247, 247, 245)"],["Dusk","dusk","rgb(41, 40, 52)"],["Light","light","rgb(244, 247, 244)"],["Dark","dark","rgb(9, 12, 10)"],["Retro","retro","rgb(255, 243, 217)"]]) {
    const option = picker.getByRole("button", { name, exact: true });
    await option.click();
    await expect(option).toHaveAttribute("aria-pressed", "true");
    await expect(picker.locator('button[aria-pressed="true"]')).toHaveCount(1);
    await expect(page.locator("html")).toHaveAttribute("data-theme", id);
    await expect(page.locator("body")).toHaveCSS("background-color", background);
    const chromeColor = await page.locator('meta[name="theme-color"]').getAttribute("content");
    expect(chromeColor).toBe(await page.locator("html").evaluate(el => getComputedStyle(el).getPropertyValue("--bg").trim()));
    expect(await picker.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  if (testInfo.project.name === "mobile-chromium") await page.screenshot({ path: testInfo.outputPath("pod-theme-picker.png"), animations: "disabled" });
  await page.keyboard.press("Escape");
  await expect(picker).not.toBeVisible();
  await expect(trigger).toBeFocused();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "retro");
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#fff3d9");
  await page.goto("/admin");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "retro");
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#fff3d9");
});

test("an existing listener theme survives Admin navigation, metadata swaps, and refresh", async ({ page }) => {
  test.setTimeout(75_000);
  await page.addInitScript(() => {
    if (!localStorage.getItem("dc-podcast-theme")) localStorage.setItem("dc-podcast-theme", "retro");
  });
  await page.goto("/");
  const html = page.locator("html");
  const themeColor = page.locator('meta[name="theme-color"]');
  await expect(html).toHaveAttribute("data-theme", "retro");
  await expect(themeColor).toHaveAttribute("content", "#fff3d9");

  await page.goto("/admin");
  if (process.env.POD_QA_ADMIN_EMAIL) {
    const prompt = page.getByRole("dialog", { name: "Guess admin email" });
    await prompt.getByLabel("Email address").fill(process.env.POD_QA_ADMIN_EMAIL);
    await prompt.getByRole("button", { name: "Continue", exact: true }).click();
  }
  await expect(page.locator(".admin-login h1")).toHaveText("Pod Admin", { timeout: 30000 });
  await expect(html).toHaveAttribute("data-theme", "retro");
  await expect(themeColor).toHaveAttribute("content", "#fff3d9");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(255, 243, 217)");

  // Handle a late metadata update (or replacement) without losing the active color.
  await page.evaluate(() => {
    const tag = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!;
    const replacement = tag.cloneNode() as HTMLMetaElement;
    replacement.content = "#090c0a";
    tag.replaceWith(replacement);
  });
  await expect(themeColor).toHaveAttribute("content", "#fff3d9");

  await page.getByRole("button", { name: "Choose theme", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "Choose theme", exact: true });
  await expect(picker.getByRole("button", { name: "Retro", exact: true })).toHaveAttribute("aria-pressed", "true");
  await picker.getByRole("button", { name: "Sketch", exact: true }).click();
  await picker.getByRole("button", { name: "Close theme picker", exact: true }).click();
  await expect(themeColor).toHaveAttribute("content", "#f7f7f5");
  const initial = await page.request.get("/admin");
  expect(await initial.text()).toMatch(/<html[^>]*data-theme="sketch"/);
  expect(await initial.text()).toMatch(/<meta name="theme-color" content="#f7f7f5"/);

  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "sketch");
  await expect(themeColor).toHaveAttribute("content", "#f7f7f5");
  await page.getByRole("link", { name: "Back to podcasts", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Playlists", exact: true })).toBeVisible();
  await expect(html).toHaveAttribute("data-theme", "sketch");
  await expect(themeColor).toHaveAttribute("content", "#f7f7f5");
});


test("Direct Admin checks email before Google sign-in without public entry", async ({ page }) => {
  test.setTimeout(75_000);
  test.skip(!process.env.POD_QA_ADMIN_EMAIL, "Requires the dedicated synthetic admin allowlist fixture.");
  await page.setViewportSize({ width: 320, height: 690 });
  await page.goto("/");
  await expect(page.locator('a[href="/admin"]')).toHaveCount(0);
  let sessionRequests = 0;
  page.on("request", req => { if (req.url().endsWith("/api/auth/session")) sessionRequests++; });
  await page.goto("/admin");
  const prompt = page.getByRole("dialog", { name: "Guess admin email" });
  await expect(prompt).toBeVisible();
  expect(await prompt.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  const cancelBox = await prompt.getByRole("button", { name: "Cancel" }).boundingBox();
  const continueBox = await prompt.getByRole("button", { name: "Continue", exact: true }).boundingBox();
  expect(cancelBox?.y).toBe(continueBox?.y);
  expect(cancelBox?.height).toBe(continueBox?.height);
  expect(new URL(page.url()).pathname).toBe("/admin");
  await prompt.getByRole("button", { name: "Cancel" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { name: "Playlists", exact: true })).toBeVisible();
  await expect(prompt).toHaveCount(0);
  await page.goto("/admin");
  await expect(prompt).toBeVisible();
  const email = prompt.getByLabel("Email address");
  await email.fill("not-an-email");
  await prompt.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(prompt).toBeVisible();
  await email.fill("listener@example.test");
  await prompt.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(prompt.getByRole("alert")).toHaveText("Ithu admin oda email illa🤨", { timeout: 25_000 });
  expect(new URL(page.url()).pathname).toBe("/admin");
  await expect(page.getByRole("button", { name: "Continue with Google" })).toHaveCount(0);
  await email.fill(process.env.POD_QA_ADMIN_EMAIL!);
  await prompt.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/, { timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Change email" })).toHaveCount(0);
  expect(sessionRequests).toBe(0);
  await page.context().clearCookies();
  await page.goto("/admin");
  await expect(prompt).toBeVisible({ timeout: 25_000 });
  expect(new URL(page.url()).pathname).toBe("/admin");
});
