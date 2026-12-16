"use client";

import { useState } from "react";
import { Breadcrumbs } from "@/components/breadcrumbs";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/password-reset/request", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const body = await res.json().catch(() => null);
      setMessage(
        res.ok && body?.message
          ? body.message
          : (body?.error?.message ?? "Something went wrong. Please try again in a moment."),
      );
    } catch {
      setMessage("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main>
      <Breadcrumbs items={[{ label: "Login", href: "/login" }, { label: "Forgot password" }]} />
      <h1>Forgot your password?</h1>
      <form onSubmit={handleSubmit} noValidate>
        <div>
          <label htmlFor="email" className="required">
            Email
          </label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <button type="submit" disabled={submitting}>
          Send reset link
        </button>
      </form>
      {message && <p role="status">{message}</p>}
      <p>
        <a href="/login">← Back to login</a>
      </p>
    </main>
  );
}
