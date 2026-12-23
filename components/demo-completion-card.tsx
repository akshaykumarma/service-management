"use client";

import { useCallback, useEffect, useState } from "react";

type AttemptState = "none" | "active" | "locked" | "verified";

const VERIFY_ERRORS: Record<string, string> = {
  incorrect_code: "That code is incorrect.",
  code_expired: "That code has expired. Resend a new one.",
  locked: "Entry is locked (3 incorrect attempts). An Admin or Super Admin must send a new code.",
  technician_required: "Choose who is giving the demo (Demoed by) first.",
  invalid_transition: "This demo can't be completed from its current status.",
};

/**
 * Completing a demo (owner decision, 2026-12): the customer gets a one-time code on
 * WhatsApp, and the demo is marked Completed once that code is entered here.
 */
export default function DemoCompletionCard({
  ticketId,
  customerPhone,
  canRestartLocked,
  onCompleted,
}: {
  ticketId: string;
  customerPhone: string;
  /** Admin / Super Admin: may send a fresh code after a lockout. */
  canRestartLocked: boolean;
  onCompleted: () => void | Promise<void>;
}) {
  const [state, setState] = useState<AttemptState | null>(null);
  const [resendUsed, setResendUsed] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);

  const refresh = useCallback(async () => {
    const res = await fetch(`/api/demo-tickets/${ticketId}/complete`);
    if (!res.ok) return;
    const body = await res.json();
    setState(body.state);
    setResendUsed(body.resendUsed);
  }, [ticketId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function post(path: string, body?: unknown) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/demo-tickets/${ticketId}/complete${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body ?? {}),
      });
      const json = res.status === 202 ? null : await res.json().catch(() => null);
      return { res, json };
    } finally {
      setBusy(false);
    }
  }

  async function sendCode() {
    const { res, json } = await post("");
    if (res.ok) {
      setMessage({ text: `Code sent to the customer's WhatsApp (${customerPhone}).`, ok: true });
    } else {
      setMessage({ text: VERIFY_ERRORS[json?.error?.code] ?? "Could not send the code.", ok: false });
    }
    await refresh();
  }

  async function resend() {
    const { res, json } = await post("/resend");
    if (res.ok) setMessage({ text: "A new code has been sent.", ok: true });
    else if (json?.error?.code === "cooldown_active")
      setMessage({ text: `Please wait ${json.error.retryAfterSeconds} seconds before resending.`, ok: false });
    else setMessage({ text: "The code can only be resent once.", ok: false });
    await refresh();
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    const { res, json } = await post("/verify", { code });
    if (res.ok) {
      setCode("");
      setMessage({ text: "Code verified. The demo is completed.", ok: true });
      await onCompleted();
      return;
    }
    const err = json?.error;
    setMessage({
      text:
        err?.code === "incorrect_code" && typeof err.attemptsRemaining === "number"
          ? `That code is incorrect. ${err.attemptsRemaining} attempt(s) left.`
          : VERIFY_ERRORS[err?.code] ?? "Could not verify the code.",
      ok: false,
    });
    await refresh();
  }

  if (state === null || state === "verified") return null;

  return (
    <section className="card" aria-labelledby="demo-complete-heading">
      <h2 id="demo-complete-heading">Complete demo</h2>
      {state === "none" && (
        <>
          <p className="muted">
            The customer confirms the demo with a one-time code sent to their WhatsApp ({customerPhone}).
          </p>
          <button type="submit" onClick={sendCode} disabled={busy}>
            Send completion code
          </button>
        </>
      )}

      {state === "active" && (
        <form onSubmit={verify} noValidate>
          <div>
            <label htmlFor="demoCompletionCode">Code from the customer</label>
            <input
              id="demoCompletionCode"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            />
          </div>
          <div className="article-actions">
            <button type="submit" disabled={busy || code.length !== 6}>
              Verify &amp; complete
            </button>
            {!resendUsed && (
              <button type="button" onClick={resend} disabled={busy}>
                Resend code
              </button>
            )}
          </div>
        </form>
      )}

      {state === "locked" && (
        <>
          <p role="alert" className="form-error">
            Entry is locked (3 incorrect attempts, or the code and its resend both expired).
            {canRestartLocked ? "" : " An Admin or Super Admin must send a new code."}
          </p>
          {canRestartLocked && (
            <button type="submit" onClick={sendCode} disabled={busy}>
              Send a new code
            </button>
          )}
        </>
      )}

      {message && <p role={message.ok ? "status" : "alert"}>{message.text}</p>}
    </section>
  );
}
