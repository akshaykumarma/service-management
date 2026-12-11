import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { stores, userStores, users } from "@/lib/db/schema";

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
