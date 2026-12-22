import { beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { resetDb } from "../helpers/db";
import { createUser } from "../helpers/factories";
import { loginAs } from "../helpers/http";
import { POST as partsImportPOST } from "@/app/api/catalogue/parts/import/route";
import { POST as servicesImportPOST } from "@/app/api/catalogue/services/import/route";
import { POST as demoImportPOST } from "@/app/api/catalogue/demo-services/import/route";
import { POST as modelsImportPOST } from "@/app/api/admin/machine-models/import/route";
import { db } from "@/lib/db/client";
import { demoServices, machineModels, parts, services } from "@/lib/db/schema";

function upload(path: string, csv: string, cookie: string) {
  const form = new FormData();
  form.append("file", new Blob([csv], { type: "text/csv" }), "data.csv");
  return new NextRequest(new URL(path, "http://localhost:3000"), {
    method: "POST",
    headers: { cookie, origin: "http://localhost:3000" },
    body: form,
  });
}

describe("CSV imports: only the name is required", () => {
  let cookie = "";
  beforeEach(async () => {
    await resetDb();
    const admin = await createUser({ role: "super_admin", password: "Correct123!" });
    cookie = await loginAs(admin.email, "Correct123!");
  });

  it("parts: blank or missing sku/unit_cost/category import, with unit cost 0.00", async () => {
    const csv = "name,sku,unit_cost,category\nBobbin,,,\nNeedle pack\nBelt,BLT-1,120.5,Drive\nBad,,abc,\n";
    const body = await (await partsImportPOST(upload("/api/catalogue/parts/import", csv, cookie))).json();
    expect(body.imported).toBe(3);
    expect(body.failed).toEqual([{ row: 5, reason: 'Invalid unit_cost: "abc"' }]);
    const rows = Object.fromEntries((await db.select().from(parts)).map((p) => [p.name, p]));
    expect(rows["Bobbin"]).toMatchObject({ sku: null, unitCost: "0.00", category: null });
    expect(rows["Needle pack"]).toMatchObject({ unitCost: "0.00" });
    expect(rows["Belt"]).toMatchObject({ sku: "BLT-1", unitCost: "120.50", category: "Drive" });
  });

  it("services and demo services: name alone is enough", async () => {
    const csv = "name,description,unit_cost\nOiling\nTiming reset,,\n";
    expect((await (await servicesImportPOST(upload("/api/catalogue/services/import", csv, cookie))).json()).imported).toBe(2);
    expect((await (await demoImportPOST(upload("/api/catalogue/demo-services/import", csv, cookie))).json()).imported).toBe(2);
    expect((await db.select().from(services)).map((s) => s.unitCost)).toEqual(["0.00", "0.00"]);
    expect((await db.select().from(demoServices)).every((s) => s.description === null)).toBe(true);
  });

  it("machine models: blank manufacturer and category import; a blank name is still refused", async () => {
    const csv = "name,manufacturer,category\nAllure DLX\nDream Maker,,\n,Usha,Domestic\n";
    const body = await (await modelsImportPOST(upload("/api/admin/machine-models/import", csv, cookie))).json();
    expect(body.imported).toBe(2);
    expect(body.failed).toEqual([{ row: 4, reason: "Missing required field: name" }]);
    const rows = await db.select().from(machineModels);
    expect(rows.map((m) => [m.name, m.manufacturer, m.category]).sort()).toEqual([
      ["Allure DLX", "", null],
      ["Dream Maker", "", null],
    ]);
  });
});
