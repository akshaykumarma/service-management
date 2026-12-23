import { beforeEach, describe, expect, it } from "vitest";
import { desc, eq } from "drizzle-orm";
import { resetDb } from "../helpers/db";
import { createStore, createTicket, createUser } from "../helpers/factories";
import { jsonRequest, loginAs } from "../helpers/http";
import { getReceivedMessages, resetMockWhatsApp } from "../helpers/whatsapp-mock-client";
import { waitFor } from "../helpers/wait-for";
import { POST as deliverPOST } from "@/app/api/tickets/[id]/deliver/route";
import { POST as verifyPOST } from "@/app/api/tickets/[id]/deliver/verify/route";
import { GET as ticketGET, PATCH as ticketPATCH } from "@/app/api/tickets/[id]/route";
import { db } from "@/lib/db/client";
import { otpVerifications } from "@/lib/db/schema";
import { verifyOtpCode } from "@/lib/delivery/otp";

describe("correcting the customer's name and mobile during delivery (owner request, 2026-12)", () => {
  beforeEach(async () => {
    await resetDb();
    await resetMockWhatsApp();
  });

  async function setup(role: "service_manager" | "technician" = "service_manager") {
    const store = await createStore();
    const staff = await createUser({ role, storeIds: [store.id], password: "Correct123!" });
    const ticket = await createTicket({
      storeId: store.id,
      createdBy: staff.id,
      status: "completed",
      customerName: "Lakshmi",
      customerPhone: "+919845000001",
      assignedTechnicianId: role === "technician" ? staff.id : undefined,
    });
    const cookie = await loginAs(staff.email, "Correct123!");
    const params = { params: { id: ticket.id } };
    const patch = (body: unknown) => ticketPATCH(jsonRequest(`/api/tickets/${ticket.id}`, { method: "PATCH", cookie, body }), params);
    return { ticket, cookie, params, patch };
  }

  async function codeSentTo(ticketId: string, phone: string): Promise<string> {
    const [row] = await db
      .select()
      .from(otpVerifications)
      .where(eq(otpVerifications.ticketId, ticketId))
      .orderBy(desc(otpVerifications.issuedAt))
      .limit(1);
    return waitFor(
      async () =>
        (await getReceivedMessages()).find((m) => m.to === phone && m.templateType === "otp" && verifyOtpCode(m.params.otp_code, row.codeHash))
          ?.params.otp_code,
      { message: `expected a code to reach ${phone}` },
    );
  }

  it("sends a new code to a corrected number while delivery is in progress; the old code no longer works", async () => {
    const { ticket, cookie, params, patch } = await setup();
    await deliverPOST(jsonRequest(`/api/tickets/${ticket.id}/deliver`, { method: "POST", cookie }), params);
    const oldCode = await codeSentTo(ticket.id, "+919845000001");

    const res = await patch({ customerName: "Lakshmi Narayan", customerPhone: "+919845000002" });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ticket).toMatchObject({ customerName: "Lakshmi Narayan", customerPhone: "+919845000002" });
    expect(body.codeSentTo).toBe("+919845000002");

    const newCode = await codeSentTo(ticket.id, "+919845000002");
    if (oldCode !== newCode) {
      const stale = await verifyPOST(
        jsonRequest(`/api/tickets/${ticket.id}/deliver/verify`, { method: "POST", cookie, body: { code: oldCode } }),
        params,
      );
      expect(stale.status).toBe(400);
    }
    const ok = await verifyPOST(
      jsonRequest(`/api/tickets/${ticket.id}/deliver/verify`, { method: "POST", cookie, body: { code: newCode } }),
      params,
    );
    expect(ok.status).toBe(200);
  });

  it("changing only the name sends no new code", async () => {
    const { ticket, cookie, params, patch } = await setup();
    await deliverPOST(jsonRequest(`/api/tickets/${ticket.id}/deliver`, { method: "POST", cookie }), params);
    const res = await patch({ customerName: "Lakshmi N" });
    expect(res.status).toBe(200);
    expect((await res.json()).codeSentTo).toBeNull();
    expect(await db.select().from(otpVerifications).where(eq(otpVerifications.ticketId, ticket.id))).toHaveLength(1);
  });

  it("reports resends left with the ticket", async () => {
    const { ticket, cookie, params } = await setup();
    await deliverPOST(jsonRequest(`/api/tickets/${ticket.id}/deliver`, { method: "POST", cookie }), params);
    const body = await (await ticketGET(jsonRequest(`/api/tickets/${ticket.id}`, { cookie }), params)).json();
    expect(body.delivery).toMatchObject({ activeAttempt: true, resendsLeft: 3 });
  });

  it("lets a Technician/Demonstrator correct the customer's name and phone, but not machine details", async () => {
    const { patch } = await setup("technician");
    expect((await patch({ customerName: "Lakshmi N", customerPhone: "+919845000003" })).status).toBe(200);
    expect((await patch({ serialNumber: "X-1" })).status).toBe(403);
  });
});
