import { expect, test, type Page } from "@playwright/test";

// The ask box sits in normal flow under the scrolling record, so the record never slides behind it.
// This test uses no model calls: the first record screen is built from city data.

async function openRecord(page: Page) {
  await page.addInitScript(() => {
    try {
      localStorage.setItem("lodgic.onboarded", "1");
    } catch {
      /* storage unavailable */
    }
  });
  await page.goto("/");
  await page.getByRole("button", { name: "2BR in Crown Heights" }).click();
  await page.getByRole("button", { name: "Yes, this building" }).click({ timeout: 30_000 });
  await page.waitForURL(/\/b\/[a-z0-9]+$/);
  await expect(page.locator(".heat-card")).toBeVisible({ timeout: 60_000 });
  await expect(page.locator(".askbox")).toBeVisible();
}

/** Elements of the record that are painted inside the ask box's rectangle, if any. */
async function contentUnderAskBox(page: Page) {
  return page.evaluate(() => {
    const box = document.querySelector<HTMLElement>(".askbox")!;
    const r = box.getBoundingClientRect();
    const hits: string[] = [];
    for (let x = r.left + 6; x < r.right - 6; x += 24) {
      for (let y = r.top + 4; y < r.bottom - 4; y += 12) {
        const el = document.elementFromPoint(x, y);
        // The OpenUI dev tools button exists only on the dev server, never in a production build.
        if (el && el.closest("[data-openui-devtools-root], [data-openui-devtools-auto-mount]")) continue;
        if (el && !box.contains(el)) hits.push(el.tagName.toLowerCase() + "." + String((el as HTMLElement).className).slice(0, 40));
      }
    }
    const scroller = document.querySelector<HTMLElement>(".workspace-scroll")!;
    const s = scroller.getBoundingClientRect();
    return {
      hits: [...new Set(hits)],
      scrollerBottom: s.bottom,
      boxTop: r.top,
      position: getComputedStyle(box).position,
      pageScroll: document.documentElement.scrollHeight - window.innerHeight,
    };
  });
}

test("the ask box never covers the record while scrolling", async ({ page }) => {
  await openRecord(page);
  const scroller = page.locator(".workspace-scroll");
  const range = await scroller.evaluate((el) => el.scrollHeight - el.clientHeight);
  expect(range).toBeGreaterThan(200);

  for (const fraction of [0, 0.25, 0.5, 0.75, 1]) {
    await scroller.evaluate((el, f) => {
      el.scrollTop = (el.scrollHeight - el.clientHeight) * f;
    }, fraction);
    await page.waitForTimeout(150);
    const result = await contentUnderAskBox(page);
    expect(result.position, "ask box position at " + fraction).not.toBe("fixed");
    expect(result.scrollerBottom, "record area ends above the ask box at " + fraction).toBeLessThanOrEqual(result.boxTop + 0.5);
    expect(result.pageScroll, "the page itself does not scroll behind the box").toBeLessThanOrEqual(1);
    expect(result.hits, "content painted under the ask box at " + fraction).toEqual([]);
  }
});
