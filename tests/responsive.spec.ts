import { test, expect } from "@playwright/test";
for (const width of [360, 768, 1440]) {
  test("no horizontal overflow at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    for (const route of ["", "login", "register", "stores"]) {
      await page.goto("http://localhost:5173/" + route);
      await expect(page.locator("body")).toContainText(/LocalKart|stores/i);
      await page.evaluate(() => document.fonts.ready);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      );
      expect(overflow, route + " at " + width).toBeLessThanOrEqual(1);
    }
  });
}
