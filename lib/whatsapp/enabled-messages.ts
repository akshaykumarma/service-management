import type { SendWhatsAppMessageJobData } from "@/jobs/send-whatsapp-message";

export type WhatsAppMessageType = SendWhatsAppMessageJobData["type"];

/**
 * Which WhatsApp messages the app sends. Every Meta message is charged, so by default
 * only two go out (owner decisions, 2026-12): "ready for pickup" with the bill total when
 * a ticket first reaches Completed, and the delivery OTP. Set WHATSAPP_MESSAGES to a
 * comma-separated list of types to change that, or "all" for every message:
 *   ticket_created, completion, otp, invoice, demo_created, demo_completed, demo_assignment
 * A disabled message is simply not sent (and so not logged in a ticket's Activity).
 * The OTP is always sent: without it a ticket could never be marked Delivered.
 */
export const DEFAULT_MESSAGES = "otp,completion";

export function isWhatsAppMessageEnabled(type: WhatsAppMessageType): boolean {
  if (type === "otp") return true;
  const setting = (process.env.WHATSAPP_MESSAGES ?? DEFAULT_MESSAGES).trim().toLowerCase();
  if (setting === "all") return true;
  return setting
    .split(",")
    .map((t) => t.trim())
    .includes(type);
}
