import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { userStores } from "@/lib/db/schema";
import type { SessionUser } from "@/lib/auth/session";

export class AccessDeniedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AccessDeniedError";
  }
}

/**
 * Returns "all" for a super_admin (global scope implied, FR-004), otherwise the exact
 * set of store ids this user is assigned to (empty array if none).
 */
export async function getScopedStoreIds(user: SessionUser): Promise<string[] | "all"> {
  if (user.role === "super_admin") return "all";

  const rows = await db
    .select({ storeId: userStores.storeId })
    .from(userStores)
    .where(eq(userStores.userId, user.id));

  return rows.map((r) => r.storeId);
}

/**
 * The one scope-check function every store-scoped route/page calls (plan.md's Simplicity
 * & YAGNI rationale — a single function, not a permission framework). Re-evaluates the
 * user's current store assignment live against the database on every call; never caches
 * scope at login (FR-019).
 */
export async function assertAccess(user: SessionUser, storeId: string): Promise<void> {
  const scope = await getScopedStoreIds(user);
  if (scope === "all") return;
  if (scope.includes(storeId)) return;
  throw new AccessDeniedError(`User ${user.id} does not have access to store ${storeId}`);
}

/**
 * Extends assertAccess with the Technician role's additional restriction: a Technician
 * sees tickets assigned to them, plus unassigned tickets in their store so they can pick
 * one up (owner decision, 2026-12) — never another technician's ticket. Every other role
 * passes through unchanged. Centralized here (with technicianCanSee for board queries) so
 * every ticket-scoped route enforces the same rule.
 */
export async function assertTicketAccess(
  user: SessionUser,
  ticket: { storeId: string; assignedTechnicianId: string | null },
): Promise<void> {
  await assertAccess(user, ticket.storeId);
  if (user.role === "technician" && ticket.assignedTechnicianId !== null && ticket.assignedTechnicianId !== user.id) {
    throw new AccessDeniedError(`Technician ${user.id} is not assigned to ticket in store ${ticket.storeId}`);
  }
}

/** Guards routes/screens restricted to the Super Admin role (e.g., user management, FR-011). */
export function requireSuperAdmin(user: SessionUser): void {
  if (user.role !== "super_admin") {
    throw new AccessDeniedError("This action requires the Super Admin role.");
  }
}

/** Guards routes/screens restricted to Admin and Super Admin (e.g., 007's maintenance console). */
export function requireAdminOrAbove(user: SessionUser): void {
  if (user.role !== "super_admin" && user.role !== "admin") {
    throw new AccessDeniedError("This action requires the Admin or Super Admin role.");
  }
}

/**
 * Reports (post-v1 product feedback): open to Service Managers as well as Admins and
 * Super Admins. Store scoping still applies on top — every report query goes through
 * getScopedStoreIds/assertAccess — so a Service Manager only ever sees their own
 * store(s). Technicians have no Reports access.
 */
export function requireReportsAccess(user: SessionUser): void {
  if (user.role !== "super_admin" && user.role !== "admin" && user.role !== "service_manager") {
    throw new AccessDeniedError("Reports require the Store Manager, Admin or Super Admin role.");
  }
}

/**
 * A Technician may only assign a ticket to themselves (when it is unassigned or already
 * theirs) or unassign themselves (owner decision, 2026-12). Returns an error code when the
 * requested change isn't allowed, or null when it is. Other roles are not limited here.
 */
export function technicianAssignmentError(
  user: SessionUser,
  currentTechnicianId: string | null,
  requestedTechnicianId: string | null,
): "self_assign_only" | null {
  if (user.role !== "technician") return null;
  if (requestedTechnicianId !== null && requestedTechnicianId !== user.id) return "self_assign_only";
  if (currentTechnicianId !== null && currentTechnicianId !== user.id) return "self_assign_only";
  return null;
}
