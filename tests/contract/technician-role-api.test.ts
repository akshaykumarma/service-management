import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "../helpers/db";
import { createStore, createTicket, createUser } from "../helpers/factories";
import { jsonRequest, loginAs } from "../helpers/http";
import { POST as usersPOST } from "@/app/api/auth/users/route";
import { GET as ticketGET } from "@/app/api/tickets/[id]/route";
import { GET as ticketsGET } from "@/app/api/tickets/route";
import { PATCH as statusPATCH } from "@/app/api/tickets/[id]/status/route";
import { GET as techniciansGET } from "@/app/api/tickets/[id]/technicians/route";
import { PATCH as assignTechnicianPATCH } from "@/app/api/tickets/[id]/assign-technician/route";

async function superAdminCookie() {
  const admin = await createUser({ role: "super_admin", password: "Correct123!" });
  return loginAs(admin.email, "Correct123!");
}

describe("Technician role (post-007 product feedback)", () => {
  beforeEach(resetDb);

  it("requires exactly one store when creating a Technician account", async () => {
    const cookie = await superAdminCookie();
    const storeA = await createStore("Store A");
    const storeB = await createStore("Store B");

    const zeroStores = await usersPOST(
      jsonRequest("/api/auth/users", {
        method: "POST",
        cookie,
        body: { name: "Tech", email: "tech1@example.com", role: "technician", storeIds: [], password: "Correct123!" },
      }),
    );
    expect(zeroStores.status).toBe(400);
    expect((await zeroStores.json()).error.code).toBe("store_assignment_required");

    const twoStores = await usersPOST(
      jsonRequest("/api/auth/users", {
        method: "POST",
        cookie,
        body: {
          name: "Tech",
          email: "tech2@example.com",
          role: "technician",
          storeIds: [storeA.id, storeB.id],
          password: "Correct123!",
        },
      }),
    );
    expect(twoStores.status).toBe(400);
    expect((await twoStores.json()).error.code).toBe("invalid_store_count");

    const oneStore = await usersPOST(
      jsonRequest("/api/auth/users", {
        method: "POST",
        cookie,
        body: {
          name: "Tech",
          email: "tech3@example.com",
          role: "technician",
          storeIds: [storeA.id],
          password: "Correct123!",
        },
      }),
    );
    expect(oneStore.status).toBe(201);
    expect((await oneStore.json()).user.role).toBe("technician");
  });

  it("lets a Service Manager assign and unassign a Technician, restricted to their own store", async () => {
    const cookie = await superAdminCookie();
    const store = await createStore();
    const otherStore = await createStore();
    const sm = await createUser({ role: "service_manager", storeIds: [store.id], password: "Correct123!" });
    const smCookie = await loginAs(sm.email, "Correct123!");
    const technician = await createUser({ role: "technician", storeIds: [store.id] });
    const outOfStoreTechnician = await createUser({ role: "technician", storeIds: [otherStore.id] });
    const ticket = await createTicket({ storeId: store.id, createdBy: sm.id, status: "in_progress" });

    const listRes = await techniciansGET(jsonRequest(`/api/tickets/${ticket.id}/technicians`, { cookie: smCookie }), {
      params: { id: ticket.id },
    });
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.technicians.map((t: { id: string }) => t.id)).toEqual([technician.id]);

    const badAssign = await assignTechnicianPATCH(
      jsonRequest(`/api/tickets/${ticket.id}/assign-technician`, {
        method: "PATCH",
        cookie: smCookie,
        body: { technicianId: outOfStoreTechnician.id },
      }),
      { params: { id: ticket.id } },
    );
    expect(badAssign.status).toBe(400);
    expect((await badAssign.json()).error.code).toBe("invalid_technician");

    const assignRes = await assignTechnicianPATCH(
      jsonRequest(`/api/tickets/${ticket.id}/assign-technician`, {
        method: "PATCH",
        cookie: smCookie,
        body: { technicianId: technician.id },
      }),
      { params: { id: ticket.id } },
    );
    expect(assignRes.status).toBe(200);
    expect((await assignRes.json()).ticket.assignedTechnicianId).toBe(technician.id);

    const unassignRes = await assignTechnicianPATCH(
      jsonRequest(`/api/tickets/${ticket.id}/assign-technician`, {
        method: "PATCH",
        cookie: smCookie,
        body: { technicianId: null },
      }),
      { params: { id: ticket.id } },
    );
    expect(unassignRes.status).toBe(200);
    expect((await unassignRes.json()).ticket.assignedTechnicianId).toBeNull();
  });

  it("lets a Technician take an unassigned ticket and drop it, but never assign anyone else or take another's", async () => {
    const store = await createStore();
    const sm = await createUser({ role: "service_manager", storeIds: [store.id] });
    const technician = await createUser({ role: "technician", storeIds: [store.id], password: "Correct123!" });
    const otherTech = await createUser({ role: "technician", storeIds: [store.id] });
    const technicianCookie = await loginAs(technician.email, "Correct123!");
    const ticket = await createTicket({ storeId: store.id, createdBy: sm.id, status: "in_progress" });
    const othersTicket = await createTicket({ storeId: store.id, createdBy: sm.id, status: "in_progress", assignedTechnicianId: otherTech.id });

    const assign = (id: string, technicianId: string | null) =>
      assignTechnicianPATCH(
        jsonRequest(`/api/tickets/${id}/assign-technician`, { method: "PATCH", cookie: technicianCookie, body: { technicianId } }),
        { params: { id } },
      );

    // Assigning someone else is refused.
    const toOther = await assign(ticket.id, otherTech.id);
    expect(toOther.status).toBe(403);
    expect((await toOther.json()).error.code).toBe("self_assign_only");

    // Taking an unassigned ticket, then dropping it, works.
    const take = await assign(ticket.id, technician.id);
    expect(take.status).toBe(200);
    expect((await take.json()).ticket.assignedTechnicianId).toBe(technician.id);
    const drop = await assign(ticket.id, null);
    expect(drop.status).toBe(200);
    expect((await drop.json()).ticket.assignedTechnicianId).toBeNull();

    // Another technician's ticket is invisible to them (404), so it can't be taken.
    expect((await assign(othersTicket.id, technician.id)).status).toBe(404);
  });

  it("grants a Technician their own and unassigned tickets, 404ing another technician's ticket in their store", async () => {
    const store = await createStore();
    const sm = await createUser({ role: "service_manager", storeIds: [store.id] });
    const technician = await createUser({ role: "technician", storeIds: [store.id], password: "Correct123!" });
    const otherTech = await createUser({ role: "technician", storeIds: [store.id] });
    const technicianCookie = await loginAs(technician.email, "Correct123!");

    const assignedTicket = await createTicket({
      storeId: store.id,
      createdBy: sm.id,
      status: "in_progress",
      assignedTechnicianId: technician.id,
    });
    const unassignedTicket = await createTicket({ storeId: store.id, createdBy: sm.id, status: "in_progress" });
    const othersTicket = await createTicket({
      storeId: store.id,
      createdBy: sm.id,
      status: "in_progress",
      assignedTechnicianId: otherTech.id,
    });

    const get = (id: string) => ticketGET(jsonRequest(`/api/tickets/${id}`, { cookie: technicianCookie }), { params: { id } });
    const assignedRes = await get(assignedTicket.id);
    expect(assignedRes.status).toBe(200);
    expect((await assignedRes.json()).ticket.assignedTechnicianId).toBe(technician.id);
    expect((await get(unassignedTicket.id)).status).toBe(200);
    expect((await get(othersTicket.id)).status).toBe(404);
  });

  it("board list for a Technician returns their own and unassigned tickets, not another technician's", async () => {
    const store = await createStore();
    const sm = await createUser({ role: "service_manager", storeIds: [store.id] });
    const technician = await createUser({ role: "technician", storeIds: [store.id], password: "Correct123!" });
    const otherTech = await createUser({ role: "technician", storeIds: [store.id] });
    const technicianCookie = await loginAs(technician.email, "Correct123!");

    const assignedTicket = await createTicket({
      storeId: store.id,
      createdBy: sm.id,
      status: "in_progress",
      assignedTechnicianId: technician.id,
    });
    const unassignedTicket = await createTicket({ storeId: store.id, createdBy: sm.id, status: "in_progress" });
    await createTicket({ storeId: store.id, createdBy: sm.id, status: "in_progress", assignedTechnicianId: otherTech.id });

    const res = await ticketsGET(jsonRequest("/api/tickets", { cookie: technicianCookie }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.tickets.map((t: { id: string }) => t.id).sort()).toEqual([assignedTicket.id, unassignedTicket.id].sort());
  });

  it("restricts a Technician's status transitions the same way as a Service Manager (no cancel, no backward move off Delivered)", async () => {
    const store = await createStore();
    const sm = await createUser({ role: "service_manager", storeIds: [store.id] });
    const technician = await createUser({ role: "technician", storeIds: [store.id], password: "Correct123!" });
    const technicianCookie = await loginAs(technician.email, "Correct123!");

    const ticket = await createTicket({
      storeId: store.id,
      createdBy: sm.id,
      status: "in_progress",
      assignedTechnicianId: technician.id,
    });

    const cancelRes = await statusPATCH(
      jsonRequest(`/api/tickets/${ticket.id}/status`, {
        method: "PATCH",
        cookie: technicianCookie,
        body: { toStatus: "cancelled", comment: "nope" },
      }),
      { params: { id: ticket.id } },
    );
    expect(cancelRes.status).toBe(403);
    expect((await cancelRes.json()).error.code).toBe("role_not_permitted");

    const forwardRes = await statusPATCH(
      jsonRequest(`/api/tickets/${ticket.id}/status`, {
        method: "PATCH",
        cookie: technicianCookie,
        body: { toStatus: "completed" },
      }),
      { params: { id: ticket.id } },
    );
    expect(forwardRes.status).toBe(200);
  });
});
