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
