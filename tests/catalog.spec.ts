import { test, expect } from "@playwright/test";
test("homepage categories open every matching listing", async ({ page }) => {
  test.setTimeout(90000);
  const base = "http://localhost:5173";
  const { categories, items } = await (
    await page.request.get(base + "/api/v1/products")
  ).json();
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(base);
  const gallery = page.getByRole("region", { name: "Shop by category" });
  await expect(gallery.getByRole("link")).toHaveCount(categories.length);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  for (const c of categories) {
    const link = gallery.getByRole("link", { name: c.name, exact: true });
    const cheapest = new Map<
      string,
      { id: string; price: number; available: number }
    >();
    for (const i of items) {
      if (i.category !== c._id) continue;
      const key = JSON.stringify([i.name, i.brand, i.variant]);
      const prev = cheapest.get(key);
      if (
        !prev ||
        Number(i.available > 0) > Number(prev.available > 0) ||
        (i.available > 0 === prev.available > 0 && i.price < prev.price)
      )
        cheapest.set(key, i);
    }
    const expected = Array.from(
      cheapest.values(),
      (i) => "/products/" + i.id,
    ).sort();
    if (expected.length)
      await expect
        .poll(() =>
          link
            .locator("img")
            .evaluate((img: HTMLImageElement) => img.naturalWidth),
        )
        .toBeGreaterThan(0);
    await link.click();
    await expect(page).toHaveURL(base + "/products?category=" + c._id);
    await expect(page.locator(".top h2")).toContainText(c.name);
    const cards = page.locator(".tile .pic");
    await expect(cards).toHaveCount(expected.length);
    const titles = await page.locator(".tile .title").allTextContents();
    const counts = titles.map(
      (title) => titles.filter((other) => other === title).length,
    );
    if (Math.max(...counts) <= Math.ceil(titles.length / 2)) {
      expect(titles.filter((title, i) => title === titles[i - 1])).toEqual([]);
    }
    expect(
      await cards.evaluateAll((els) =>
        els.map((e) => e.getAttribute("href")).sort(),
      ),
    ).toEqual(expected);
    await page.goBack();
  }
});
test("mixed catalog is stable across pages and respects price sorting", async ({
  page,
}) => {
  const base = "http://localhost:5173";
  await page.goto(base + "/products");
  const titles = page.locator(".tile .title");
  await expect(titles).toHaveCount(12);
  const first = await titles.allTextContents();
  expect(new Set(first).size).toBe(12);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page).toHaveURL(/page=2/);
  expect(await titles.first().textContent()).not.toBe(first.at(-1));
  await page.goBack();
  await expect(titles).toHaveText(first);
  await page.getByLabel("Sort products").selectOption("low");
  const { items } = await (
    await page.request.get(base + "/api/v1/products")
  ).json();
  const prices = new Map<string, number>(
    items.map((i: { id: string; price: number }) => [
      "/products/" + i.id,
      i.price,
    ]),
  );
  const displayed = (
    await titles.evaluateAll((nodes) =>
      nodes.map((n) => n.getAttribute("href")!),
    )
  ).map((url) => prices.get(url)!);
  expect(displayed).toEqual([...displayed].sort((a, b) => a - b));
});
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";

test("each branded demo product has unique artwork shared by its sellers", async ({
  request,
}) => {
  test.setTimeout(90000);
  const api = "http://localhost:5173/api/v1";
  const response = await request.get(api + "/products");
  expect(response.ok()).toBeTruthy();
  const { items } = await response.json();
  const files = new Set(
    readdirSync("server/demo-images").filter((f) => f.endsWith(".webp")),
  );
  const photos = new Set<string>();
  const categories = new Map<string, Map<string, Set<string>>>();
  const sellers = new Map<string, Set<string>>();
  for (const item of items) {
    if (!item.store.slug.startsWith("demo-shop-")) continue;
    const filename =
      (item.name + "-" + item.brand).toLowerCase().replaceAll(" ", "-") +
      ".webp";
    const expected = readFileSync("server/demo-images/" + filename);
    const res = await request.get(api + "/photos/" + item.images[0]);
    expect(res.ok(), filename).toBeTruthy();
    expect((await res.body()).equals(expected), filename).toBe(true);
    await res.dispose();
    photos.add(createHash("sha256").update(expected).digest("hex"));
    files.delete(filename);
    const names =
      categories.get(item.category) ?? new Map<string, Set<string>>();
    const brands = names.get(item.name) ?? new Set<string>();
    names.set(item.name, brands.add(item.brand));
    categories.set(item.category, names);
    sellers.set(
      filename,
      (sellers.get(filename) ?? new Set<string>()).add(item.store.slug),
    );
  }
  expect([...files]).toEqual([]);
  expect(photos.size).toEqual(sellers.size);
  expect(photos.size).toBeGreaterThanOrEqual(62);
  expect(categories.size).toBeGreaterThanOrEqual(8);
  for (const names of categories.values()) {
    expect(names.size).toBeGreaterThanOrEqual(3);
    for (const brands of names.values())
      expect(brands.size).toBeGreaterThanOrEqual(2);
  }
  for (const stores of sellers.values())
    expect(stores.size).toBeGreaterThanOrEqual(2);
});
