import { config } from "dotenv";

config({ path: ".env.test" });

// The app sends only the OTP and "ready for pickup" by default (lib/whatsapp/enabled-messages.ts); the suite
// covers every message type, so turn them all on unless a test says otherwise.
process.env.WHATSAPP_MESSAGES ??= "all";
