import { describe, expect, it } from "vitest";
import { checkDemoTransition, type DemoStatus } from "@/lib/demo/status-transitions";
import type { StaffRole } from "@/lib/tickets/status-transitions";

const check = (
  fromStatus: DemoStatus,
  toStatus: DemoStatus,
  opts: { role?: StaffRole; comment?: string | null; hasTechnician?: boolean; viaOtp?: boolean } = {},
) =>
  checkDemoTransition({
    role: opts.role ?? "service_manager",
    fromStatus,
    toStatus,
    comment: opts.comment ?? null,
    hasTechnician: opts.hasTechnician ?? true,
    viaOtp: opts.viaOtp,
  });

describe("demo ticket state machine (specs/008-demo-board/data-model.md)", () => {
  it("allows one-step forward moves without a comment", () => {
    expect(check("assigned", "in_progress")).toBeNull();
    expect(check("in_progress", "completed", { viaOtp: true })).toBeNull();
  });

  it("completes a demo only with the customer's code, except an Admin/Super Admin with a comment", () => {
    for (const role of ["service_manager", "technician"] as const) {
      expect(check("in_progress", "completed", { role })).toBe("otp_required");
      expect(check("in_progress", "completed", { role, comment: "no WhatsApp" })).toBe("otp_required");
      expect(check("in_progress", "completed", { role, viaOtp: true })).toBeNull();
    }
    for (const role of ["admin", "super_admin"] as const) {
      expect(check("in_progress", "completed", { role })).toBe("comment_required");
      expect(check("in_progress", "completed", { role, comment: "Customer has no WhatsApp" })).toBeNull();
    }
  });

  it("reaches Assigned only with a technician, and never moves to New by status", () => {
    expect(check("new", "assigned", { hasTechnician: false })).toBe("technician_required");
    expect(check("in_progress", "assigned", { comment: "redo", hasTechnician: false })).toBe("technician_required");
    expect(check("assigned", "new", { comment: "x" })).toBe("invalid_transition");
  });

  it("lets an assigned demo jump forward (e.g. Assigned → Completed), but not without a technician", () => {
    expect(check("assigned", "completed", { viaOtp: true })).toBeNull();
    expect(check("new", "completed", { hasTechnician: false })).toBe("technician_required");
    expect(check("new", "in_progress", { hasTechnician: false })).toBe("technician_required");
  });

  it("requires a comment to move backward", () => {
    expect(check("completed", "in_progress")).toBe("comment_required");
    expect(check("completed", "in_progress", { comment: "Customer asked again" })).toBeNull();
    expect(check("in_progress", "assigned", { comment: "Rescheduled" })).toBeNull();
  });

  it("lets only Admin/Super Admin cancel, with a comment, before completion; Cancelled is terminal", () => {
    expect(check("new", "cancelled", { role: "service_manager", comment: "x" })).toBe("role_not_permitted");
    expect(check("assigned", "cancelled", { role: "technician", comment: "x" })).toBe("role_not_permitted");
    expect(check("new", "cancelled", { role: "admin" })).toBe("comment_required");
    expect(check("in_progress", "cancelled", { role: "admin", comment: "Customer withdrew" })).toBeNull();
    expect(check("completed", "cancelled", { role: "super_admin", comment: "x" })).toBe("invalid_transition");
    expect(check("cancelled", "new", { role: "super_admin", comment: "x" })).toBe("invalid_transition");
  });

  it("rejects no-op and unknown statuses", () => {
    expect(check("assigned", "assigned")).toBe("invalid_transition");
    expect(check("assigned", "delivered" as DemoStatus)).toBe("invalid_transition");
  });
});
