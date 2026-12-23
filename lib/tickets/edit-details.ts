import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { statusHistory, tickets } from "@/lib/db/schema";
import { resolveReceivedAt } from "@/lib/tickets/received-date";
import { writeAuditLog } from "@/lib/auth/audit";
import { resolveCustomer } from "@/lib/tickets/customer";
import { hasActiveOtpAttempt, issueOtp } from "@/lib/delivery/otp";
import { enqueueOtpSend } from "@/lib/delivery/send-otp-message";

export const EDITABLE_DETAIL_FIELDS = [
  "customerName",
  "customerPhone",
  "customerAltPhone",
  "machineModel",
  "serialNumber",
  "issueDescription",
] as const;
export type EditableDetailField = (typeof EDITABLE_DETAIL_FIELDS)[number];

const REQUIRED_DETAIL_FIELDS: EditableDetailField[] = [
  "customerName",
  "customerPhone",
  "machineModel",
  "serialNumber",
  "issueDescription",
];

// A Cancelled ticket is a closed record. Delivered tickets stay editable (owner request,
// 2026-12) — e.g. to fix a name or number after handover.
const LOCKED_STATUSES = new Set(["cancelled"]);

const IST_DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" });

export const DETAIL_FIELD_LABELS: Record<EditableDetailField | "receivedDate", string> = {
  receivedDate: "Received date",
  customerName: "Customer name",
  customerPhone: "Phone",
  customerAltPhone: "Alternate phone",
  machineModel: "Machine model",
  serialNumber: "Serial number",
  issueDescription: "Issue",
};

export type EditDetailsError =
  | { code: "ticket_locked" }
  | { code: "missing_required_field"; field: EditableDetailField }
  | { code: "invalid_field"; field: string }
  | { code: "invalid_received_date" }
  | { code: "received_date_in_future" };

type Ticket = typeof tickets.$inferSelect;

/**
 * Post-v1 product feedback: the intake details (customer name/phone, machine model,
 * serial number, issue) are editable after creation from the ticket details page. Only
 * the fields present in `input` change. The canonical customer identity follows a
 * name/phone change the same way intake does (lib/tickets/customer.ts), and every edit
 * is written to audit_log with before/after values so it appears in the ticket's
 * consolidated audit trail.
 */
export async function editTicketDetails(
  ticket: Ticket,
  input: Record<string, unknown>,
  actorId: string,
): Promise<{ ticket: Ticket; codeSentTo?: string } | { error: EditDetailsError }> {
  if (LOCKED_STATUSES.has(ticket.status)) return { error: { code: "ticket_locked" } };

  // The received date (owner request, 2026-12): a YYYY-MM-DD calendar date, stored as the
  // ticket's createdAt the same way intake does (lib/tickets/received-date.ts).
  let newReceivedAt: Date | null = null;
  const { receivedDate, ...fieldInput } = input;
  if (receivedDate !== undefined && receivedDate !== null && receivedDate !== "") {
    if (typeof receivedDate !== "string") return { error: { code: "invalid_received_date" } };
    if (receivedDate !== IST_DATE.format(ticket.createdAt)) {
      const resolved = resolveReceivedAt(receivedDate);
      if (!resolved.ok) return { error: { code: resolved.error } };
      newReceivedAt = resolved.receivedAt;
    }
  }

  const changes: Partial<Record<EditableDetailField, string | null>> = {};
  for (const [field, raw] of Object.entries(fieldInput)) {
    if (!(EDITABLE_DETAIL_FIELDS as readonly string[]).includes(field)) {
      return { error: { code: "invalid_field", field } };
    }
    const key = field as EditableDetailField;
    if (raw !== null && typeof raw !== "string") return { error: { code: "invalid_field", field } };
    const value = typeof raw === "string" ? raw.trim() : null;
    if (REQUIRED_DETAIL_FIELDS.includes(key) && !value) {
      return { error: { code: "missing_required_field", field: key } };
    }
    // An emptied optional alternate phone is stored as null, like at intake.
    const next = key === "customerAltPhone" ? value || null : value;
    if (next !== (ticket[key] ?? null)) changes[key] = next;
  }

  if (Object.keys(changes).length === 0 && !newReceivedAt) return { ticket };

  // A delivery code may already be out to the old number (owner request, 2026-12: the
  // number can be corrected during delivery). Then a fresh code goes to the new number.
  const resendToNewPhone = changes.customerPhone !== undefined && (await hasActiveOtpAttempt(ticket.id));

  const updated = await db.transaction(async (tx) => {
    // Required fields were checked non-empty above; only customerAltPhone can be null.
    const set = { ...changes } as Partial<typeof tickets.$inferInsert>;
    if (changes.customerName !== undefined || changes.customerPhone !== undefined) {
      const customer = await resolveCustomer(tx, {
        name: changes.customerName ?? ticket.customerName,
        phone: changes.customerPhone ?? ticket.customerPhone,
      });
      set.customerId = customer.id;
    }

    if (newReceivedAt) {
      set.createdAt = newReceivedAt;
      // The ticket's first history entry ("Open", written at intake) carries the received time too.
      await tx
        .update(statusHistory)
        .set({ createdAt: newReceivedAt })
        .where(and(eq(statusHistory.ticketId, ticket.id), isNull(statusHistory.fromStatus)));
    }

    const [row] = await tx.update(tickets).set(set).where(eq(tickets.id, ticket.id)).returning();

    const before: Record<string, string | null> = Object.fromEntries(
      Object.keys(changes).map((k) => [k, ticket[k as EditableDetailField] ?? null]),
    );
    const after: Record<string, string | null> = { ...changes };
    if (newReceivedAt) {
      before.receivedDate = IST_DATE.format(ticket.createdAt).split("-").reverse().join("/");
      after.receivedDate = IST_DATE.format(newReceivedAt).split("-").reverse().join("/");
    }
    await writeAuditLog(tx, {
      actorId,
      entityType: "ticket",
      entityId: ticket.id,
      action: "ticket_details_updated",
      before,
      after,
    });
    return row;
  });

  if (resendToNewPhone) {
    const { code } = await issueOtp(updated.id);
    await enqueueOtpSend(updated, code);
    return { ticket: updated, codeSentTo: updated.customerPhone };
  }
  return { ticket: updated };
}
