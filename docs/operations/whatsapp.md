# WhatsApp (Meta Cloud API or WasenderAPI) and danger alerts (Weeks 13-14)

## What works now

- **Patient messages:** patients write to the clinic's WhatsApp Business number. The message appears in **WhatsApp** in the staff app for the Clinic Admin, doctor, receptionist, nurse and assistant.
- **Danger signs first:** fixed keyword rules in Urdu, Roman Urdu, Punjabi and English check every message before anything else (`lib/danger.ts`). No AI is involved.
  - **Red** (for example bleeding, fits, water leaking, baby moving less, severe headache, blurred vision, high fever, severe abdominal pain): an alert opens. The patient is told at once to go to hospital or call the clinic, and staff with an alert number get a WhatsApp alert. Every staff screen shows a red bar until someone marks the alert **handled** with a note.
  - **Orange** (for example a headache, fever or abdominal pain without "severe"): an alert opens for staff to check, and the patient gets a "we have told the team" reply.
  - **Other messages** get a fixed automatic acknowledgement with emergency advice, at most once every 12 hours per number.
- **Staff replies:** staff can reply within 24 hours of the patient's last message, which is WhatsApp's rule. After that the app asks them to call.
- **Reminders:** every day at 9:00 AM Pakistan time, pending reminders go out through the API, but only to patients who agreed (the tick box on the patient form). A patient can send **STOP** to turn reminders off and **START** to turn them back on. Everyone else stays on the free "Send on WhatsApp" button.
- **Super Admin:** each clinic page has a **WhatsApp** box with the provider switch (Meta or WasenderAPI), the connection and this month's counts. The **WhatsApp usage** page shows messages sent per clinic against the plan's bundle, and the extra charge. The Super Admin sees counts only, never message text.

## Safety switches

| Setting | Effect |
|---|---|
| No `WHATSAPP_ACCESS_TOKEN` (Meta) or no saved keys (WasenderAPI) | Nothing is sent. Messages are saved with status "not connected". |
| `WASENDER_ENABLED` not `true` | WasenderAPI is off: the Super Admin cannot choose it, and Wasender clinics neither send nor receive. |
| `WHATSAPP_SEND_ALLOWLIST` | Only these numbers receive messages. Others are saved as "test mode". |
| `WHATSAPP_SEND_TO_ALL=true` | Everyone can receive messages. Set this only on the paid production project with real, opted-in patients. |

The test project holds fake phone numbers that may belong to real strangers. Never set `WHATSAPP_SEND_TO_ALL` there.

## Try it without Meta (test project)

1. The test clinics are already "connected" with fake numbers (Clinic A `100000000000001`, Clinic B `100000000000002`).
2. Send a fake patient message, signed the way Meta signs it:
   ```
   npm run wa:simulate -- --url https://mamacare-pk.vercel.app --to A --text "khoon aa raha hai"
   ```
3. Sign in as doctor.a or reception.a. You will see the red bar, the alert under **Alerts**, and the chat under **WhatsApp**.

## Connect a real number (when ready)

1. **Meta Business verification** for MamaCare in business.facebook.com (business documents; this takes days).
2. In developers.facebook.com, create an app of type **Business** and add **WhatsApp**.
3. Add each clinic's number under WhatsApp Manager → Phone numbers. Copy its **Phone number ID** into the clinic's page in the Super Admin panel.
4. **Webhook:** set the callback URL to `https://<your-domain>/api/whatsapp/webhook`, the verify token to the value of `WHATSAPP_VERIFY_TOKEN`, and subscribe to the **messages** field.
5. **Access token:** create a System User with a permanent token that has `whatsapp_business_messaging`, and put it in `WHATSAPP_ACCESS_TOKEN` (Vercel environment variables). Put the App secret in `WHATSAPP_APP_SECRET`.
6. **Templates:** submit these templates in WhatsApp Manager (category Utility):
   - `mamacare_reminder`: body `{{1}}`
   - `mamacare_staff_alert`: body `MamaCare danger alert: {{1}} reported {{2}}. Please call her now. ({{3}})`
   - `mamacare_delivery_update` (Week 19): body `Delivery update: {{1}}`. Sent only to family members the mother allowed to receive delivery updates, and who agreed to WhatsApp messages. The text is one of five fixed updates (`stageMessage` in `lib/postnatal.ts`), never medical details.
7. Test with your own number in `WHATSAPP_SEND_ALLOWLIST` first.

**Cost:** Meta charges about USD 0.015 per message sent in Pakistan. Messages received from patients are free. Set each clinic's monthly bundle and extra price on its clinic page.

## Provider switch: Meta or WasenderAPI (per clinic)

The Super Admin picks the provider on each clinic page (**WhatsApp** box). Everything after a message arrives is the same for both: danger rules, alerts, the inbox, replies, STOP/START, reminders and clinic separation.

| | Meta Cloud API | WasenderAPI |
|---|---|---|
| Kind | Official WhatsApp Business Platform | **Unofficial.** Links a normal WhatsApp number like WhatsApp Web (QR scan) |
| Setup | Business verification, templates | Scan a QR code; a few minutes |
| Risk | None from WhatsApp | **WhatsApp can ban the number at any time.** Against WhatsApp's terms; the Design Document says to use only the official API |
| Cost | About USD 0.015 per message sent | About USD 6 per month per number (WasenderAPI plan) |
| Use for | Production | **Testing and the pilot only, with legal sign-off before any real patient** |

**WasenderAPI before real patients:** get written legal sign-off, tell the clinic about the ban risk, keep the clinic's normal phone line as the emergency fallback, and plan the move to Meta.

### Connect a clinic through WasenderAPI

1. The server needs `WASENDER_ENABLED=true` and `WA_SECRETS_KEY` (32 random bytes, base64). Keep `WA_SECRETS_KEY` safe: if it is lost, the saved keys must be pasted again.
2. In wasenderapi.com, create a session for the clinic's number and scan the QR code with that phone.
3. In the session settings: generate a **Webhook Secret**, set the **Webhook URL** to the one shown on the clinic page (`https://<domain>/api/whatsapp/wasender/<clinic id>`), and turn on **messages.received** and **messages.update**.
4. On the clinic page choose **WasenderAPI**, then paste the session's **API key** and the **Webhook secret**. Both are encrypted before storage (table `clinic_wa_secrets`, which no signed-in user can read, not even the Super Admin) and are never shown again.
5. Test with your own number in `WHATSAPP_SEND_ALLOWLIST` first.

How it stays separate: each clinic has its own webhook URL and its own secret. A webhook is accepted only if the secret matches that clinic's saved secret, and the message goes into that clinic only. A clinic on WasenderAPI ignores Meta webhooks, and the reverse.

Limits to know:
- WasenderAPI has no templates. Reminders and staff alerts go as plain text (`templateText` in `lib/wa/texts.ts`).
- Paid plans with "account protection" allow 1 message every 5 seconds per number, so a big reminder day can partly fail. Failed reminders are not retried; staff still have the free "Send on WhatsApp" button.
- Delivery ticks: the docs do not say whether the id in `messages.update` matches the id returned on send. Check this with the first real session.

Try it on the test project (fake data):
```
npm run wa:simulate -- --provider wasender --url https://mamacare-pk.vercel.app --to B --secret "<the webhook secret you saved>" --text "pani nikal raha hai"
```
