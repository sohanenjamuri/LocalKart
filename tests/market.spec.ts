import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
test("admin searches and manages a customer on mobile", async ({
  page,
  browser,
}) => {
  const base = "http://localhost:5173";
  const email = randomUUID() + "@example.test";
  await page.goto(base + "/register");
  await page.getByLabel("Full name").fill("Directory Test");
  await page.getByLabel("Email address").fill(email);
  await page.locator("#password").fill(randomUUID());
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByLabel("Phone number")).toBeVisible();
  const admin = JSON.parse(readFileSync(".local/demo-admin.json", "utf8"));
  const reviewer = await browser.newPage({
    viewport: { width: 375, height: 812 },
  });
  await reviewer.goto(base + "/login");
  await reviewer.getByLabel("Email address").fill(admin.email);
  await reviewer.locator("#password").fill(admin.password);
  await reviewer.getByRole("button", { name: "Sign in" }).click();
  await reviewer.locator('a[href="/admin/users"]').first().click();
  const search = reviewer.getByLabel("Search accounts");
  await search.fill(email);
  const card = reviewer.locator(".directory .panel").filter({ hasText: email });
  await card.getByText("Manage account").click();
  await card.getByLabel("Phone", { exact: true }).fill("9123456789");
  await card.getByText("Save profile").click();
  await expect(card.getByText(/9123456789/)).toBeVisible();
  await reviewer.locator('a[href="/admin/customers"]').first().click();
  await search.fill("91234 56789");
  await card.getByText("Order history (0)").click();
  await expect(card.getByText("No orders yet.")).toBeVisible();
  for (const action of ["Suspend account", "Reactivate account"]) {
    await card.getByText("Manage account").click();
    reviewer.once("dialog", (dialog) => dialog.accept());
    await card.getByText(action, { exact: true }).click();
    await expect(
      card.getByText(
        action.startsWith("Suspend") ? /Suspended account/ : /Active account/,
      ),
    ).toBeVisible();
  }
  await reviewer.close();
});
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
    tagline: "Local fruit every day",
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
  await reviewer.getByLabel("Search accounts").fill("99999 99999");
  await expect(card).toBeVisible();
  await reviewer.getByLabel("Search accounts").fill(shop);
  const downloading = reviewer.waitForEvent("download", { timeout: 12000 });
  await reviewer.getByText("Export vendors to Excel").click();
  const file = await downloading;
  expect(file.suggestedFilename()).toMatch(/\.xlsx$/);
  expect(
    readFileSync(await file.path())
      .subarray(0, 2)
      .toString(),
  ).toBe("PK");
  await expect(card.getByText("Reject", { exact: true })).toBeDisabled();
  await card.getByLabel("Decision reason").fill("Application checked");
  await card.getByText("Approve", { exact: true }).click();
  await expect(card.getByText("approved", { exact: true })).toBeVisible();
  await page.goto(base + "/vendor/dashboard");
  await page.getByLabel("Sales period").selectOption("7");
  await expect(page.getByLabel("Sales period")).toHaveValue("7");
  await page.goto(base + "/vendor/reviews");
  await expect(page.getByText("No customer reviews yet.")).toBeVisible();
  await page.goto(base + "/vendor/settlements");
  await expect(page.getByLabel("Settlement status")).toBeVisible();
  await page.goto(base + "/vendor/orders");
  await expect(page.getByLabel("Search orders")).toBeVisible();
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
  await page.getByLabel("Stock level").selectOption("restock");
  await page.getByLabel("Find products").fill("MANGO");
  const xlsx = page.waitForEvent("download");
  await page.getByText("Export inventory to Excel").click();
  expect((await xlsx).suggestedFilename()).toMatch(/inventory.*\.xlsx$/);
  await page.getByText("View store").click();
  await expect(page.getByText("Local fruit every day")).toBeVisible();
  await expect(page.getByText("4 available")).toBeVisible();
  await page.setViewportSize({ width: 375, height: 780 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  const shopper = await browser.newPage();
  await shopper.goto(base + "/register");
  await shopper.getByLabel("Full name").fill("Mango Buyer");
  await shopper
    .getByLabel("Email address")
    .fill(randomUUID() + "@example.test");
  await shopper.locator("#password").fill(randomUUID());
  await shopper.getByRole("button", { name: "Create account" }).click();
  await expect(shopper).toHaveURL(/account$/);
  await shopper.goto(page.url());
  await shopper.getByText("View product").click();
  await shopper.locator(".details .heart").click();
  await expect(shopper.locator(".details .liked")).toBeVisible();
  await shopper.getByText("Chat with store").click();
  await shopper.getByLabel("Message", { exact: true }).fill("Are these ripe?");
  await shopper.getByLabel("Send", { exact: true }).click();
  await expect(shopper.getByRole("log")).toContainText("Are these ripe?");
  await page.goto(base + "/messages");
  await page.locator(".threads a").first().click();
  await page.getByLabel("Message", { exact: true }).fill("Ready today");
  await page.getByLabel("Send", { exact: true }).click();
  await expect(shopper.getByRole("log")).toContainText("Ready today", {
    timeout: 12000,
  });
  await shopper.goto(base + "/");
  await expect(shopper.getByText("Recommended for you")).toBeVisible();
  await page.goto(base + "/vendor/products");
  await page.getByText("Edit listing").click();
  await page.getByText("Remove", { exact: true }).click();
  await fill({ price: "135" });
  await page.getByText("Save listing").click();
  await expect(page.getByText("₹135.00")).toBeVisible();
  await shopper.getByLabel(/Notifications,/).click();
  await expect(
    shopper.getByRole("dialog").getByText(/Price drop.*145.*135/),
  ).toBeVisible();
  await shopper.close();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByText("Archive", { exact: true }).click();
  await expect(page.getByText("archived", { exact: true })).toBeVisible();
  await page.getByText("View store").click();
  await expect(page.getByText("No listings yet.")).toBeVisible();
  await reviewer.reload();
  await card.getByLabel("Decision reason").fill("Automated demo finished");
  await card.getByText("Suspend", { exact: true }).click();
  await expect(card.getByText("suspended", { exact: true })).toBeVisible();
  await reviewer.getByText("Change password", { exact: true }).click();
  await expect(
    reviewer.getByText("Current password", { exact: true }),
  ).toBeVisible();
  await reviewer.close();
  await page.reload();
  await expect(page.getByRole("alert")).toBeVisible();
});
