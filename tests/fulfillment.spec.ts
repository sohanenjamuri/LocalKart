import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { randomUUID, createHash } from "node:crypto";
test("live pickup between customer and vendor, verified review and sales dashboard", async ({
  page,
  browser,
}) => {
  test.setTimeout(75000);
  page.setDefaultTimeout(12000);
  const base = "http://localhost:5173";
  const accounts = JSON.parse(
    readFileSync(".local/demo-shoppers.json", "utf8"),
  );
  const email = randomUUID() + "@example.test";
  await page.goto(base + "/register");
  await page.getByLabel("Full name").fill("Pickup Shopper");
  await page.getByLabel("Email address").fill(email);
  await page.locator("#password").fill(randomUUID());
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/account$/);
  const link = readFileSync(
    ".local/mail/" +
      createHash("sha256").update(email).digest("hex") +
      "-verify.txt",
    "utf8",
  );
  await page.goto(link);
  await page.getByRole("button", { name: "Verify email" }).click();
  await expect(page).toHaveURL(/account$/);
  const products = (
    await (await page.request.get(base + "/api/v1/products")).json()
  ).items as { store: { slug: string }; available: number; id: string }[];
  const item = products
    .filter((i) => i.store.slug === "demo-shop-0")
    .sort((a, b) => b.available - a.available)[0];
  await page.goto(base + "/products/" + item.id);
  await page.getByText("Buy now", { exact: true }).click();
  await page.getByText("Reserve & continue").click();
  await expect(page.getByText("Simulate successful payment")).toBeVisible();
  const id = page.url().split("/").pop()!;
  const vendor = await browser.newPage();
  vendor.setDefaultTimeout(10000);
  await vendor.goto(base + "/login");
  await vendor.getByLabel("Email address").fill("vendor1@demo.localkart.test");
  await vendor
    .locator("#password")
    .fill(accounts["vendor1@demo.localkart.test"]);
  await vendor.getByRole("button", { name: "Sign in" }).click();
  await expect(vendor.getByText("Sales overview")).toBeVisible();
  await vendor.getByRole("link", { name: "orders", exact: true }).click();
  await expect(vendor.getByText("Filter by status")).toBeVisible();
  await page.getByText("Simulate successful payment").click();
  const card = vendor.locator(".record").filter({ hasText: id });
  await expect(card).toBeVisible({ timeout: 9000 });
  await card.getByText("Mark Preparing").click();
  await card.getByText("Mark Ready for pickup").click();
  const code = page.getByText(/Pickup code ·/);
  await expect(code).toBeVisible({ timeout: 9000 });
  const digits = (await code.innerText()).match(/\d{6}/)![0];
  vendor.once("dialog", (d) => d.accept(digits));
  await card.getByText("Mark Completed").click();
  await page.getByText("Review this purchase").click();
  await page
    .getByLabel("Review text")
    .fill("Quick pickup at the local demo store.");
  await page.getByText("Publish review").click();
  await expect(page.getByText("Update review")).toBeVisible();
  await page.getByRole("button", { name: /Notifications,/ }).click();
  await page.getByText("Mark all as read").click();
  await expect(
    page.getByRole("dialog").getByText("Mark all as read"),
  ).toHaveCount(0);
  await vendor.goto(base + "/vendor/dashboard");
  await expect(vendor.getByText("Sales overview")).toBeVisible();
  await vendor.screenshot({ path: ".local/sales.png" });
  await page.goto(base + "/account/orders/" + id);
  const downloading = page.waitForEvent("download");
  await page.getByText("Download invoice").click();
  expect((await downloading).suggestedFilename()).toContain(id);
  await page.goto(base + "/account/returns?order=" + id);
  await page.getByLabel("Reason for return").fill("Wrong size");
  await page.getByText("Submit return").click();
  await expect(page.locator("article strong")).toHaveText("Requested");
  await vendor.goto(base + "/vendor/returns");
  const row = vendor.locator("article").filter({ hasText: id });
  await row.getByLabel("Decision notes").fill("Return accepted");
  await row.getByRole("button", { name: "Approve" }).click();
  await row.getByLabel("Decision notes").fill("Item received");
  await row.getByLabel("Add saleable").check();
  await row.getByText("Confirm receipt & refund").click();
  await expect(page.locator("article strong")).toHaveText("Refunded", {
    timeout: 20000,
  });
  await page.goto(base + "/account/support");
  await page.getByLabel("Subject").fill("Invoice question");
  await page.getByLabel("How can we help").fill("Where is my receipt?");
  await page.getByText("Send ticket").click();
  await expect(page.locator("article")).toContainText("Where is my receipt?");
  await page.getByText("Close ticket").click();
  await expect(page.locator("article strong")).toHaveText("Closed");
  await vendor.close();
});
