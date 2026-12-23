"use client";

import { useState } from "react";

/**
 * What a Technician/Demonstrator sees in a ticket's assignment card: they can take an
 * unassigned ticket or drop their own (owner decision, 2026-12), never assign anyone else.
 */
export default function SelfAssignControl({
  endpoint,
  assignedTechnicianId,
  assignedTechnicianName,
  userId,
  onChanged,
}: {
  /** PATCH endpoint, e.g. /api/tickets/<id>/assign-technician */
  endpoint: string;
  assignedTechnicianId: string | null;
  assignedTechnicianName: string | null;
  userId: string;
  onChanged: () => void | Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mine = assignedTechnicianId === userId;

  async function setAssignment(technicianId: string | null) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(endpoint, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ technicianId }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setError(
          body?.error?.code === "self_assign_only"
            ? "This ticket was just taken by someone else."
            : "Could not update the assignment.",
        );
        return;
      }
      await onChanged();
    } finally {
      setBusy(false);
    }
  }

  if (assignedTechnicianId && !mine) return <p>{assignedTechnicianName ?? "Assigned"}</p>;

  return (
    <div className="self-assign">
      <p>{mine ? "Assigned to you" : "Unassigned"}</p>
      <button type="button" onClick={() => setAssignment(mine ? null : userId)} disabled={busy}>
        {mine ? "Unassign me" : "Assign to me"}
      </button>
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
    </div>
  );
}
