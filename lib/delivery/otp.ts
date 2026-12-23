import { createHmac, randomInt } from "crypto";
import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { otpVerifications } from "@/lib/db/schema";

// Owner decision (2026-12): the code is the only WhatsApp message by default, sent when
// delivery starts, and stays valid for 48 hours so the customer can collect any time in
// that window (was 10 minutes, FR-008).
const OTP_VALIDITY_MS = 48 * 60 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000; // FR-009
/** Resends allowed per code (owner request, 2026-12; was 1). Each one is a paid WhatsApp message. */
export const MAX_RESENDS = 3;
const MAX_FAILED_ATTEMPTS = 3; // FR-012

export function generateOtpCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

function getSecret(): string {
  const secret = process.env.OTP_HASH_SECRET;
  if (!secret) throw new Error("OTP_HASH_SECRET is not configured");
  return secret;
}

/** HMAC-SHA256, not bcrypt (research.md §2) — a fast keyed hash is the right tool for a
 * short-lived, single-use, already-rate-limited 6-digit code; plaintext is never stored. */
export function hashOtpCode(code: string): string {
  return createHmac("sha256", getSecret()).update(code).digest("hex");
}

export function verifyOtpCode(code: string, hash: string): boolean {
  return hashOtpCode(code) === hash;
}

type OtpRow = typeof otpVerifications.$inferSelect;

/**
 * Whose code it is: a service ticket's delivery code (the default) or a demo ticket's
 * completion code (owner decision, 2026-12). Same rules for both — validity, one resend,
 * three strikes — only the row's subject column differs.
 */
export type OtpSubject = "service" | "demo";

function subjectColumn(subject: OtpSubject) {
  return subject === "demo" ? otpVerifications.demoTicketId : otpVerifications.ticketId;
}

function subjectValues(subject: OtpSubject, id: string) {
  return subject === "demo" ? { demoTicketId: id } : { ticketId: id };
}

/**
 * data-model.md: "Only one active row per ticket_id at a time — a resend inserts a new
 * row [...] rather than mutating the code in place." No `superseded` column exists (or
 * is needed): the most-recently-issued row for a ticket IS the current one by
 * construction, so recency alone answers "which row is active" without an extra flag.
 */
async function latestRow(ticketId: string, subject: OtpSubject = "service"): Promise<OtpRow | undefined> {
  const rows = await db
    .select()
    .from(otpVerifications)
    .where(eq(subjectColumn(subject), ticketId))
    .orderBy(desc(otpVerifications.issuedAt))
    .limit(1);
  return rows[0];
}

/** Used by POST /deliver's 409 attempt_already_active gate. */
export async function hasActiveOtpAttempt(ticketId: string, subject: OtpSubject = "service"): Promise<boolean> {
  const row = await latestRow(ticketId, subject);
  if (!row || row.locked || row.verifiedAt) return false;
  return row.expiresAt.getTime() > Date.now();
}

export async function issueOtp(ticketId: string, subject: OtpSubject = "service"): Promise<{ code: string }> {
  const code = generateOtpCode();
  const issuedAt = new Date();
  await db.insert(otpVerifications).values({
    ...subjectValues(subject, ticketId),
    codeHash: hashOtpCode(code),
    issuedAt,
    expiresAt: new Date(issuedAt.getTime() + OTP_VALIDITY_MS),
  });
  return { code };
}

export type VerifyOtpResult =
  | { result: "verified"; verifiedAt: Date; verifiedBy: string }
  | { result: "incorrect"; attemptsRemaining: number }
  | { result: "locked" }
  | { result: "expired" };

/**
 * FR-012's "3 consecutive failures" is counted per *delivery attempt*, not per code — a
 * resend carries failed_attempts forward onto the new row (see resendOtp below) rather
 * than resetting it, since a resend is a continuation of the same attempt, not a fresh one.
 */
export async function verifyOtp(
  ticketId: string,
  code: string,
  verifiedBy: string,
  subject: OtpSubject = "service",
): Promise<VerifyOtpResult> {
  const row = await latestRow(ticketId, subject);
  if (!row) return { result: "expired" }; // no attempt was ever issued for this ticket

  if (row.locked) return { result: "locked" };
  if (row.expiresAt.getTime() <= Date.now()) return { result: "expired" };

  if (verifyOtpCode(code, row.codeHash)) {
    const verifiedAt = new Date();
    await db
      .update(otpVerifications)
      .set({ verifiedAt, verifiedBy })
      .where(eq(otpVerifications.id, row.id));
    return { result: "verified", verifiedAt, verifiedBy };
  }

  const failedAttempts = row.failedAttempts + 1;
  const locked = failedAttempts >= MAX_FAILED_ATTEMPTS;
  await db
    .update(otpVerifications)
    .set({ failedAttempts, locked })
    .where(eq(otpVerifications.id, row.id));

  if (locked) return { result: "locked" };
  return { result: "incorrect", attemptsRemaining: MAX_FAILED_ATTEMPTS - failedAttempts };
}

export type ResendOtpResult =
  | { result: "sent"; code: string }
  | { result: "cooldown"; retryAfterSeconds: number }
  | { result: "already_used" }
  | { result: "no_active_attempt" };

/**
 * "Active attempt" here deliberately does NOT require the current code to be
 * unexpired: FR-009's own edge case (spec.md) is a customer who was slow to check
 * WhatsApp and lets the code expire untouched — resend exists precisely to cover that,
 * so a lapsed code still blocks nothing here. Only `locked` (3-strikes or the timeout
 * sweep already fired) or `verifiedAt` (already delivered) end the attempt outright.
 */
export async function resendOtp(ticketId: string, subject: OtpSubject = "service"): Promise<ResendOtpResult> {
  const row = await latestRow(ticketId, subject);
  if (!row || row.locked || row.verifiedAt) {
    return { result: "no_active_attempt" };
  }
  if (row.resendUsed || row.resendCount >= MAX_RESENDS) return { result: "already_used" };

  const elapsedMs = Date.now() - row.issuedAt.getTime();
  if (elapsedMs < RESEND_COOLDOWN_MS) {
    return { result: "cooldown", retryAfterSeconds: Math.ceil((RESEND_COOLDOWN_MS - elapsedMs) / 1000) };
  }

  const code = generateOtpCode();
  const issuedAt = new Date();
  await db.insert(otpVerifications).values({
    ...subjectValues(subject, ticketId),
    codeHash: hashOtpCode(code),
    issuedAt,
    expiresAt: new Date(issuedAt.getTime() + OTP_VALIDITY_MS),
    failedAttempts: row.failedAttempts,
    // This new row IS the resend and carries the running count (latestRow() always resolves
    // to it from now on); resend_used marks that no resends are left.
    resendCount: row.resendCount + 1,
    resendUsed: row.resendCount + 1 >= MAX_RESENDS,
  });
  return { result: "sent", code };
}

/** Whether the latest attempt for this ticket is locked (3 wrong codes, or timed out). */
export async function isOtpLocked(ticketId: string, subject: OtpSubject = "service"): Promise<boolean> {
  const row = await latestRow(ticketId, subject);
  return Boolean(row?.locked && !row.verifiedAt);
}

/** The latest attempt's state, for a ticket page: none, waiting for the code, or locked. */
export async function otpAttemptState(
  ticketId: string,
  subject: OtpSubject = "service",
): Promise<{
  state: "none" | "active" | "locked" | "verified";
  resendUsed: boolean;
  resendCount: number;
  issuedAt: Date | null;
}> {
  const row = await latestRow(ticketId, subject);
  if (!row) return { state: "none", resendUsed: false, resendCount: 0, issuedAt: null };
  const base = { resendUsed: row.resendUsed || row.resendCount >= MAX_RESENDS, resendCount: row.resendCount, issuedAt: row.issuedAt };
  if (row.verifiedAt) return { state: "verified", ...base };
  if (row.locked) return { state: "locked", ...base };
  if (row.expiresAt.getTime() <= Date.now() && base.resendUsed) return { state: "locked", ...base };
  return { state: "active", ...base };
}
