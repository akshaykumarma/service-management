import type { demoTickets } from "@/lib/db/schema";
import { renderTemplate, getApprovedTemplateBody } from "@/lib/whatsapp/templates";
import { getBoss } from "@/lib/jobs/boss";
import { SEND_WHATSAPP_MESSAGE_QUEUE, type SendWhatsAppMessageJobData } from "@/jobs/send-whatsapp-message";

/**
 * Sends a demo ticket's completion code to the customer (owner decision, 2026-12): the
 * same WhatsApp "otp" message (Meta template delivery_otp) as a service delivery, logged
 * against the demo ticket. The stored copy is redacted, like every OTP send.
 */
export async function enqueueDemoOtpSend(ticket: typeof demoTickets.$inferSelect, code: string): Promise<void> {
  const boss = await getBoss();
  const approvedBody = await getApprovedTemplateBody("otp");
  const jobData: SendWhatsAppMessageJobData = {
    ticketId: null,
    demoTicketId: ticket.id,
    type: "otp",
    recipientPhone: ticket.customerPhone,
    templateParams: { ticket_id: ticket.ticketNumber, otp_code: code },
    storedContent: renderTemplate(approvedBody, { ticket_id: ticket.ticketNumber, otp_code: "REDACTED" }),
  };
  await boss.send(SEND_WHATSAPP_MESSAGE_QUEUE, jobData);
}
