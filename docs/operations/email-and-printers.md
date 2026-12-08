# Email login codes and receipt printers

## Email (Resend, the backup provider)

The first-choice provider is Brevo, which needs no domain: see [email.md](email.md).

Login codes and password-reset codes are sent with [Resend](https://resend.com) (free tier: 3,000 emails a month, 100 a day).

**Current setup (testing):** `EMAIL_FROM="MamaCare <onboarding@resend.dev>"`, `EMAIL_REPLY_TO=waseemzahid190@gmail.com`. Resend does not allow sending *from* a Gmail address (gmail.com cannot be verified), and `onboarding@resend.dev` only delivers to the Resend account owner (the super admin address). To email Clinic Admins and staff, verify a domain you own (steps below) and change `EMAIL_FROM` to an address on it; replies can still go to Gmail through `EMAIL_REPLY_TO`.

1. Create a Resend account with the founder's email.
2. **Domains → Add domain** (for example `mail.mamacare.pk`). Add the DNS records Resend shows (SPF, DKIM) at the domain registrar and wait until it says *Verified*. Until a domain is verified, Resend only delivers to the account owner's own address.
3. **API keys → Create** with "Sending access" only.
4. In Vercel → Project → Settings → Environment Variables (**Production**):
   - `RESEND_API_KEY` = the key (never paste it into chat or a commit)
   - `EMAIL_FROM` = `MamaCare PK <login@mail.mamacare.pk>`
   - `LOGIN_CODE_SECRET` = 48 random characters (`openssl rand -base64 48`). Changing it makes codes already sent stop working, nothing else.
   - optional: `LOGIN_CODE_TTL_MINUTES` (5–10), `LOGIN_CODE_FOR_ALL_ROLES` (`true`), `ALLOW_TRUSTED_DEVICES` (`true`)
5. Redeploy. Sign in once and check the code arrives (look in spam the first time and mark it "not spam").

Test accounts end in `.test`. Their mail is never delivered to them; it is kept in the `dev_mail_outbox` table for the automated tests. On the test project, set `DEV_MAIL_FORWARD_TO` (now the Resend account owner, waseemzahid64@gmail.com) to also get a copy of every test-account code in that inbox; the subject names the account, e.g. `[admin.a@mamacare.test] Your login code`. Never set it on the production project.

Without `RESEND_API_KEY` in production, sign-in for real addresses fails with "We could not send the email". The super admin can still get in with `npm run recover:admin -- <email>` from the founder's computer.

## Receipt printers (ESC/POS)

Payment receipts, dispensary receipts and invoices have three print options above the A4 page:

| Button | Use it when |
|---|---|
| **Thermal (serial / Bluetooth)** | The printer shows up as a COM port (most USB thermal printers with a USB-serial chip, and Bluetooth printers paired with the computer). Uses Web Serial at 9600 baud. |
| **Thermal (USB)** | The printer is connected by USB and Windows has no driver claiming it. Uses WebUSB. |
| **Browser print (narrow)** | The printer is installed as a normal Windows printer. Opens the print dialog with an 80 mm page. |

- Works in **Chrome or Edge on a computer** (Web Serial and WebUSB are not in Firefox, Safari or phones). The browser asks once which printer to use.
- Choose **80 mm** (48 characters) or **58 mm** (32 characters) paper; the choice is remembered on that computer.
- Thermal printers print English letters and numbers only; Urdu names show as `?`. Use the A4 page for Urdu.
- Receipts include a QR code with the receipt number for reprinting and lookup.
