import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { stores } from "@/lib/db/schema";
import { requireAuthenticatedSession } from "@/lib/auth/require-session";
import { requireSameOrigin } from "@/lib/auth/csrf";
import { assertAccess, AccessDeniedError } from "@/lib/auth/rbac";
import { createDemoTicket } from "@/lib/demo/create";
import { lookupDemoHistory } from "@/lib/demo/history";
import { triggerDemoCreatedNotification } from "@/lib/notifications/send-demo-customer";
import { demoBoardCards, queryScopedDemoTickets } from "@/lib/demo/query";
import type { DemoStatus } from "@/lib/demo/status-transitions";
import { assignDemoTechnician } from "@/lib/demo/assign";

/** The Demo Board's data (contracts/demo-tickets-api.md): same filters as GET /api/tickets. */
export async function GET(request: NextRequest) {
  const sessionOrResponse = await requireAuthenticatedSession(request);
  if (sessionOrResponse instanceof NextResponse) return sessionOrResponse;
  const caller = sessionOrResponse.user;

  const params = request.nextUrl.searchParams;
  const storeIds = params.getAll("storeId");
  const statuses = params.getAll("status") as DemoStatus[];
  const rows = await queryScopedDemoTickets(caller, {
    storeIds: storeIds.length ? storeIds : undefined,
    statuses: statuses.length ? statuses : undefined,
    dateFrom: params.get("dateFrom") ?? undefined,
    dateTo: params.get("dateTo") ?? undefined,
    ticketId: params.get("ticketId") ?? undefined,
    customerName: params.get("customerName") ?? undefined,
    customerPhone: params.get("customerPhone") ?? undefined,
    machineModel: params.get("machineModel") ?? undefined,
    technicianId: params.get("technicianId") ?? undefined,
    includeCancelled: params.get("includeCancelled") === "true",
  });
  return NextResponse.json({ tickets: await demoBoardCards(rows) });
}

const CREATE_ERROR_STATUS: Record<string, number> = { store_inactive: 409 };

export async function POST(request: NextRequest) {
  const csrfResponse = requireSameOrigin(request);
  if (csrfResponse) return csrfResponse;
  const sessionOrResponse = await requireAuthenticatedSession(request);
  if (sessionOrResponse instanceof NextResponse) return sessionOrResponse;
  const caller = sessionOrResponse.user;

  const payload = await request.json();
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: { code: "invalid_body" } }, { status: 400 });
  }
  if (typeof payload.storeId === "string" && payload.storeId) {
    try {
      await assertAccess(caller, payload.storeId);
    } catch (err) {
      if (err instanceof AccessDeniedError) {
        return NextResponse.json({ error: { code: "forbidden", message: err.message } }, { status: 403 });
      }
      throw err;
    }
  }

  const created = await createDemoTicket(payload, caller.id);
  if ("error" in created) {
    return NextResponse.json({ error: created.error }, { status: CREATE_ERROR_STATUS[created.error.code] ?? 400 });
  }
  let result = created;
  // A demo ticket a Technician/Demonstrator creates is theirs straight away (owner
  // decision, 2026-12): assigned to them, New → Assigned, with the usual history and audit.
  if (caller.role === "technician") {
    const assigned = await assignDemoTechnician(created.ticket, caller.id, caller.id);
    if ("ticket" in assigned) result = { ...created, ticket: assigned.ticket };
  }

  // The ticket is saved; a problem queueing the customer's WhatsApp mustn't fail the request.
  try {
    await triggerDemoCreatedNotification(result.ticket);
  } catch (err) {
    console.error("Could not queue the demo-created WhatsApp message", err);
  }

  const history = await lookupDemoHistory(caller, {
    machineModel: result.ticket.machineModel,
    serialNumber: result.ticket.serialNumber,
    invoiceNumber: result.ticket.invoiceNumber,
    excludeId: result.ticket.id,
  });
  const { ticket } = result;
  const [store] = await db.select({ name: stores.name }).from(stores).where(eq(stores.id, ticket.storeId)).limit(1);
  return NextResponse.json(
    {
      ticket: {
        id: ticket.id,
        ticketNumber: ticket.ticketNumber,
        status: ticket.status,
        createdAt: ticket.createdAt,
        // Everything saved, so the "ticket created" screen can show it in full.
        storeName: store?.name ?? null,
        customerName: ticket.customerName,
        customerPhone: ticket.customerPhone,
        machineModel: ticket.machineModel,
        serialNumber: ticket.serialNumber,
        invoiceNumber: ticket.invoiceNumber,
        demoServiceName: ticket.demoServiceName,
        demoServicePrice: ticket.demoServicePrice,
        demoDate: ticket.demoDate,
      },
      history,
    },
    { status: 201 },
  );
}
