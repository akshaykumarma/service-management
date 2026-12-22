import { test, expect } from "@playwright/test";

test.describe("Bulk CSV import", () => {
  test("choose a file, then press Upload to import it", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(process.env.E2E_SUPER_ADMIN_EMAIL ?? "admin@example.com");
    await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_SUPER_ADMIN_PASSWORD ?? "SuperSecret123!");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page).toHaveURL(/\/board/);

    await page.goto("/admin/machine-models");
    const upload = page.getByRole("button", { name: "Upload", exact: true });
    await expect(upload).toBeDisabled();

    const stamp = Date.now();
    await page.getByLabel(/Bulk import from CSV/).setInputFiles({
      name: "models.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(`name,manufacturer,category\nCSV Model A ${stamp},Usha,Domestic\nCSV Model B ${stamp},Singer,Industrial\n`),
    });
    // Choosing a file alone doesn't import anything yet.
    await expect(page.getByText(`CSV Model A ${stamp}`)).toHaveCount(0);

    await expect(upload).toBeEnabled();
    await upload.click();
    await expect(page.getByRole("status")).toContainText("Imported 2 rows");
    await expect(page.getByText(`CSV Model A ${stamp}`)).toBeVisible();
    await expect(page.getByText(`CSV Model B ${stamp}`)).toBeVisible();
    await expect(upload).toBeDisabled();
  });
});
