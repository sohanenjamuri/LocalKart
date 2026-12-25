import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
const base = "http://localhost:5173";
test("automatic position, gallery zoom and recent history", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 17.389, longitude: 78.475 });
  await page.goto(base + "/products?q=wireless");
  await expect(page.locator(".where")).toContainText("Current location");
  await page.locator(".tile .title").first().click();
  await page.getByLabel("Zoom product image").click();
  const gallery = page.getByRole("dialog");
  await expect(gallery).toBeVisible();
  await gallery.getByRole("button", { name: "Zoom in" }).click();
  await expect(gallery.getByText("200%")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.goto(base);
  const shelf = page.locator(".shelf").filter({ hasText: "Recently viewed" });
  await expect(shelf.locator(".tile")).toHaveCount(1);
  await shelf.getByText("Clear history").click();
  await expect(shelf).toHaveCount(0);
});
test("discovery, comparisons, saved items and multi-store estimates", async ({
  page,
}) => {
  test.setTimeout(75000);
  page.setDefaultTimeout(8500);
  await page.goto(base + "/register");
  await page.getByLabel("Full name").fill("Local Shopper");
  await page.getByLabel("Email address").fill(randomUUID() + "@example.test");
  await page.locator("#password").fill(randomUUID());
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/account$/);
  await page.getByText("Shop LocalKart").click();
  await expect(page.locator(".tile").first()).toBeVisible();
  await page.screenshot({ path: ".local/home.png" });
  await page.getByText("Set location", { exact: true }).click();
  await page.getByLabel("Address or PIN").fill("500001");
  await page
    .getByRole("button", { name: "Abids, Hyderabad 500001", exact: true })
    .click();
  await page.getByLabel("Search products").fill("headphones");
  await page.getByLabel("Search products").press("Enter");
  await expect(page.locator(".tile")).toHaveCount(2);
  await expect(page.getByAltText("Auralis Wireless headphones")).toHaveCount(1);
  await page
    .locator("select")
    .filter({ has: page.locator('option[value="Wavecraft"]') })
    .selectOption("Wavecraft");
  await expect(page.locator(".tile")).toHaveCount(1);
  const { items } = await (
    await page.request.get(base + "/api/v1/products")
  ).json();
  type Offer = {
    name: string;
    brand: string;
    price: number;
    store: { name: string };
  };
  const offers = items
    .filter(
      (i: Offer) => i.name === "Wireless headphones" && i.brand === "Wavecraft",
    )
    .sort((a: Offer, b: Offer) => a.price - b.price);
  const price = (i: Offer) =>
    i.price.toLocaleString("en-IN", {
      style: "currency",
      currency: "INR",
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    });
  await expect(page.locator(".tile .price b")).toHaveText(price(offers[0]));
  await page.getByRole("link", { name: "Compare stores (4)" }).click();
  await expect(page.locator(".line > a")).toHaveText(
    offers.map((i: Offer) => i.store.name),
  );
  await expect(page.locator(".line > b")).toHaveText(offers.map(price));
  await expect(page.locator(".line").first()).toContainText("Lowest price");
  await page.goBack();
  for (const photo of await page.locator(".tile .pic img").all()) {
    await expect(photo).toHaveAttribute("alt", "Wavecraft Wireless headphones");
    await expect
      .poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
  }
  await page.getByLabel("Distance").selectOption("1");
  await expect(page.locator(".tile").first()).toBeVisible();
  await page.locator(".tile .title").first().click();
  await expect(page.locator(".details h1")).toHaveText("Wireless headphones");
  await expect(page.locator('.line > a[href^="/products/"]')).toHaveCount(4);
  await page.locator(".details .heart").click();
  await expect(page.locator(".liked")).toBeVisible();
  await page.locator(".details").getByText("Add to cart").click();
  await expect(page.locator(".basket")).toContainText("1");
  const firstStore = await page
    .locator('.details a[href^="/store/"]')
    .innerText();
  await page
    .locator(".line")
    .filter({ hasNotText: firstStore })
    .first()
    .getByText("Add to cart")
    .click();
  await expect(page.locator(".basket")).toContainText("2");
  await page.locator(".basket").click();
  await expect(page.locator(".cartbody>div:first-child .box")).toHaveCount(2);
  await page.getByLabel("Coupon code").fill("LOCAL10");
  await page.getByText("Apply", { exact: true }).click();
  await expect(page.getByText("Coupon LOCAL10")).toBeVisible();
  await page.reload();
  await expect(page.locator(".cartbody .line")).toHaveCount(2);
  await page.getByLabel("Increase quantity").first().click();
  await expect(page.getByText("Coupon LOCAL10")).toHaveCount(0);
  await page.getByLabel("Remove item").first().click();
  await expect(page.locator(".cartbody .line")).toHaveCount(1);
  await page.getByLabel("Wishlist").click();
  await expect(page.locator(".tile")).toHaveCount(1);
  await page.setViewportSize({ width: 375, height: 780 });
  for (const path of ["/", "/products", "/cart"]) {
    await page.goto(base + path);
    await expect(
      page.locator(path === "/cart" ? ".cartbody" : ".tile").first(),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(375);
    if (path === "/") await page.screenshot({ path: ".local/mobile.png" });
  }
});
