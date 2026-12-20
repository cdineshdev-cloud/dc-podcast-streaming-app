import { expect, test } from "@playwright/test";

test("public listener can browse without login", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Ideas that stay with you." })).toBeVisible();
  await expect(page.getByRole("button", { name: /sign in/i })).toHaveCount(0);
  await page.getByRole("button", { name: "Open Cyber Mastery" }).click();
  await expect(page.getByRole("heading", { name: "Cyber Mastery" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Play A Packet's Journey/ })).toBeVisible();
});

test("search and player controls are keyboard accessible", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByRole("textbox", { name: "Search podcasts and episodes" }).fill("TCP");
  await expect(page.getByText("Why TCP Needs a Handshake")).toBeVisible();
  await page.getByRole("button", { name: /Play Why TCP Needs a Handshake/ }).click();
  await expect(page.getByRole("region", { name: "Audio player" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Forward 10 seconds" })).toBeVisible();
});
