import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
test("vendor applies, admin approves, vendor publishes and updates inventory", async ({
  page,
  browser,
}) => {
  test.setTimeout(80000);
  const admin = JSON.parse(readFileSync(".local/demo-admin.json", "utf8"));
  const base = "http://localhost:5173";
  const shop = "Demo Market " + randomUUID().slice(0, 6);
  await page.goto(base + "/register");
  await page.getByText("vendor", { exact: true }).click();
  await page.getByLabel("Full name").fill("Demo Owner");
  await page.getByLabel("Email address").fill(randomUUID() + "@example.test");
  await page.locator("#password").fill(randomUUID());
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByText("Apply to sell").click();
  const fill = async (data: Record<string, string>) => {
    for (const [k, v] of Object.entries(data))
      await page.locator('[name="' + k + '"]').fill(v);
  };
  await fill({
    name: shop,
    phone: "9999999999",
    hours: "9am – 6pm",
    description: "Demo neighbourhood market",
    address: "Demo Street",
    latitude: "17.39",
    longitude: "78.48",
    radius: "5",
  });
  await page
    .locator("select[name=category]")
    .selectOption({ label: "Groceries" });
  await page.getByText("Submit for review").click();
  await expect(page.getByText("pending", { exact: true })).toBeVisible();
  const reviewer = await browser.newPage();
  await reviewer.goto(base + "/login");
  await reviewer.getByLabel("Email address").fill(admin.email);
  await reviewer.locator("#password").fill(admin.password);
  await reviewer.getByRole("button", { name: "Sign in" }).click();
  const card = reviewer.locator(".panel").filter({ hasText: shop });
  await card.getByText("Approve", { exact: true }).click();
  await expect(card.getByText("approved", { exact: true })).toBeVisible();
  await page.goto(base + "/vendor/dashboard");
  await page.getByText("Add product").click();
  await fill({
    name: "Demo mangoes",
    sku: "MANGO",
    description: "Fresh fruit",
    original: "180",
    price: "145",
    stock: "10",
  });
  await page
    .locator("select[name=category]")
    .selectOption({ label: "Groceries" });
  await page.locator("select[name=status]").selectOption("published");
  const buffer = await sharp({
    create: { width: 100, height: 100, channels: 3, background: "orange" },
  })
    .png()
    .toBuffer();
  await page
    .locator("input[type=file]")
    .setInputFiles({ name: "sample.png", mimeType: "image/png", buffer });
  await expect(page.getByText("Remove", { exact: true })).toBeVisible();
  await page.getByText("Save listing").click();
  await expect(page.getByText("Demo mangoes")).toBeVisible();
  await page.getByText("inventory", { exact: true }).click();
  await fill({ delta: "-6", reason: "Damaged" });
  await page.getByText("Adjust stock").click();
  await expect(page.getByText("Low stock · 4")).toBeVisible();
  await page.getByText("View store").click();
  await expect(page.getByText("4 available")).toBeVisible();
  await page.setViewportSize({ width: 375, height: 780 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await page.goto(base + "/vendor/products");
  await page.getByText("Edit listing").click();
  await page.getByText("Remove", { exact: true }).click();
  await fill({ price: "135" });
  await page.getByText("Save listing").click();
  await expect(page.getByText("₹135.00")).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByText("Archive", { exact: true }).click();
  await expect(page.getByText("archived", { exact: true })).toBeVisible();
  await page.getByText("View store").click();
  await expect(page.getByText("No listings yet.")).toBeVisible();
  await reviewer.reload();
  reviewer.once("dialog", (dialog) => dialog.accept("Automated demo finished"));
  await card.getByText("Suspend", { exact: true }).click();
  await expect(card.getByText("suspended", { exact: true })).toBeVisible();
  await reviewer.close();
  await page.reload();
  await expect(page.getByRole("alert")).toBeVisible();
});
