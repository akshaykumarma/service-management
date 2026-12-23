import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedSession } from "@/lib/auth/require-session";
import { requireSameOrigin } from "@/lib/auth/csrf";
import { loadAccessibleDemoTicket } from "@/lib/demo/route-helpers";
import { resendOtp } from "@/lib/delivery/otp";
import { enqueueDemoOtpSend } from "@/lib/demo/completion-otp";

/** Sends the customer a fresh completion code — once per attempt, after a 60-second wait. */
export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const csrfResponse = requireSameOrigin(request);
  if (csrfResponse) return csrfResponse;
  const sessionOrResponse = await requireAuthenticatedSession(request);
  if (sessionOrResponse instanceof NextResponse) return sessionOrResponse;

  const ticket = await loadAccessibleDemoTicket(sessionOrResponse.user, params.id);
  if (ticket instanceof NextResponse) return ticket;

  const result = await resendOtp(ticket.id, "demo");
  switch (result.result) {
    case "no_active_attempt":
    case "already_used":
      return NextResponse.json({ error: { code: "resend_already_used" } }, { status: 409 });
    case "cooldown":
      return NextResponse.json(
        { error: { code: "cooldown_active", retryAfterSeconds: result.retryAfterSeconds } },
        { status: 429 },
      );
    case "sent":
      await enqueueDemoOtpSend(ticket, result.code);
      return new NextResponse(null, { status: 202 });
  }
}
