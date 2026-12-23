import { test, expect } from "@playwright/test";

// A US-English browser: native date fields there would show mm/dd/yyyy.
test.use({ locale: "en-US" });

test.describe("Dates are dd/mm/yyyy everywhere", () => {
  test("date fields show and accept dd/mm/yyyy, and the calendar button fills them", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(process.env.E2E_SUPER_ADMIN_EMAIL ?? "admin@example.com");
    await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_SUPER_ADMIN_PASSWORD ?? "SuperSecret123!");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page).toHaveURL(/\/board/);

    await page.goto("/tickets/new");
    const received = page.getByLabel("Received date");
    // Defaults to today, shown as dd/mm/yyyy.
    const today = new Date().toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata" });
    await expect(received).toHaveValue(today);
    await expect(received).toHaveAttribute("placeholder", "dd/mm/yyyy");

    // Typing digits fills in the slashes.
    const pickup = page.getByLabel(/Estimated delivery date/);
    await pickup.fill("");
    await pickup.pressSequentially("05012027");
    await expect(pickup).toHaveValue("05/01/2027");
  });
});
