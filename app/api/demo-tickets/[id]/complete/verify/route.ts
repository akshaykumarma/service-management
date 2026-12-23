import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedSession } from "@/lib/auth/require-session";
import { requireSameOrigin } from "@/lib/auth/csrf";
import { loadAccessibleDemoTicket } from "@/lib/demo/route-helpers";
import { applyDemoStatusTransition, checkDemoTransition } from "@/lib/demo/status-transitions";
import { verifyOtp } from "@/lib/delivery/otp";

/** Checks the customer's completion code; a correct one marks the demo Completed. */
export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const csrfResponse = requireSameOrigin(request);
  if (csrfResponse) return csrfResponse;
  const sessionOrResponse = await requireAuthenticatedSession(request);
  if (sessionOrResponse instanceof NextResponse) return sessionOrResponse;
  const caller = sessionOrResponse.user;

  const ticket = await loadAccessibleDemoTicket(caller, params.id);
  if (ticket instanceof NextResponse) return ticket;

  const transitionError = checkDemoTransition({
    role: caller.role,
    fromStatus: ticket.status,
    toStatus: "completed",
    comment: null,
    hasTechnician: Boolean(ticket.assignedTechnicianId),
    viaOtp: true,
  });
  if (transitionError) return NextResponse.json({ error: { code: transitionError } }, { status: 400 });

  const { code } = await request.json();
  if (typeof code !== "string" || !code.trim()) {
    return NextResponse.json({ error: { code: "incorrect_code" } }, { status: 400 });
  }
  const result = await verifyOtp(ticket.id, code.trim(), caller.id, "demo");

  switch (result.result) {
    case "locked":
      return NextResponse.json({ error: { code: "locked" } }, { status: 423 });
    case "expired":
      return NextResponse.json({ error: { code: "code_expired" } }, { status: 400 });
    case "incorrect":
      return NextResponse.json(
        { error: { code: "incorrect_code", attemptsRemaining: result.attemptsRemaining } },
        { status: 400 },
      );
    case "verified": {
      const updated = await applyDemoStatusTransition({
        ticket,
        toStatus: "completed",
        comment: "Customer confirmed with the completion code",
        actorId: caller.id,
      });
      return NextResponse.json({ ticket: updated, verifiedAt: result.verifiedAt });
    }
  }
}
