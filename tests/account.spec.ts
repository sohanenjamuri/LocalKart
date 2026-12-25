import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
test("customer can edit their profile and sign back in", async ({ page }) => {
  const email = randomUUID() + "@example.test",
    password = randomUUID();
  const health = await page.request.get("http://localhost:5173/api/v1/health");
  expect(health.ok()).toBeTruthy();
  expect((await health.json()).mongo).toBe(true);
  await page.goto("http://localhost:5173/login");
  await page.getByText("Create an account").click();
  await page.getByLabel("Full name").fill("Local Customer");
  await page.getByLabel("Email address").fill(email);
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/account$/);
  const footer = page.getByRole("contentinfo");
  await expect(footer.getByText("Customer help")).toHaveAttribute(
    "href",
    "/account/support",
  );
  await expect(footer.getByText("Vendor help")).toHaveCount(0);
  await page.getByLabel("Full name").fill("Updated Name");
  await page.getByText("Save changes").click();
  await expect(page.getByText("Profile saved.")).toBeVisible();
  await page.getByText("Sign out").click();
  await page.getByLabel("Email address").fill(email);
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("http://localhost:5173/");
  await expect(
    page.getByRole("link", { name: "Explore products" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Account", exact: true }).click();
  await expect(page.getByLabel("Full name")).toHaveValue("Updated Name");
  await page.getByText("Sign out").click();
});
test("vendor registration, reload, route guard and sign out", async ({
  page,
}) => {
  await page.goto("http://localhost:5173/register");
  await page.getByText("vendor", { exact: true }).click();
  await page.getByLabel("Full name").fill("Example Vendor");
  await page.getByLabel("Email address").fill(randomUUID() + "@example.test");
  await page.locator("#password").fill(randomUUID());
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/vendor\/dashboard/);
  await page.reload();
  await expect(page.getByText("vendor workspace")).toBeVisible();
  const footer = page.getByRole("contentinfo");
  await expect(footer.getByText("Vendor help")).toHaveAttribute(
    "href",
    "/vendor/support",
  );
  await expect(footer.getByText("Customer help")).toHaveCount(0);
  await footer.getByText("Manage orders").click();
  await expect(page.getByRole("alert")).toContainText("no store application");
  await expect(page.getByLabel("Filter by status")).toHaveCount(0);
  await page.getByRole("link", { name: "Apply to sell" }).click();
  await expect(page).toHaveURL(/vendor\/apply$/);
  await page.goto("http://localhost:5173/admin/dashboard");
  await expect(page).toHaveURL(/vendor\/dashboard/);
  await page.getByText("Sign out").click();
  await expect(page).toHaveURL(/login/);
  await page.setViewportSize({ width: 375, height: 740 });
  await footer.getByText("Vendor login").click();
  await expect(
    page.getByRole("heading", { name: "Vendor sign in" }),
  ).toBeVisible();
  await page.getByText("Create an account").click();
  await expect(page.getByRole("radio", { name: "vendor" })).toBeChecked();
  await footer.getByText("Customer login").click();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
});
