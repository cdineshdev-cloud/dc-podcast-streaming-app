import { expect, test } from "@playwright/test";

test("System follows OS without replacing the saved preference or explicit palettes", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  const picker = page.getByRole("dialog", { name: "Choose theme", exact: true });
  await page.locator(".topbar-actions").getByRole("button", { name: "Choose theme", exact: true }).click();
  await picker.getByRole("button", { name: "System", exact: true }).click();
  const root = page.locator("html"), meta = page.locator('meta[name="theme-color"]');
  await expect(root).toHaveAttribute("data-theme-preference", "system");
  await expect(root).toHaveAttribute("data-theme", "light");
  await expect(meta).toHaveAttribute("content", "#f4f7f4");
  expect(await page.evaluate(() => localStorage.getItem("dc-podcast-theme"))).toBe("system");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(root).toHaveAttribute("data-theme", "dark");
  await expect(meta).toHaveAttribute("content", "#090c0a");
  await page.reload();
  await expect(root).toHaveAttribute("data-theme-preference", "system");
  await expect(root).toHaveAttribute("data-theme", "dark");
  await page.locator(".topbar-actions").getByRole("button", { name: "Choose theme", exact: true }).click();
  await expect(picker.getByRole("button", { name: "System", exact: true })).toHaveAttribute("aria-pressed", "true");
  await picker.getByRole("button", { name: "Retro", exact: true }).click();
  await page.emulateMedia({ colorScheme: "light" });
  await expect(root).toHaveAttribute("data-theme", "retro");
  await expect(root).toHaveAttribute("data-theme-preference", "retro");
  expect(await page.evaluate(() => localStorage.getItem("dc-podcast-theme"))).toBe("retro");
});

test("Saved System palette resolves before React hydration under normal CSP", async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: "pod-theme", value: "system", url: baseURL! }]);
  await page.emulateMedia({ colorScheme: "light" });
  await page.route("**/_next/static/**", route => route.request().resourceType() === "script" ? route.abort() : route.continue());
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveAttribute("data-theme-preference", "system");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});
