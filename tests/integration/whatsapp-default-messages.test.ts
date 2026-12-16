import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { desc, eq } from "drizzle-orm";
import { resetDb } from "../helpers/db";
import { createStore, createUser } from "../helpers/factories";
import { jsonRequest, loginAs } from "../helpers/http";
import { getReceivedMessages, resetMockWhatsApp } from "../helpers/whatsapp-mock-client";
import { waitFor } from "../helpers/wait-for";
import { POST as ticketsPOST } from "@/app/api/tickets/route";
import { PATCH as statusPATCH } from "@/app/api/tickets/[id]/status/route";
import { POST as deliverPOST } from "@/app/api/tickets/[id]/deliver/route";
import { POST as verifyPOST } from "@/app/api/tickets/[id]/deliver/verify/route";
import { db } from "@/lib/db/client";
import { notifications, otpVerifications } from "@/lib/db/schema";
import { verifyOtpCode } from "@/lib/delivery/otp";
import { isWhatsAppMessageEnabled } from "@/lib/whatsapp/enabled-messages";

const HOUR = 60 * 60 * 1000;

describe("WhatsApp messages by default: ready for pickup + the delivery OTP (cost saving)", () => {
  const original = process.env.WHATSAPP_MESSAGES;

  beforeEach(async () => {
    delete process.env.WHATSAPP_MESSAGES; // the production default
    await resetDb();
    await resetMockWhatsApp();
  });

  afterEach(() => {
    process.env.WHATSAPP_MESSAGES = original;
  });

  it("reads the WHATSAPP_MESSAGES setting, and always allows the OTP", () => {
    expect(isWhatsAppMessageEnabled("otp")).toBe(true);
    expect(isWhatsAppMessageEnabled("completion")).toBe(true);
    expect(isWhatsAppMessageEnabled("ticket_created")).toBe(false);
    expect(isWhatsAppMessageEnabled("invoice")).toBe(false);
    expect(isWhatsAppMessageEnabled("demo_assignment")).toBe(false);

    process.env.WHATSAPP_MESSAGES = "otp, Ticket_Created,completion";
    expect(isWhatsAppMessageEnabled("ticket_created")).toBe(true);
    expect(isWhatsAppMessageEnabled("completion")).toBe(true);
    expect(isWhatsAppMessageEnabled("invoice")).toBe(false);

    process.env.WHATSAPP_MESSAGES = "all";
    expect(isWhatsAppMessageEnabled("demo_completed")).toBe(true);

    process.env.WHATSAPP_MESSAGES = "ticket_created";
    expect(isWhatsAppMessageEnabled("otp")).toBe(true);
  });

  it("sends two messages for a ticket's whole life — ready for pickup with the total, then the OTP (valid 48 hours)", async () => {
    const store = await createStore();
    const sm = await createUser({ role: "service_manager", storeIds: [store.id], password: "Correct123!" });
    const cookie = await loginAs(sm.email, "Correct123!");
    const phone = "+919845077001";

    const created = await ticketsPOST(
      jsonRequest("/api/tickets", {
        method: "POST",
        cookie,
        body: { storeId: store.id, customerName: "Lakshmi N", customerPhone: phone, machineModel: "Usha", serialNumber: "UJA-1", issueDescription: "Noisy" },
      }),
    );
    expect(created.status).toBe(201);
    const { ticket } = await created.json();

    for (const toStatus of ["in_progress", "completed"]) {
      const res = await statusPATCH(
        jsonRequest(`/api/tickets/${ticket.id}/status`, { method: "PATCH", cookie, body: { toStatus, comment: "test" } }),
        { params: { id: ticket.id } },
      );
      expect(res.status).toBe(200);
    }

    const before = Date.now();
    const deliverRes = await deliverPOST(jsonRequest(`/api/tickets/${ticket.id}/deliver`, { method: "POST", cookie }), {
      params: { id: ticket.id },
    });
    expect(deliverRes.status).toBe(202);

    const [row] = await db
      .select()
      .from(otpVerifications)
      .where(eq(otpVerifications.ticketId, ticket.id))
      .orderBy(desc(otpVerifications.issuedAt))
      .limit(1);
    const validForMs = row.expiresAt.getTime() - before;
    expect(validForMs).toBeGreaterThan(48 * HOUR - 60_000);
    expect(validForMs).toBeLessThanOrEqual(48 * HOUR + 60_000);

    const code = await waitFor(
      async () =>
        (await getReceivedMessages()).find((m) => m.templateType === "otp" && verifyOtpCode(m.params.otp_code, row.codeHash))
          ?.params.otp_code,
      { message: "expected the OTP to reach the customer" },
    );
    const verifyRes = await verifyPOST(
      jsonRequest(`/api/tickets/${ticket.id}/deliver/verify`, { method: "POST", cookie, body: { code } }),
      { params: { id: ticket.id } },
    );
    expect(verifyRes.status).toBe(200);

    // Give any (wrongly) queued ticket-created/invoice message time to go out before checking.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const sent = (await getReceivedMessages()).filter((m) => m.to === phone);
    expect(sent.map((m) => m.templateType).sort()).toEqual(["completion", "otp"]);
    const ready = sent.find((m) => m.templateType === "completion")!;
    expect(ready.params).toMatchObject({ ticket_id: ticket.ticketNumber, bill_total: "0.00" });
    const logged = await db.select().from(notifications).where(eq(notifications.ticketId, ticket.id));
    expect(logged.map((n) => n.type).sort()).toEqual(["completion", "otp"]);
  });
});
