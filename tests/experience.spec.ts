import { test, expect } from "@playwright/test";
import { recommend } from "../client/src/recommend";
test("recommendations learn from interest and exclude seen or unavailable items", () => {
  const product = {
    name: "tea",
    brand: "mint",
    tags: "",
    description: "green tea",
    rating: 4,
    category: "food",
    available: 1,
    price: 10,
    productKey: "a",
  };
  const food = { ...product, productKey: "b", brand: "leaf" };
  const other = {
    ...product,
    productKey: "c",
    category: "books",
    name: "math",
    description: "math",
    brand: "school",
  };
  const options = [
    product,
    other,
    food,
    { ...food, productKey: "d", available: 0 },
  ];
  expect(
    recommend(options, [product], [], []).map((p) => p.productKey),
  ).toEqual(["b", "c"]);
});
test("mobile language, theme, typed and voice search", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 810 });
  await page.addInitScript(() => {
    class Speech {
      onresult!: (e: unknown) => void;
      onend!: () => void;
      start() {
        this.onresult({ results: [[{ transcript: "wireless" }]] });
        this.onend();
      }
      abort() {}
    }
    Object.defineProperty(window, "SpeechRecognition", { value: Speech });
  });
  await page.goto("http://localhost:5173");
  await page.getByLabel("Dark mode").click();
  await page.getByLabel("Language").selectOption("te");
  await expect(page.locator("html")).toHaveAttribute("lang", "te");
  await expect(page.locator("#categoryHeading")).toContainText("షాపింగ్");
  await page.waitForLoadState("networkidle");
  await page.screenshot({ path: ".local/te-dark.png" });
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/lkDark/);
  await page.locator(".displayPrefs select").selectOption("hi");
  await expect(page.locator("#categoryHeading")).toContainText("श्रेणी");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await page.locator(".displayPrefs select").selectOption("en");
  await page.getByLabel("Voice search").click();
  await expect(page).toHaveURL(/q=wireless/);
  await expect(page.locator(".tile").first()).toBeVisible();
});
