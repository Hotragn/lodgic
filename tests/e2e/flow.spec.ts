import { expect, test } from "@playwright/test";

test("sample listing to record, a generated follow-up, and back to the board", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Know a New York building before you sign the lease." })).toBeVisible();

  await page.getByRole("button", { name: "1BR in Astoria (a quiet one)" }).click();
  await expect(page.getByText("Is this the building?")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Sample listing, written by us for a real building")).toBeVisible();
  await page.getByRole("button", { name: "Yes, this building" }).click();

  await page.waitForURL(/\/b\/[a-z0-9]+$/);
  await expect(page.getByText("Built from the city's records. No AI needed for this screen.")).toBeVisible();
  await expect(page.locator(".verdict")).toBeVisible({ timeout: 60_000 });
  await expect(page.locator(".heat-card")).toBeVisible({ timeout: 60_000 });

  // Filters change the screen without a model call.
  const skip = page.getByRole("button", { name: "Skip" });
  if (await skip.isVisible().catch(() => false)) await skip.click();
  await page.getByRole("button", { name: "Pests" }).first().click();
  await expect(page.getByRole("heading", { name: /Problems the city has on file: pests/ })).toBeVisible();

  // A follow-up is written by the model and edits the screen in place.
  await page.locator("#ask").fill("What should I ask the landlord?");
  await page.locator("#ask").press("Enter");
  await expect(page.getByText("Questions to ask before you sign")).toBeVisible({ timeout: 60_000 });
  await expect(page.locator(".asked .caption")).toContainText(/Screen (edited|written) by|reused/, { timeout: 60_000 });

  // Save and see it on the shared board.
  await page.getByRole("button", { name: "Save" }).first().click();
  await page.getByRole("button", { name: /Board · 1/ }).click();
  await expect(page.locator(".board-card")).toHaveCount(1);

  expect(errors).toEqual([]);
});
