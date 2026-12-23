import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedSession } from "@/lib/auth/require-session";
import { requireSameOrigin } from "@/lib/auth/csrf";
import { loadAccessibleDemoTicket } from "@/lib/demo/route-helpers";
import { checkDemoTransition } from "@/lib/demo/status-transitions";
import { issueOtp, otpAttemptState } from "@/lib/delivery/otp";
import { enqueueDemoOtpSend } from "@/lib/demo/completion-otp";

/** Where this demo's completion code stands: none sent yet, waiting, locked, or verified. */
export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  const sessionOrResponse = await requireAuthenticatedSession(request);
  if (sessionOrResponse instanceof NextResponse) return sessionOrResponse;
  const ticket = await loadAccessibleDemoTicket(sessionOrResponse.user, params.id);
  if (ticket instanceof NextResponse) return ticket;
  const attempt = await otpAttemptState(ticket.id, "demo");
  return NextResponse.json({ state: attempt.state, resendUsed: attempt.resendUsed, issuedAt: attempt.issuedAt });
}

/**
 * Starts completing a demo (owner decision, 2026-12): sends the customer a one-time code
 * on WhatsApp. The demo is marked Completed only once that code is entered
 * (complete/verify). After a lockout (3 wrong codes, or the code and its resend expired)
 * only an Admin/Super Admin can send a fresh code.
 */
export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const csrfResponse = requireSameOrigin(request);
  if (csrfResponse) return csrfResponse;
  const sessionOrResponse = await requireAuthenticatedSession(request);
  if (sessionOrResponse instanceof NextResponse) return sessionOrResponse;
  const caller = sessionOrResponse.user;

  const ticket = await loadAccessibleDemoTicket(caller, params.id);
  if (ticket instanceof NextResponse) return ticket;

  const error = checkDemoTransition({
    role: caller.role,
    fromStatus: ticket.status,
    toStatus: "completed",
    comment: null,
    hasTechnician: Boolean(ticket.assignedTechnicianId),
    viaOtp: true,
  });
  if (error) return NextResponse.json({ error: { code: error } }, { status: 400 });

  const attempt = await otpAttemptState(ticket.id, "demo");
  if (attempt.state === "active") {
    return NextResponse.json({ error: { code: "attempt_already_active" } }, { status: 409 });
  }
  if (attempt.state === "locked" && caller.role !== "admin" && caller.role !== "super_admin") {
    return NextResponse.json({ error: { code: "locked" } }, { status: 423 });
  }

  const { code } = await issueOtp(ticket.id, "demo");
  await enqueueDemoOtpSend(ticket, code);
  return new NextResponse(null, { status: 202 });
}
