ALTER TABLE "otp_verifications" ALTER COLUMN "ticket_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "otp_verifications" ADD COLUMN "demo_ticket_id" uuid;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "otp_verifications" ADD CONSTRAINT "otp_verifications_demo_ticket_id_demo_tickets_id_fk" FOREIGN KEY ("demo_ticket_id") REFERENCES "public"."demo_tickets"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
ALTER TABLE "otp_verifications" ADD CONSTRAINT "otp_verifications_one_subject" CHECK (("ticket_id" IS NULL) <> ("demo_ticket_id" IS NULL));--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "otp_verifications_demo_ticket_id_idx" ON "otp_verifications" ("demo_ticket_id");
