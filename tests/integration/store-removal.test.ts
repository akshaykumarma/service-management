import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { resetDb } from "../helpers/db";
import { createDemoTicket, createStore, createTicket, createUser } from "../helpers/factories";
import { jsonRequest, loginAs } from "../helpers/http";
import { DELETE as storeDELETE } from "@/app/api/admin/stores/[id]/route";
import { db } from "@/lib/db/client";
import { auditLog, stores, userStores } from "@/lib/db/schema";

async function removeAs(cookie: string, storeId: string) {
  return storeDELETE(jsonRequest(`/api/admin/stores/${storeId}`, { method: "DELETE", cookie }), { params: { id: storeId } });
}

async function storeExists(id: string) {
  return (await db.select().from(stores).where(eq(stores.id, id))).length === 1;
}

describe("Removing a store (Admin / Super Admin)", () => {
  beforeEach(resetDb);

  it("lets an Admin remove an unused store; its Admin assignments go with it and it is audited", async () => {
    const store = await createStore();
    const admin = await createUser({ role: "admin", storeIds: [store.id], password: "Correct123!" });
    const cookie = await loginAs(admin.email, "Correct123!");

    const res = await removeAs(cookie, store.id);
    expect(res.status).toBe(204);
    expect(await storeExists(store.id)).toBe(false);
    expect(await db.select().from(userStores).where(eq(userStores.storeId, store.id))).toHaveLength(0);
    const [audit] = await db.select().from(auditLog).where(eq(auditLog.entityId, store.id));
    expect(audit).toMatchObject({ action: "store_deleted", actorId: admin.id });
  });

  it("lets a Super Admin remove one too, and 404s for a store that doesn't exist", async () => {
    const store = await createStore();
    const superAdmin = await createUser({ role: "super_admin", password: "Correct123!" });
    const cookie = await loginAs(superAdmin.email, "Correct123!");

    expect((await removeAs(cookie, store.id)).status).toBe(204);
    expect((await removeAs(cookie, store.id)).status).toBe(404);
  });

  it("refuses a store that has service or demo tickets, keeping everything", async () => {
    const superAdmin = await createUser({ role: "super_admin", password: "Correct123!" });
    const cookie = await loginAs(superAdmin.email, "Correct123!");
    const withService = await createStore();
    await createTicket({ storeId: withService.id, createdBy: superAdmin.id });
    const withDemo = await createStore();
    await createDemoTicket({ storeId: withDemo.id, createdBy: superAdmin.id });

    const res1 = await removeAs(cookie, withService.id);
    expect(res1.status).toBe(409);
    expect((await res1.json()).error).toEqual({ code: "store_has_tickets", serviceTickets: 1, demoTickets: 0 });
    const res2 = await removeAs(cookie, withDemo.id);
    expect(res2.status).toBe(409);
    expect((await res2.json()).error).toEqual({ code: "store_has_tickets", serviceTickets: 0, demoTickets: 1 });
    expect(await storeExists(withService.id)).toBe(true);
    expect(await storeExists(withDemo.id)).toBe(true);
  });

  it("refuses a store that Service Managers or Technicians belong to", async () => {
    const store = await createStore();
    await createUser({ role: "technician", storeIds: [store.id] });
    const superAdmin = await createUser({ role: "super_admin", password: "Correct123!" });
    const cookie = await loginAs(superAdmin.email, "Correct123!");

    const res = await removeAs(cookie, store.id);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toEqual({ code: "store_has_staff", staff: 1 });
    expect(await storeExists(store.id)).toBe(true);
  });

  it("forbids a Service Manager", async () => {
    const store = await createStore();
    const sm = await createUser({ role: "service_manager", storeIds: [store.id], password: "Correct123!" });
    const cookie = await loginAs(sm.email, "Correct123!");

    expect((await removeAs(cookie, store.id)).status).toBe(403);
    expect(await storeExists(store.id)).toBe(true);
  });
});
