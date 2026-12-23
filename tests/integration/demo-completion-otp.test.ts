import { beforeEach, describe, expect, it } from "vitest";
import { desc, eq, sql } from "drizzle-orm";
import { resetDb } from "../helpers/db";
import { createDemoTicket, createStore, createUser } from "../helpers/factories";
import { jsonRequest, loginAs } from "../helpers/http";
import { getReceivedMessages, resetMockWhatsApp } from "../helpers/whatsapp-mock-client";
import { waitFor } from "../helpers/wait-for";
import { GET as stateGET, POST as startPOST } from "@/app/api/demo-tickets/[id]/complete/route";
import { POST as verifyPOST } from "@/app/api/demo-tickets/[id]/complete/verify/route";
import { POST as resendPOST } from "@/app/api/demo-tickets/[id]/complete/resend/route";
import { GET as activityGET } from "@/app/api/demo-tickets/[id]/activity/route";
import { db } from "@/lib/db/client";
import { demoTickets, notifications, otpVerifications } from "@/lib/db/schema";
import { verifyOtpCode } from "@/lib/delivery/otp";

describe("completing a demo with the customer's code (owner decision, 2026-12)", () => {
  beforeEach(async () => {
    await resetDb();
    await resetMockWhatsApp();
  });

  async function setup(opts: { assigned?: boolean } = {}) {
    const store = await createStore();
    const sm = await createUser({ role: "service_manager", storeIds: [store.id] });
    const tech = await createUser({ role: "technician", storeIds: [store.id], password: "Correct123!" });
    const ticket = await createDemoTicket({
      storeId: store.id,
      createdBy: sm.id,
      status: opts.assigned === false ? "new" : "in_progress",
      assignedTechnicianId: opts.assigned === false ? null : tech.id,
      customerPhone: "+919448812345",
    });
    const cookie = await loginAs(tech.email, "Correct123!");
    const params = { params: { id: ticket.id } };
    const start = (c = cookie) => startPOST(jsonRequest(`/api/demo-tickets/${ticket.id}/complete`, { method: "POST", cookie: c }), params);
    const verify = (code: string, c = cookie) =>
      verifyPOST(jsonRequest(`/api/demo-tickets/${ticket.id}/complete/verify`, { method: "POST", cookie: c, body: { code } }), params);
    const state = async () => (await stateGET(jsonRequest(`/api/demo-tickets/${ticket.id}/complete`, { cookie }), params)).json();
    return { store, tech, ticket, cookie, params, start, verify, state };
  }

  async function sentCode(ticketId: string): Promise<string> {
    const [row] = await db
      .select()
      .from(otpVerifications)
      .where(eq(otpVerifications.demoTicketId, ticketId))
      .orderBy(desc(otpVerifications.issuedAt))
      .limit(1);
    return waitFor(
      async () =>
        (await getReceivedMessages()).find((m) => m.templateType === "otp" && verifyOtpCode(m.params.otp_code, row.codeHash))
          ?.params.otp_code,
      { message: "expected the completion code to reach the customer" },
    );
  }

  it("sends the code to the customer and completes the demo only when it's entered", async () => {
    const { ticket, start, verify, state, cookie, params } = await setup();
    expect((await state()).state).toBe("none");

    expect((await start()).status).toBe(202);
    expect((await state()).state).toBe("active");
    expect((await start()).status).toBe(409); // one attempt at a time

    const code = await sentCode(ticket.id);
    const sent = (await getReceivedMessages()).find((m) => m.params.otp_code === code)!;
    expect(sent).toMatchObject({ to: "+919448812345", params: { ticket_id: ticket.ticketNumber } });

    const wrong = await verify(code === "000000" ? "111111" : "000000");
    expect(wrong.status).toBe(400);
    expect((await wrong.json()).error).toEqual({ code: "incorrect_code", attemptsRemaining: 2 });
    const [stillOpen] = await db.select().from(demoTickets).where(eq(demoTickets.id, ticket.id));
    expect(stillOpen.status).toBe("in_progress");

    const ok = await verify(code);
    expect(ok.status).toBe(200);
    expect((await ok.json()).ticket.status).toBe("completed");
    expect((await state()).state).toBe("verified");

    // The code message is in the demo's Activity, with the code redacted.
    const otpRows = (await db.select().from(notifications).where(eq(notifications.demoTicketId, ticket.id))).filter((n) => n.type === "otp");
    expect(otpRows).toHaveLength(1);
    expect(otpRows[0].renderedContent).toContain("REDACTED");
    expect(otpRows[0].renderedContent).not.toContain(code);
    const activity = await (await activityGET(jsonRequest(`/api/demo-tickets/${ticket.id}/activity`, { cookie }), params)).json();
    expect(activity.entries.some((e: { description: string }) => e.description.startsWith("WhatsApp to customer: completion code"))).toBe(true);
  });

  it("needs a technician first", async () => {
    const { start } = await setup({ assigned: false });
    const res = await start();
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("technician_required");
  });

  it("allows up to 3 resends, each after the cooldown", async () => {
    const { ticket, start, params, cookie } = await setup();
    await start();
    const resend = () => resendPOST(jsonRequest(`/api/demo-tickets/${ticket.id}/complete/resend`, { method: "POST", cookie }), params);
    expect((await resend()).status).toBe(429); // within 60 seconds
    // Move every code 61s into the past, keeping their order (the newest stays newest).
    const passCooldown = () =>
      db
        .update(otpVerifications)
        .set({ issuedAt: sql`${otpVerifications.issuedAt} - interval '61 seconds'` })
        .where(eq(otpVerifications.demoTicketId, ticket.id));
    for (let i = 0; i < 3; i++) {
      await passCooldown();
      expect((await resend()).status).toBe(202);
    }
    await passCooldown();
    expect((await resend()).status).toBe(409);
  });

  it("locks after 3 wrong codes; only an Admin can send a new one", async () => {
    const { store, ticket, start, verify, state } = await setup();
    await start();
    const code = await sentCode(ticket.id);
    const wrong = code === "000000" ? "111111" : "000000";
    await verify(wrong);
    await verify(wrong);
    expect((await verify(wrong)).status).toBe(423);
    expect((await state()).state).toBe("locked");
    expect((await verify(code)).status).toBe(423); // even the right code, once locked

    expect((await start()).status).toBe(423); // a technician can't restart it
    const admin = await createUser({ role: "admin", storeIds: [store.id], password: "Correct123!" });
    const adminCookie = await loginAs(admin.email, "Correct123!");
    expect((await start(adminCookie)).status).toBe(202);
    expect((await state()).state).toBe("active");
  });
});
