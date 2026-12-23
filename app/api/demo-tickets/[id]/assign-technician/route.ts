import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedSession } from "@/lib/auth/require-session";
import { requireSameOrigin } from "@/lib/auth/csrf";
import { loadAccessibleDemoTicket } from "@/lib/demo/route-helpers";
import { assignDemoTechnician } from "@/lib/demo/assign";
import { technicianAssignmentError } from "@/lib/auth/rbac";

/** Assign/reassign/clear the technician (US3). A Technician may only take an unassigned ticket or drop their own. */
export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  const csrfResponse = requireSameOrigin(request);
  if (csrfResponse) return csrfResponse;
  const sessionOrResponse = await requireAuthenticatedSession(request);
  if (sessionOrResponse instanceof NextResponse) return sessionOrResponse;
  const caller = sessionOrResponse.user;

  const ticket = await loadAccessibleDemoTicket(caller, params.id);
  if (ticket instanceof NextResponse) return ticket;
  const { technicianId } = await request.json();
  if (technicianId !== null && technicianId !== undefined && typeof technicianId !== "string") {
    return NextResponse.json({ error: { code: "invalid_technician" } }, { status: 400 });
  }
  if (technicianAssignmentError(caller, ticket.assignedTechnicianId, technicianId || null)) {
    return NextResponse.json(
      {
        error: {
          code: "self_assign_only",
          message: "A Technician/Demonstrator can only assign an unassigned ticket to themselves, or unassign themselves.",
        },
      },
      { status: 403 },
    );
  }
  const result = await assignDemoTechnician(ticket, technicianId || null, caller.id);
  if ("error" in result) {
    return NextResponse.json({ error: { code: result.error } }, { status: result.error === "ticket_locked" ? 409 : 400 });
  }
  return NextResponse.json(result);
}
