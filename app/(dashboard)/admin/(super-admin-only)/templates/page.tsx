"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface TemplateEditorState {
  approved: { body: string; metaTemplateName: string | null; updatedAt: string | null };
  pending: { body: string; updatedAt: string } | null;
  /** Whether the app currently sends this message at all (WHATSAPP_MESSAGES on the server). */
  sending?: boolean;
}

const TEMPLATE_TYPES = ["completion", "otp", "ticket_created", "demo_created", "demo_completed"] as const;
type TemplateType = (typeof TEMPLATE_TYPES)[number];

type TemplatesResponse = Record<TemplateType, TemplateEditorState>;

const LABELS: Record<TemplateType, string> = {
  ticket_created: "Ticket created notification",
  completion: "Completion notification",
  otp: "OTP delivery verification",
  demo_created: "Demo ticket created notification",
  demo_completed: "Demo completed notification",
};

const DESCRIPTIONS: Record<TemplateType, string> = {
  ticket_created: "Sent to the customer when a service ticket is created, with their ticket number.",
  completion: "Sent the first time a service ticket is moved to Completed: ready for pickup, with the total to pay.",
  otp: "Sent at delivery with the one-time code that confirms the pickup.",
  demo_created: "Sent to the customer when a demo ticket is created, with the ticket number and demo date.",
  demo_completed: "Sent the first time a demo is completed, with the demo service amount.",
};

/** The Meta template each message uses (docs/WHATSAPP-TEMPLATES.md). */
const META_NAMES: Record<TemplateType, string> = {
  ticket_created: "ticket_created",
  completion: "service_ready",
  otp: "delivery_otp",
  demo_created: "demo_booked",
  demo_completed: "demo_completed",
};

/** Placeholders that make sense for each message (all are accepted by the server). */
const PLACEHOLDERS: Record<TemplateType, string[]> = {
  ticket_created: [
    "customer_name",
    "store_name",
    "ticket_id",
    "received_date",
    "machine_model",
    "serial_number",
    "issue_description",
    "customer_phone",
    "alt_phone",
    "estimated_pickup_date",
    "store_phone",
  ],
  completion: ["customer_name", "machine_model", "ticket_id", "store_name", "bill_total", "store_phone"],
  otp: ["ticket_id", "otp_code"],
  demo_created: [
    "customer_name",
    "store_name",
    "ticket_id",
    "machine_model",
    "serial_number",
    "invoice_number",
    "demo_service",
    "demo_amount",
    "received_date",
    "demo_date",
    "customer_phone",
    "store_phone",
  ],
  demo_completed: [
    "customer_name",
    "ticket_id",
    "machine_model",
    "serial_number",
    "demo_service",
    "technician_name",
    "technician_phone",
    "demo_amount",
    "invoice_url",
    "store_name",
    "store_phone",
  ],
};

const emptyByType = <T,>(value: T) => Object.fromEntries(TEMPLATE_TYPES.map((t) => [t, value])) as Record<TemplateType, T>;

function formatWhen(iso: string | null | undefined) {
  if (!iso) return null;
  return new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
}

export default function TemplatesPage() {
  const [templates, setTemplates] = useState<TemplatesResponse | null>(null);
  const [drafts, setDrafts] = useState<Record<TemplateType, string>>(emptyByType(""));
  const [saveError, setSaveError] = useState<Record<TemplateType, string | null>>(emptyByType<string | null>(null));
  const [testPhone, setTestPhone] = useState<Record<TemplateType, string>>(emptyByType(""));
  const [preview, setPreview] = useState<Record<TemplateType, string | null>>(emptyByType<string | null>(null));
  const [saving, setSaving] = useState<TemplateType | null>(null);
  const textareas = useRef<Partial<Record<TemplateType, HTMLTextAreaElement | null>>>({});

  const load = useCallback(async () => {
    const res = await fetch("/api/templates");
    const body: TemplatesResponse = await res.json();
    setTemplates(body);
    setDrafts(
      Object.fromEntries(
        TEMPLATE_TYPES.map((type) => [type, body[type].pending?.body ?? body[type].approved.body]),
      ) as Record<TemplateType, string>,
    );
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function insertPlaceholder(type: TemplateType, token: string) {
    const el = textareas.current[type];
    const text = `{{${token}}}`;
    const current = drafts[type];
    const start = el?.selectionStart ?? current.length;
    const end = el?.selectionEnd ?? current.length;
    const next = current.slice(0, start) + text + current.slice(end);
    setDrafts((prev) => ({ ...prev, [type]: next }));
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(start + text.length, start + text.length);
    });
  }

  async function handleSave(type: TemplateType) {
    setSaveError((prev) => ({ ...prev, [type]: null }));
    setSaving(type);
    try {
      const res = await fetch(`/api/templates/${type}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ body: drafts[type] }),
      });
      if (res.ok) {
        await load();
        return;
      }
      const body = await res.json();
      setSaveError((prev) => ({
        ...prev,
        [type]:
          body.error.code === "unsupported_placeholder" ? `Unsupported placeholder: {{${body.error.token}}}` : "Could not save.",
      }));
    } finally {
      setSaving(null);
    }
  }

  async function handleTestSend(type: TemplateType, usePending: boolean) {
    const res = await fetch(`/api/templates/${type}/test-send`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ phone: testPhone[type], usePending }),
    });
    const body = await res.json();
    setPreview((prev) => ({ ...prev, [type]: body.renderedContent }));
  }

  if (!templates) {
    return (
      <main>
        <p>Loading…</p>
      </main>
    );
  }

  return (
    <main className="templates-page">
      <h1>Message templates</h1>
      <p className="templates-page__subtitle">The WhatsApp messages the app sends to customers.</p>

      <div className="templates-page__info" role="note">
        <strong>How wording works.</strong> Customers receive the matching template approved in Meta&apos;s WhatsApp
        Manager (its name is shown on each card). The wording here is the app&apos;s copy of it, recorded in each
        ticket&apos;s Activity. An edit stays <em>pending</em> until it is approved; until then the live wording keeps
        being used.
      </div>

      <div className="templates-grid">
        {TEMPLATE_TYPES.map((type) => {
          const state = templates[type];
          const edited = drafts[type] !== (state.pending?.body ?? state.approved.body);
          const updated = formatWhen(state.approved.updatedAt);
          return (
            <section key={type} aria-labelledby={`${type}-heading`} className="template-card">
              <header className="template-card__header">
                <div>
                  <h2 id={`${type}-heading`}>{LABELS[type]}</h2>
                  <p className="muted">{DESCRIPTIONS[type]}</p>
                </div>
                <div className="template-card__badges">
                  {state.sending !== undefined && (
                    <span className={state.sending ? "badge badge--on" : "badge badge--off"}>
                      {state.sending ? "Sending" : "Not sent"}
                    </span>
                  )}
                  {state.pending && <span className="badge badge--pending">Pending approval</span>}
                </div>
              </header>

              <p className="template-card__meta">
                Meta template <code>{META_NAMES[type]}</code>
                {updated ? ` · live wording updated ${updated}` : ""}
              </p>

              <div className="template-card__columns">
                <div>
                  <h3 className="template-card__label">Currently approved (live)</h3>
                  <div className="wa-bubble">{state.approved.body}</div>
                  {state.pending ? (
                    <p role="status" className="template-card__pending">
                      Pending Meta approval: &quot;{state.pending.body}&quot;
                    </p>
                  ) : (
                    <p className="muted template-card__none">No pending edit.</p>
                  )}
                </div>

                <div>
                  <label htmlFor={`${type}-body`} className="template-card__label">
                    Edit wording
                  </label>
                  <textarea
                    id={`${type}-body`}
                    rows={7}
                    ref={(el) => {
                      textareas.current[type] = el;
                    }}
                    value={drafts[type]}
                    onChange={(e) => setDrafts((prev) => ({ ...prev, [type]: e.target.value }))}
                  />
                  <div className="placeholder-chips" aria-label="Insert a placeholder">
                    {PLACEHOLDERS[type].map((token) => (
                      <button
                        key={token}
                        type="button"
                        className="placeholder-chip"
                        onClick={() => insertPlaceholder(type, token)}
                        title={`Insert {{${token}}}`}
                      >
                        {`{{${token}}}`}
                      </button>
                    ))}
                  </div>
                  {saveError[type] && (
                    <p role="alert" aria-live="assertive">
                      {saveError[type]}
                    </p>
                  )}
                  <button
                    type="submit"
                    className="template-card__submit"
                    onClick={() => handleSave(type)}
                    disabled={!edited || saving === type}
                  >
                    {saving === type ? "Submitting…" : "Submit for approval"}
                  </button>
                </div>
              </div>

              <div className="template-card__test">
                <div className="template-card__test-field">
                  <label htmlFor={`${type}-test-phone`}>Test-send phone number</label>
                  <input
                    id={`${type}-test-phone`}
                    inputMode="tel"
                    placeholder="+91 98450 11223"
                    value={testPhone[type]}
                    onChange={(e) => setTestPhone((prev) => ({ ...prev, [type]: e.target.value }))}
                  />
                </div>
                <div className="template-card__test-actions">
                  <button type="button" onClick={() => handleTestSend(type, true)} disabled={!testPhone[type]}>
                    Preview pending wording (no send)
                  </button>
                  <button type="button" onClick={() => handleTestSend(type, false)} disabled={!testPhone[type]}>
                    Send real test with approved wording
                  </button>
                </div>
              </div>
              {preview[type] && (
                <div aria-live="polite" className="template-card__preview">
                  Rendered:
                  <div className="wa-bubble">{preview[type]}</div>
                </div>
              )}
            </section>
          );
        })}
      </div>
    </main>
  );
}
