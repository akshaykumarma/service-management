import { and, count, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db/client";
import {
  demoTicketNumberCounters,
  demoTickets,
  stores,
  ticketNumberCounters,
  tickets,
  userStores,
  users,
} from "@/lib/db/schema";
import { writeAuditLog } from "@/lib/auth/audit";

export type StoreError =
  | "invalid_tax_rate"
  | "invalid_whatsapp_number"
  | "invalid_phone_number"
  | "invalid_store_code"
  | "store_code_already_registered"
  | "whatsapp_number_required_to_activate"
  | "not_found";

// Post-v1 product feedback: every store gets a mandatory 3-letter code, used as the
// ticket-number prefix in place of the old flat "SVC" (lib/tickets/ticket-number.ts).
// Letters only (no digits/punctuation) since it reads as a short mnemonic, not an id.
export function isValidStoreCode(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z]{3}$/.test(value);
}

/**
 * E.164-style format check only (`research.md` §4) — a store's WhatsApp number is
 * display/contact content (the `{{store_phone}}` placeholder, `005-customer-notifications`),
 * never validated against Meta's API or treated as a separate sending identity.
 */
export function isValidWhatsAppNumber(value: unknown): value is string {
  return typeof value === "string" && /^\+[1-9]\d{7,14}$/.test(value);
}

/**
 * The store's contact phone: a mobile or a landline, so more forgiving than the WhatsApp
 * number — digits with optional spaces, dashes, brackets and a leading +, 10 to 15 digits
 * in all (e.g. "+91 98765 43210", "080-2345 6789").
 */
export function isValidStorePhone(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!/^\+?[\d\s()-]+$/.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, "").length;
  return digits >= 10 && digits <= 15;
}

export function isValidTaxRate(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
}

export async function createStore(input: {
  name: string;
  storeCode: string;
  address: string;
  primaryContact: string;
  phone: string;
  whatsappNumber: string;
  taxRate: number;
}): Promise<{ error: StoreError } | { store: typeof stores.$inferSelect }> {
  if (!isValidTaxRate(input.taxRate)) return { error: "invalid_tax_rate" };
  if (!isValidStorePhone(input.phone)) return { error: "invalid_phone_number" };
  if (!isValidWhatsAppNumber(input.whatsappNumber)) return { error: "invalid_whatsapp_number" };

  const normalizedStoreCode = typeof input.storeCode === "string" ? input.storeCode.toUpperCase() : input.storeCode;
  if (!isValidStoreCode(normalizedStoreCode)) return { error: "invalid_store_code" };

  const existingCode = await db.select().from(stores).where(eq(stores.storeCode, normalizedStoreCode)).limit(1);
  if (existingCode.length > 0) return { error: "store_code_already_registered" };

  const store = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(stores)
      .values({
        name: input.name,
        storeCode: normalizedStoreCode,
        address: input.address,
        primaryContact: input.primaryContact,
        phone: input.phone.trim(),
        whatsappNumber: input.whatsappNumber,
        taxRate: input.taxRate.toFixed(2),
        // Owner feedback (2026-12): a new store is active as soon as it is created — every
        // required field, the WhatsApp number included, has already been validated above.
        // It can still be deactivated from the Stores page.
        active: true,
      })
      .returning();

    // Owner decision (2026-12): every Admin gets access to a new store as soon as it is
    // created (migration 0022 gave existing Admins every existing store).
    const admins = await tx.select({ id: users.id }).from(users).where(eq(users.role, "admin"));
    if (admins.length > 0) {
      await tx
        .insert(userStores)
        .values(admins.map((a) => ({ userId: a.id, storeId: created.id })))
        .onConflictDoNothing();
    }
    return created;
  });

  return { store };
}

export async function updateStore(
  id: string,
  patch: {
    name?: string;
    address?: string;
    primaryContact?: string;
    phone?: string;
    whatsappNumber?: string;
    taxRate?: number;
    active?: boolean;
  },
): Promise<{ error: StoreError } | { store: typeof stores.$inferSelect }> {
  const existingRows = await db.select().from(stores).where(eq(stores.id, id)).limit(1);
  const existing = existingRows[0];
  if (!existing) return { error: "not_found" };

  if (patch.taxRate !== undefined && !isValidTaxRate(patch.taxRate)) {
    return { error: "invalid_tax_rate" };
  }
  // Once given it can be changed but not cleared.
  if (patch.phone !== undefined && !isValidStorePhone(patch.phone)) {
    return { error: "invalid_phone_number" };
  }
  if (patch.whatsappNumber !== undefined && !isValidWhatsAppNumber(patch.whatsappNumber)) {
    return { error: "invalid_whatsapp_number" };
  }

  // FR-007: activation is gated on the RESULTING number (this patch's own update, if any,
  // else whatever's already on file) being present and well-formed.
  if (patch.active === true) {
    const resultingWhatsappNumber = patch.whatsappNumber ?? existing.whatsappNumber;
    if (!isValidWhatsAppNumber(resultingWhatsappNumber)) {
      return { error: "whatsapp_number_required_to_activate" };
    }
  }

  const [updated] = await db
    .update(stores)
    .set({
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.address !== undefined ? { address: patch.address } : {}),
      ...(patch.primaryContact !== undefined ? { primaryContact: patch.primaryContact } : {}),
      ...(patch.phone !== undefined ? { phone: patch.phone.trim() } : {}),
      ...(patch.whatsappNumber !== undefined ? { whatsappNumber: patch.whatsappNumber } : {}),
      ...(patch.taxRate !== undefined ? { taxRate: patch.taxRate.toFixed(2) } : {}),
      ...(patch.active !== undefined ? { active: patch.active } : {}),
      updatedAt: new Date(),
    })
    .where(eq(stores.id, id))
    .returning();

  return { store: updated };
}

export async function listStores() {
  return db.select().from(stores);
}

export type DeleteStoreResult =
  | { ok: true }
  | { error: "not_found" }
  | { error: "store_has_tickets"; serviceTickets: number; demoTickets: number }
  | { error: "store_has_staff"; staff: number };

/**
 * Owner request (2026-12): an Admin or Super Admin can remove a store. Only a store with
 * no history can go — its service/demo tickets (and their bills, invoices and audit trail)
 * must never be deleted, and a Service Manager/Technician must always have a store — so a
 * store that has either is refused, and can be deactivated instead. Admin assignments go
 * with it (user_stores cascades).
 */
export async function deleteStore(id: string, actorId: string): Promise<DeleteStoreResult> {
  const [store] = await db.select().from(stores).where(eq(stores.id, id)).limit(1);
  if (!store) return { error: "not_found" };

  const [{ value: serviceTickets }] = await db.select({ value: count() }).from(tickets).where(eq(tickets.storeId, id));
  const [{ value: demoTicketCount }] = await db
    .select({ value: count() })
    .from(demoTickets)
    .where(eq(demoTickets.storeId, id));
  if (serviceTickets > 0 || demoTicketCount > 0) {
    return { error: "store_has_tickets", serviceTickets, demoTickets: demoTicketCount };
  }

  const [{ value: staff }] = await db
    .select({ value: count() })
    .from(userStores)
    .innerJoin(users, eq(users.id, userStores.userId))
    .where(and(eq(userStores.storeId, id), inArray(users.role, ["service_manager", "technician"])));
  if (staff > 0) return { error: "store_has_staff", staff };

  await db.transaction(async (tx) => {
    await tx.delete(ticketNumberCounters).where(eq(ticketNumberCounters.storeId, id));
    await tx.delete(demoTicketNumberCounters).where(eq(demoTicketNumberCounters.storeId, id));
    await tx.delete(stores).where(eq(stores.id, id));
    await writeAuditLog(tx, {
      actorId,
      entityType: "store",
      entityId: id,
      action: "store_deleted",
      before: { name: store.name, storeCode: store.storeCode },
      after: null,
    });
  });
  return { ok: true };
}
