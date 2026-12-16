import type { Metadata } from "next";
import { Breadcrumbs } from "@/components/breadcrumbs";

export const metadata: Metadata = {
  title: "Privacy policy — Shubha Sewing",
  description: "How Shubha Sewing uses customer information for machine service and demos.",
};

const CONTACT_PHONE = "+91 80 2226 3651";

// Public page (no login): Meta requires a privacy policy URL for the WhatsApp Business app.
export default function PrivacyPolicyPage() {
  return (
    <main className="legal-page">
      <img src="/logo.png" alt="Shubha Sewing" className="legal-page__logo" />
      <Breadcrumbs items={[{ label: "Shubha Sewing" }, { label: "Privacy policy" }]} />
      <h1>Privacy policy</h1>
      <p className="legal-page__meta">Effective 16 December 2026</p>

      <p>
        Shubha Sewing (&ldquo;we&rdquo;) services and demonstrates sewing machines at our stores. This policy explains what
        information we collect when you bring a machine for service or book a demo, how we use it, and the choices you
        have.
      </p>

      <h2>Information we collect</h2>
      <ul>
        <li>Your name, phone number and, if you give one, an alternate phone number.</li>
        <li>
          Details of your machine and request: model, serial number, invoice number, the problem you report, and the
          dates it was received and is expected to be ready.
        </li>
        <li>Service records: work done, parts and services used, bills and invoices.</li>
        <li>
          Delivery confirmation: when you collect your machine we send a one-time code to your WhatsApp. We store only a
          secure, irreversible form of that code, never the code itself.
        </li>
      </ul>

      <h2>How we use it</h2>
      <ul>
        <li>To service your machine or carry out your demo, and to hand it back to the right person.</li>
        <li>To contact you about your service or demo, including on WhatsApp.</li>
        <li>To keep a service history for your machine, prepare bills and invoices, and meet our tax and legal duties.</li>
      </ul>
      <p>We do not sell your information, and we do not use it for advertising.</p>

      <h2>WhatsApp messages</h2>
      <p>
        We send WhatsApp messages through the WhatsApp Business Platform provided by Meta. To deliver a message, your phone
        number and the message content are processed by Meta under WhatsApp&rsquo;s own terms and privacy policy. We only
        send messages about your own service or demo. If you don&rsquo;t want to receive them, call us at {CONTACT_PHONE}.
      </p>

      <h2>Who can see your information</h2>
      <p>
        Only our staff who handle your service or demo, and the service providers that run our systems for us (our
        hosting provider and Meta for WhatsApp). We may also share information when the law requires it.
      </p>

      <h2>Storage and security</h2>
      <p>
        Your information is stored on secured servers in India and accessed only over encrypted connections by staff with
        their own logins. We keep service records for as long as we need them for your machine&rsquo;s service history and
        as required by tax law.
      </p>

      <h2>Your choices</h2>
      <p>
        You can ask us to see, correct or delete the information we hold about you, except records we must keep by law.
        Call us at {CONTACT_PHONE} or speak to us at any of our stores.
      </p>

      <h2>Changes</h2>
      <p>If we change this policy, we will update this page and the date at the top.</p>

      <h2>Contact</h2>
      <p>Shubha Sewing · {CONTACT_PHONE}</p>
    </main>
  );
}
