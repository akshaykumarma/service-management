import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedSession } from "@/lib/auth/require-session";
import { requireSameOrigin } from "@/lib/auth/csrf";
import { requireAdminOrAbove, AccessDeniedError } from "@/lib/auth/rbac";
import { deleteStore, updateStore } from "@/lib/admin/stores";

export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  const csrfResponse = requireSameOrigin(request);
  if (csrfResponse) return csrfResponse;

  const sessionOrResponse = await requireAuthenticatedSession(request);
  if (sessionOrResponse instanceof NextResponse) return sessionOrResponse;

  try {
    requireAdminOrAbove(sessionOrResponse.user);
  } catch (err) {
    if (err instanceof AccessDeniedError) {
      return NextResponse.json({ error: { code: "forbidden", message: err.message } }, { status: 403 });
    }
    throw err;
  }

  const patch = await request.json();
  const result = await updateStore(params.id, patch);

  if ("error" in result) {
    const status =
      result.error === "not_found" ? 404 : result.error === "whatsapp_number_required_to_activate" ? 409 : 400;
    return NextResponse.json({ error: { code: result.error } }, { status });
  }

  return NextResponse.json({
    store: {
      id: result.store.id,
      name: result.store.name,
      storeCode: result.store.storeCode,
      address: result.store.address,
      primaryContact: result.store.primaryContact,
      phone: result.store.phone,
      whatsappNumber: result.store.whatsappNumber,
      taxRate: Number(result.store.taxRate),
      active: result.store.active,
    },
  });
}

/** Removes a store that has no tickets and no Service Managers/Technicians (lib/admin/stores.ts). */
export async function DELETE(request: NextRequest, { params }: { params: { id: string } }) {
  const csrfResponse = requireSameOrigin(request);
  if (csrfResponse) return csrfResponse;

  const sessionOrResponse = await requireAuthenticatedSession(request);
  if (sessionOrResponse instanceof NextResponse) return sessionOrResponse;

  try {
    requireAdminOrAbove(sessionOrResponse.user);
  } catch (err) {
    if (err instanceof AccessDeniedError) {
      return NextResponse.json({ error: { code: "forbidden", message: err.message } }, { status: 403 });
    }
    throw err;
  }

  const result = await deleteStore(params.id, sessionOrResponse.user.id);
  if ("error" in result) {
    const { error, ...details } = result;
    return NextResponse.json({ error: { code: error, ...details } }, { status: error === "not_found" ? 404 : 409 });
  }
  return new NextResponse(null, { status: 204 });
}
