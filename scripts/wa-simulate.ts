/**
 * Test tool: sends a FAKE incoming WhatsApp message to the webhook, signed
 * exactly like Meta signs it, so the inbox, danger alerts and replies can be
 * tried before Meta Business verification. Test project only.
 *
 *   npm run wa:simulate -- --to A --from 03000000001 --text "khoon aa raha hai"
 *   npm run wa:simulate -- --url https://mamacare-pk.vercel.app --to B --text "appointment kab hai?"
 *
 * --to     A or B (the test clinics) or a Meta phone_number_id
 * --from   the patient's mobile (default 03000000001, Test Mother A)
 * --url    the app (default http://localhost:3000)
 * Needs WHATSAPP_APP_SECRET (same value as the app) in .env.local.
 *
 * WasenderAPI clinics (provider switch on the super admin's clinic page):
 *   npm run wa:simulate -- --provider wasender --to B --secret "<webhook secret>" --text "pani nikal raha hai"
 * --to is A or B or a clinic id; --secret is the webhook secret saved for that clinic.
 */
import { randomUUID } from "node:crypto";
import { env } from "./lib/env";
import { CLINIC_A_ID, CLINIC_B_ID, WA_PHONE_ID_A, WA_PHONE_ID_B } from "./lib/fixtures";
import { signBody } from "../lib/wa/signature";

function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
}

async function main() {
  const url = (arg("--url", "http://localhost:3000") ?? "").replace(/\/$/, "");
  const to = arg("--to", "A")!;
  const phoneNumberId = to === "A" ? WA_PHONE_ID_A : to === "B" ? WA_PHONE_ID_B : to;
  const fromRaw = (arg("--from", "03000000001") ?? "").replace(/\D/g, "");
  const from = fromRaw.startsWith("0") ? `92${fromRaw.slice(1)}` : fromRaw;
  const text = arg("--text");
  if (!text) throw new Error('Give the message with --text "..."');
  if (/mamacare\.pk/.test(url)) throw new Error("Refusing: this tool is for the test project only.");

  if (arg("--provider") === "wasender") {
    const clinicId = to === "A" ? CLINIC_A_ID : to === "B" ? CLINIC_B_ID : to;
    const secret = arg("--secret");
    if (!secret) throw new Error('Give the clinic\'s webhook secret with --secret "..."');
    const wsBody = JSON.stringify({
      event: "messages.received", timestamp: Math.floor(Date.now() / 1000),
      data: { messages: {
        key: { id: `SIM${randomUUID().replace(/-/g, "").slice(0, 16).toUpperCase()}`, fromMe: false, remoteJid: "simulator@lid", cleanedSenderPn: from },
        messageBody: text, message: { conversation: text },
      } },
    });
    const res = await fetch(`${url}/api/whatsapp/wasender/${clinicId}`, {
      method: "POST", headers: { "Content-Type": "application/json", "X-Webhook-Signature": secret }, body: wsBody,
    });
    console.log(`HTTP ${res.status}`, await res.text());
    return;
  }

  const body = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [{ id: "TEST", changes: [{ field: "messages", value: {
      messaging_product: "whatsapp", metadata: { display_phone_number: "TEST", phone_number_id: phoneNumberId },
      contacts: [{ profile: { name: "Simulator" }, wa_id: from }],
      messages: [{ from, id: `wamid.SIM-${randomUUID()}`, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: text } }],
    } }] }],
  });
  const res = await fetch(`${url}/api/whatsapp/webhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Hub-Signature-256": signBody(body, env("WHATSAPP_APP_SECRET")) },
    body,
  });
  console.log(`HTTP ${res.status}`, await res.text());
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
