import { test, expect } from "@playwright/test";

test.describe("Editing a ticket's customer details from the Overview box", () => {
  test("pencil makes the fields editable, the tick saves them", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(process.env.E2E_SUPER_ADMIN_EMAIL ?? "admin@example.com");
    await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_SUPER_ADMIN_PASSWORD ?? "SuperSecret123!");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page).toHaveURL(/\/board/);

    // A store and a ticket to edit.
    const stamp = Date.now();
    const code = Array.from({ length: 3 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join("");
    const ticketId = await page.evaluate(
      async ([stamp, code]) => {
        const post = async (path: string, body: unknown) =>
          (await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
        const { store } = await post("/api/admin/stores", {
          name: `Edit Store ${stamp}`,
          storeCode: code,
          address: "1 Road",
          primaryContact: "Ravi",
          phone: "080 2226 3651",
          whatsappNumber: "+919876543210",
        });
        const { ticket } = await post("/api/tickets", {
          storeId: store.id,
          customerName: "Old Name",
          customerPhone: "+919800000001",
          machineModel: "Usha",
          serialNumber: `SN-${stamp}`,
          issueDescription: "Noisy",
        });
        return ticket.id as string;
      },
      [String(stamp), code],
    );

    await page.goto(`/tickets/${ticketId}`);
    const box = page.locator("section", { has: page.getByRole("heading", { name: "Customer & machine" }) });
    await box.getByRole("button", { name: "Edit details" }).click();

    await box.getByLabel("Customer name").fill("New Name");
    await box.getByLabel("Phone", { exact: true }).fill("+919800000002");
    await box.getByRole("button", { name: "Save details" }).click();

    await expect(box.getByRole("button", { name: "Edit details" })).toBeVisible();
    await expect(box).toContainText("New Name");
    await expect(box).toContainText("+919800000002");

    // The cross cancels without saving.
    await box.getByRole("button", { name: "Edit details" }).click();
    await box.getByLabel("Customer name").fill("Discarded");
    await box.getByRole("button", { name: "Cancel editing" }).click();
    await expect(box).toContainText("New Name");
    await expect(box).not.toContainText("Discarded");
  });
});
