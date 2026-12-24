import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
const base = "http://localhost:5173";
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
  await expect(page.locator(".tile")).toHaveCount(4);
  await page.getByLabel("Distance").selectOption("1");
  await expect(page.locator(".tile").first()).toBeVisible();
  await page.locator(".tile .title").first().click();
  await expect(page.locator(".details h1")).toHaveText("Wireless headphones");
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
