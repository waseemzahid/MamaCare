# Email

MamaCare sends login codes, password reset codes, staff and owner invites, and "password changed" notices. All sending is in `lib/email.ts` (server only).

## Providers

| Provider | Needs | Notes |
|---|---|---|
| Brevo (first choice) | `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, optional `BREVO_SENDER_NAME` | Free: 300 a day. No domain needed: verify one sender address. A Gmail sender is replaced by a Brevo address, so some mail may land in spam. |
| Resend (backup) | `RESEND_API_KEY`, `EMAIL_FROM` | Needs a verified domain. `onboarding@resend.dev` only delivers to the Resend account owner. |

If Brevo refuses a message, Resend is tried. `EMAIL_REPLY_TO` is optional.

## Set up Brevo

1. Create a free account at brevo.com.
2. Senders, Domains: add the address you want to send from and confirm the email Brevo sends you.
3. SMTP & API, API keys: create a key.
4. Vercel, Settings, Environment Variables (Production): add `BREVO_API_KEY` and `BREVO_SENDER_EMAIL`, then redeploy.
5. Sign in as Super Admin, open Email, press "Send me a test email".

Brevo may block API calls from unknown IP addresses (Security, Authorised IPs). Vercel's addresses change, so keep that block off for this key.

When you own a domain, verify it in Brevo or Resend and send from it: delivery is much better.

## Delivery log

Super Admin, Email shows the last 100 messages. "Sent" means the provider accepted it. `email_log` keeps the type, a masked address, the provider and the error code; never the content.
