import { expect, test } from "@playwright/test";

test("home shows the playlist grid without demo content or a listener login", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Playlists", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ideas that stay with you." })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /sign in/i })).toHaveCount(0);
});

test("a listener can search published titles and recover from an empty result", async ({ page }) => {
  await page.goto("/");
  const search = page.getByRole("button", { name: "Search", exact: true }).filter({ visible: true });
  await search.click();
  const input = page.getByRole("textbox", { name: "Search podcasts and episodes" });
  await expect(input).toBeFocused();
  await input.fill("pod-qa-no-such-title-2026");
  await expect(page.getByRole("heading", { name: "No matching episodes" })).toBeVisible();
  await input.clear();
  await expect(page.getByRole("heading", { name: "Search everything" })).toBeVisible();
});
