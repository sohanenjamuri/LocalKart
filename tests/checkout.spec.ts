import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
test("checkout failure, payment retry, order history and cancellation", async ({
  page,
}) => {
  test.setTimeout(80000);
  page.setDefaultTimeout(10000);
  const base = "http://localhost:5173";
  await page.goto(base + "/register");
  await page.getByLabel("Full name").fill("Demo buyer");
  await page.getByLabel("Email address").fill(randomUUID() + "@example.test");
  await page.locator("#password").fill(randomUUID());
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/account$/);
  await page.goto(base + "/products?q=wireless");
  await page.locator(".tile").first().getByText("Add to cart").click();
  await expect(page.locator(".basket")).toContainText("1");
  await page.locator(".basket").click();
  await page.getByText("Continue to checkout").click();
  await page.getByText("Add address").click();
  const fields = {
    phone: "9999999999",
    address: "Demo Road, Abids",
    pin: "500001",
    latitude: "17.389",
    longitude: "78.475",
  };
  for (const [key, val] of Object.entries(fields))
    await page.locator('[name="' + key + '"]').fill(val);
  await page.getByText("Save address").click();
  await expect(
    page.getByRole("radio", { name: "Demo buyer · Demo Road, Abids 500001" }),
  ).toBeVisible();
  await page.getByText("Add address").click();
  await page.getByLabel("Label (optional)").fill("Work");
  await page.context().grantPermissions(["geolocation"]);
  await page.context().setGeolocation({ latitude: 17.389, longitude: 78.475 });
  for (const [key, val] of Object.entries({
    ...fields,
    address: "Second Road, Abids",
  }))
    if (!["latitude", "longitude"].includes(key))
      await page.locator('[name="' + key + '"]').fill(val);
  await page.getByText("Use my location").click();
  await expect(page.locator('input[name="latitude"]')).toHaveValue("17.389");
  await page.getByText("Save address").click();
  await expect(page.getByRole("radio", { name: /Work/ })).toBeChecked();
  await expect(page.getByRole("radio")).toHaveCount(2);
  await page.getByRole("radio", { name: /Demo Road/ }).check();
  await page.getByRole("button", { name: "Pickup", exact: true }).click();
  await expect(page.getByText(/Collect at/)).toBeVisible();
  await page.setViewportSize({ width: 375, height: 790 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await page.getByText("Reserve & continue").click();
  await page.getByText("Simulate payment failure").click();
  await expect(page.getByText("Payment · Failed")).toBeVisible();
  await page.getByText("Return to cart").click();
  await page.getByText("Continue to checkout").click();
  await page.getByText("Reserve & continue").click();
  await page.getByText("Simulate successful payment").click();
  await expect(page.getByText("Payment · Paid")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Payment · Paid")).toBeVisible();
  await expect(
    page.locator('.progressSteps [aria-current="step"]'),
  ).toContainText("Confirmed");
  await expect(page.locator(".progressSteps")).toContainText(
    "Ready for pickup",
  );
  page.once("dialog", (d) => d.accept());
  await page.getByText("Cancel store order").click();
  await expect(page.getByText("Payment · Refunded")).toBeVisible();
  await expect(
    page.locator('.progressSteps [aria-current="step"]'),
  ).toContainText("Cancelled");
  await page.getByText("My orders").click();
  await expect(page.getByText("View details")).toHaveCount(2);
});
