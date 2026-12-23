import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "../helpers/db";
import { createDemoTicket, createStore, createUser } from "../helpers/factories";
import { jsonRequest, loginAs } from "../helpers/http";
import { PATCH as demoPATCH } from "@/app/api/demo-tickets/[id]/route";

describe("a Technician/Demonstrator corrects a demo ticket's customer details", () => {
  beforeEach(resetDb);

  it("may change the customer's name and phone, but not the demo's details", async () => {
    const store = await createStore();
    const sm = await createUser({ role: "service_manager", storeIds: [store.id] });
    const tech = await createUser({ role: "technician", storeIds: [store.id], password: "Correct123!" });
    const ticket = await createDemoTicket({ storeId: store.id, createdBy: sm.id, status: "assigned", assignedTechnicianId: tech.id });
    const cookie = await loginAs(tech.email, "Correct123!");
    const patch = (body: unknown) =>
      demoPATCH(jsonRequest(`/api/demo-tickets/${ticket.id}`, { method: "PATCH", cookie, body }), { params: { id: ticket.id } });

    const ok = await patch({ customerName: "Kavya Rao", customerPhone: "+919448800099" });
    expect(ok.status).toBe(200);
    expect((await ok.json()).ticket).toMatchObject({ customerName: "Kavya Rao", customerPhone: "+919448800099" });

    expect((await patch({ invoiceNumber: "INV-X" })).status).toBe(403);
  });
});
