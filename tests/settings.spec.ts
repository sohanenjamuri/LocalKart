import { test, expect } from "@playwright/test";
import { randomUUID, createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import sharp from "sharp";
test("account settings persist and sessions can be revoked", async ({
  page,
  browser,
}) => {
  test.setTimeout(85000);
  page.setDefaultTimeout(7000);
  const base = "http://localhost:5173",
    email = randomUUID() + "@example.test",
    password = randomUUID();
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(base + "/register");
  const label = (s: string) => page.getByLabel(s, { exact: true });
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await label("Full name").fill("Profile Test");
  await label("Email address").fill(email);
  await page.locator("#password").fill(password);
  await click("Create account");
  await label("Phone number").fill("9999999999");
  await page.locator("select[name=gender]").selectOption("Female");
  await click("Save changes");
  await expect(page.getByText("Profile saved.")).toBeVisible();
  await page.locator("input[type=file]").setInputFiles({
    name: "profile.png",
    mimeType: "image/png",
    buffer: await sharp({
      create: { width: 40, height: 40, channels: 3, background: "green" },
    })
      .png()
      .toBuffer(),
  });
  await expect(page.getByAltText("Profile")).toBeVisible();
  await page.reload();
  await expect(label("Phone number")).toHaveValue("9999999999");
  await expect(page.getByAltText("Profile")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await click("Addresses");
  for (const [k, v] of Object.entries({
    Recipient: "Shopper",
    Phone: "9999999999",
    "Street address": "Market lane",
    "PIN code": "500001",
    Latitude: "17",
    Longitude: "78",
  }))
    await label(k).fill(v);
  await click("Save address");
  await click("Edit");
  await label("Street address").fill("Second lane");
  await click("Save address");
  await expect(page.getByText(/Second lane/)).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await click("Delete");
  await expect(page.getByText(/Second lane/)).toHaveCount(0);
  await click("Preferences");
  await label("Dark mode").check();
  await label("Email notifications").uncheck();
  await page.locator("select[name=language]").selectOption("hi");
  await click("Save changes");
  await expect(page.locator("html")).toHaveClass(/lkDark/);
  await page.reload();
  await click("पसंद");
  await expect(label("ईमेल सूचनाएँ")).not.toBeChecked();
  await page.locator("select[name=language]").selectOption("en");
  await click("बदलाव सहेजें");
  const other = await browser.newContext();
  const result = await other.request.post(base + "/api/v1/auth/login", {
    data: { email, password },
  });
  const bearer = (await result.json()).accessToken;
  expect(bearer).toBeTruthy();
  await click("Security");
  await click("End session");
  await expect(page.getByText("Other device", { exact: true })).toHaveCount(0);
  expect(
    (
      await other.request.get(base + "/api/v1/auth/me", {
        headers: { Authorization: "Bearer " + bearer },
      })
    ).status(),
  ).toBe(401);
  await other.close();
  const next = randomUUID();
  await label("Current password").fill(password);
  await label("New password").fill(next);
  await label("Confirm password").fill(next);
  await click("Update password");
  await expect(page.getByText(/Password changed/)).toBeVisible();
  await click("My profile");
  await page.getByText("Change email").click();
  const address = randomUUID() + "@example.test";
  await label("New email").fill(address);
  await label("Current password").fill(next);
  await click("Send verification link");
  await expect(page.getByText(/Awaiting verification/)).toBeVisible();
  await page.goto(
    readFileSync(
      ".local/mail/" +
        createHash("sha256").update(address).digest("hex") +
        "-verify.txt",
      "utf8",
    ),
  );
  await click("Verify email");
  await expect(
    page.locator(".panel").getByText(address + " · Verified"),
  ).toBeVisible();
  await click("Sign out");
  await label("Email address").fill(address);
  await page.locator("#password").fill(next);
  await click("Sign in");
  await expect(page).toHaveURL(base + "/");
  await page.getByRole("link", { name: "Account", exact: true }).click();
  await expect(label("Full name")).toHaveValue("Profile Test");
});
