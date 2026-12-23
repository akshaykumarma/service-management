ALTER TABLE "otp_verifications" ADD COLUMN "resend_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
UPDATE "otp_verifications" SET "resend_count" = 1 WHERE "resend_used" = true;
