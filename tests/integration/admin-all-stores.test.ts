import { readFileSync } from "fs";
import path from "path";
import { beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { resetDb } from "../helpers/db";
import { createStore, createUser } from "../helpers/factories";
import { jsonRequest, loginAs } from "../helpers/http";
import { POST as storesPOST } from "@/app/api/admin/stores/route";
import { db } from "@/lib/db/client";
import { userStores } from "@/lib/db/schema";

const BACKFILL = readFileSync(path.join(process.cwd(), "lib/db/migrations/0022_admins_get_every_store.sql"), "utf8");

async function storeIdsOf(userId: string): Promise<string[]> {
  const rows = await db.select().from(userStores).where(eq(userStores.userId, userId));
  return rows.map((r) => r.storeId).sort();
}

describe("Admins have access to every store (owner decision, 2026-12)", () => {
  beforeEach(resetDb);

  it("assigns a newly created store to every Admin, and to no one else", async () => {
    const existing = await createStore();
    const adminA = await createUser({ role: "admin", storeIds: [existing.id] });
    const adminB = await createUser({ role: "admin", storeIds: [] });
    const sm = await createUser({ role: "service_manager", storeIds: [existing.id] });
    const superAdmin = await createUser({ role: "super_admin", password: "Correct123!" });
    const cookie = await loginAs(superAdmin.email, "Correct123!");

    const res = await storesPOST(
      jsonRequest("/api/admin/stores", {
        method: "POST",
        cookie,
        body: {
          name: "Jayanagar",
          storeCode: "JAY",
          address: "1 Main Rd",
          primaryContact: "Ravi",
          phone: "080 2226 3651",
          whatsappNumber: "+919876543210",
        },
      }),
    );
    expect(res.status).toBe(201);
    const { store } = await res.json();

    expect(await storeIdsOf(adminA.id)).toEqual([existing.id, store.id].sort());
    expect(await storeIdsOf(adminB.id)).toEqual([store.id]);
    expect(await storeIdsOf(sm.id)).toEqual([existing.id]);
    expect(await storeIdsOf(superAdmin.id)).toEqual([]);
  });

  it("migration 0022 gives every existing Admin every existing store, leaving other roles alone", async () => {
    const [s1, s2, s3] = await Promise.all([createStore(), createStore(), createStore()]);
    const admin = await createUser({ role: "admin", storeIds: [s1.id] });
    const sm = await createUser({ role: "service_manager", storeIds: [s2.id] });
    const tech = await createUser({ role: "technician", storeIds: [s3.id] });

    await db.execute(sql.raw(BACKFILL));
    await db.execute(sql.raw(BACKFILL)); // safe to run twice

    expect(await storeIdsOf(admin.id)).toEqual([s1.id, s2.id, s3.id].sort());
    expect(await storeIdsOf(sm.id)).toEqual([s2.id]);
    expect(await storeIdsOf(tech.id)).toEqual([s3.id]);
  });
});
