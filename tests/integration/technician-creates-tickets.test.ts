import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { resetDb } from "../helpers/db";
import { createDemoService, createStore, createUser } from "../helpers/factories";
import { jsonRequest, loginAs } from "../helpers/http";
import { resetMockWhatsApp } from "../helpers/whatsapp-mock-client";
import { POST as ticketsPOST } from "@/app/api/tickets/route";
import { GET as ticketGET } from "@/app/api/tickets/[id]/route";
import { POST as demoPOST } from "@/app/api/demo-tickets/route";
import { GET as demoGET } from "@/app/api/demo-tickets/[id]/route";
import { db } from "@/lib/db/client";
import { demoTicketStatusHistory, notifications } from "@/lib/db/schema";

describe("a Technician/Demonstrator creates tickets (owner decision, 2026-12)", () => {
  beforeEach(async () => {
    await resetDb();
    await resetMockWhatsApp();
  });

  async function setup() {
    const store = await createStore();
    const tech = await createUser({ role: "technician", storeIds: [store.id], password: "Correct123!", phone: "+919845033333" });
    const cookie = await loginAs(tech.email, "Correct123!");
    return { store, tech, cookie };
  }

  it("creates a service ticket that is assigned to them and that they can open", async () => {
    const { store, tech, cookie } = await setup();
    const res = await ticketsPOST(
      jsonRequest("/api/tickets", {
        method: "POST",
        cookie,
        body: {
          storeId: store.id,
          customerName: "Lakshmi N",
          customerPhone: "+919845011223",
          machineModel: "Usha Allure",
          serialNumber: "UA-1",
          issueDescription: "Noisy",
        },
      }),
    );
    expect(res.status).toBe(201);
    const { ticket } = await res.json();

    const detail = await ticketGET(jsonRequest(`/api/tickets/${ticket.id}`, { cookie }), { params: { id: ticket.id } });
    expect(detail.status).toBe(200);
    expect((await detail.json()).ticket.assignedTechnicianId).toBe(tech.id);
  });

  it("creates a demo ticket that is assigned to them (New → Assigned), without messaging them", async () => {
    const { store, tech, cookie } = await setup();
    const service = await createDemoService({ name: "Home demo", unitCost: "250.00" });
    const res = await demoPOST(
      jsonRequest("/api/demo-tickets", {
        method: "POST",
        cookie,
        body: {
          storeId: store.id,
          customerName: "Kavya R",
          customerPhone: "+919448811223",
          machineModel: "Juki DDL-8700",
          serialNumber: "DDL87-1",
          invoiceNumber: "INV-1",
          demoServiceId: service.id,
          demoDate: "2026-12-30",
        },
      }),
    );
    expect(res.status).toBe(201);
    const { ticket } = await res.json();
    expect(ticket.status).toBe("assigned");

    const detail = await demoGET(jsonRequest(`/api/demo-tickets/${ticket.id}`, { cookie }), { params: { id: ticket.id } });
    expect(detail.status).toBe(200);
    expect((await detail.json()).ticket.assignedTechnicianId).toBe(tech.id);

    const history = await db.select().from(demoTicketStatusHistory).where(eq(demoTicketStatusHistory.demoTicketId, ticket.id));
    expect(history.map((h) => h.toStatus).sort()).toEqual(["assigned", "new"]);
    const assignmentMessages = (await db.select().from(notifications).where(eq(notifications.demoTicketId, ticket.id))).filter(
      (n) => n.type === "demo_assignment",
    );
    expect(assignmentMessages).toEqual([]);
  });
});
