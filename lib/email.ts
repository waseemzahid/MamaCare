import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { maskEmail } from "@/lib/mask";

/**
 * Transactional email: login codes, password reset, invites, security notices.
 *
 * Providers (REST, server only), tried in this order:
 *   1. Brevo   BREVO_API_KEY + BREVO_SENDER_EMAIL (a sender verified in Brevo).
 *              Works without a domain: 300 emails a day on the free plan.
 *   2. Resend  RESEND_API_KEY + EMAIL_FROM (a domain verified in Resend;
 *              onboarding@resend.dev only delivers to the Resend account owner).
 * EMAIL_REPLY_TO is optional for both.
 *
 * Reserved *.test addresses (fake seed accounts) are never delivered: the
 * message goes to dev_mail_outbox, plus a copy to DEV_MAIL_FORWARD_TO if set.
 *
 * Every attempt is written to email_log (masked address, no content). Bodies
 * are never logged: they can hold a code or a one-time link.
 */
export type EmailKind = "login_code" | "password_reset" | "invite" | "password_changed" | "test";
export type Email = { kind: EmailKind; to: string; subject: string; text: string; html: string };
type Provider = "brevo" | "resend";
type Attempt = { provider: Provider; ok: boolean; status: number | null; error: string | null; id: string | null };

export class EmailError extends Error {}

export function isReservedTestAddress(email: string): boolean {
  return /\.test$/i.test(email.trim());
}

/** Which providers are set up (for the Super Admin's email page; no secrets). */
export function emailSetup() {
  return {
    brevo: Boolean(process.env.BREVO_API_KEY && process.env.BREVO_SENDER_EMAIL),
    resend: Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM),
    resendSandbox: /@resend\.dev/i.test(process.env.EMAIL_FROM ?? ""),
  };
}

export async function sendEmail(mail: Email): Promise<void> {
  if (isReservedTestAddress(mail.to)) {
    const { error } = await createAdminClient()
      .from("dev_mail_outbox")
      .insert({ to_email: mail.to.toLowerCase(), subject: mail.subject, body: mail.text });
    await log(mail, { provider: "test_outbox", ok: !error, status: null, error: error ? "could not store" : null, id: null });
    if (error) throw new EmailError("Could not store the test email.");
    const forward = process.env.DEV_MAIL_FORWARD_TO?.trim();
    if (forward && !isReservedTestAddress(forward)) {
      // Best effort: the message is already in dev_mail_outbox.
      await deliver({ ...mail, to: forward, subject: `[${mail.to}] ${mail.subject}` }).catch(() => {});
    }
    return;
  }
  await deliver(mail);
}

/** For emails that must not block the action (invites, notices): true when sent. */
export async function trySendEmail(mail: Email): Promise<boolean> {
  try {
    await sendEmail(mail);
    return true;
  } catch {
    return false;
  }
}

async function deliver(mail: Email): Promise<void> {
  const setup = emailSetup();
  const providers: Provider[] = [...(setup.brevo ? ["brevo" as const] : []), ...(setup.resend ? ["resend" as const] : [])];
  if (!providers.length) {
    await log(mail, { provider: "none", ok: false, status: null, error: "No email provider is set up", id: null });
    if (process.env.NODE_ENV === "production") throw new EmailError("Email is not set up yet.");
    console.warn(`[email] not configured; dropped "${mail.subject}"`);
    return;
  }
  for (const p of providers) {
    const r = await attempt(p, mail);
    await log(mail, r);
    if (r.ok) return;
    console.error(`[email] ${p} refused the message (${r.status ?? "no answer"}: ${r.error})`);
  }
  throw new EmailError("Could not send the email. Please try again.");
}

async function attempt(provider: Provider, mail: Email): Promise<Attempt> {
  const replyTo = process.env.EMAIL_REPLY_TO?.trim();
  const request: { url: string; headers: Record<string, string>; body: object } = provider === "brevo"
    ? {
        url: `${process.env.BREVO_API_BASE ?? "https://api.brevo.com"}/v3/smtp/email`,
        headers: { "api-key": process.env.BREVO_API_KEY! },
        body: {
          sender: { name: process.env.BREVO_SENDER_NAME || "MamaCare PK", email: process.env.BREVO_SENDER_EMAIL },
          to: [{ email: mail.to }], subject: mail.subject, textContent: mail.text, htmlContent: mail.html,
          ...(replyTo ? { replyTo: { email: replyTo } } : {}),
        },
      }
    : {
        url: `${process.env.RESEND_API_BASE ?? "https://api.resend.com"}/emails`,
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` },
        body: { from: process.env.EMAIL_FROM, to: [mail.to], subject: mail.subject, text: mail.text, html: mail.html, ...(replyTo ? { reply_to: replyTo } : {}) },
      };
  try {
    const res = await fetch(request.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", ...request.headers },
      body: JSON.stringify(request.body),
      signal: AbortSignal.timeout(10_000),
    });
    const data = (await res.json().catch(() => ({}))) as { id?: string; messageId?: string; code?: string; name?: string };
    return {
      provider, ok: res.ok, status: res.status,
      // The provider's short error code only: its full message can repeat addresses.
      error: res.ok ? null : String(data.code ?? data.name ?? "refused").slice(0, 100),
      id: data.messageId ?? data.id ?? null,
    };
  } catch (e) {
    return { provider, ok: false, status: null, error: (e as Error).name === "TimeoutError" ? "timed out" : "network error", id: null };
  }
}

async function log(mail: Email, r: Omit<Attempt, "provider"> & { provider: Provider | "test_outbox" | "none" }) {
  const { error } = await createAdminClient().from("email_log").insert({
    kind: mail.kind, to_masked: maskEmail(mail.to), provider: r.provider, status: r.ok ? "sent" : "failed",
    http_status: r.status, error: r.error, message_id: r.id?.slice(0, 200) ?? null,
  });
  if (error) console.error("[email] could not write the delivery log");
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Shared layout: plain, readable on phones. */
function layout(title: string, middle: string, lines: string[]): string {
  return `<!doctype html><html><body style="margin:0;background:#f4f7fb;font-family:Arial,sans-serif;color:#0b2a6f">
<div style="max-width:480px;margin:0 auto;padding:32px 24px">
<p style="font-weight:bold;font-size:18px;margin:0 0 24px">Mama<span style="color:#067d71">Care</span> PK</p>
<div style="background:#ffffff;border-radius:16px;padding:28px 24px">
<h1 style="font-size:20px;margin:0 0 12px">${esc(title)}</h1>
${middle}
${lines.map((l) => `<p style="font-size:14px;line-height:1.5;color:#55647e;margin:8px 0">${esc(l)}</p>`).join("")}
</div></div></body></html>`;
}

const codeBlock = (code: string) =>
  `<p style="font-size:34px;letter-spacing:8px;font-weight:bold;background:#f4f7fb;border-radius:12px;padding:16px;text-align:center;margin:16px 0">${esc(code)}</p>`;

export function loginCodeEmail(to: string, code: string, minutes: number): Email {
  const lines = [
    `This code expires in ${minutes} minutes and works once.`,
    "Never share this code. MamaCare staff will never ask for it.",
    "Didn't request this? Someone may know your password. Contact your clinic admin.",
  ];
  return {
    kind: "login_code", to,
    subject: "Your login code",
    text: `Your MamaCare login code is ${code}\n\n${lines.join("\n")}`,
    html: layout("Your login code", codeBlock(code), lines),
  };
}

export function passwordResetEmail(to: string, code: string, minutes: number): Email {
  const lines = [
    `Enter this code on the reset page to choose a new password. It expires in ${minutes} minutes.`,
    "Didn't request this? You can ignore this email; your password has not changed. Tell your clinic admin.",
  ];
  return {
    kind: "password_reset", to,
    subject: "Reset your MamaCare password",
    text: `Your MamaCare password reset code is ${code}\n\n${lines.join("\n")}`,
    html: layout("Password reset code", codeBlock(code), lines),
  };
}

/** The link opens a page with a button; only pressing it uses the link up (mail scanners cannot). */
export function inviteEmail(to: string, name: string, clinic: string, link: string): Email {
  const lines = [
    "The link works once and expires in 24 hours. You will choose your own password.",
    "Not expecting this? You can ignore this email.",
  ];
  const button = `<p style="font-size:15px;line-height:1.5;margin:0 0 20px">Assalam o Alaikum ${esc(name)}, ${esc(clinic)} has invited you to MamaCare PK.</p>
<p style="margin:0 0 20px"><a href="${esc(link)}" style="display:inline-block;background:#1546b0;color:#ffffff;text-decoration:none;font-weight:bold;border-radius:999px;padding:13px 24px">Set up my account</a></p>`;
  return {
    kind: "invite", to,
    subject: "Your MamaCare invite",
    text: `Assalam o Alaikum ${name}, ${clinic} has invited you to MamaCare PK.\n\nSet up your account: ${link}\n\n${lines.join("\n")}`,
    html: layout("You are invited", button, lines),
  };
}

export function passwordChangedEmail(to: string): Email {
  const lines = [
    "Your MamaCare password was just changed, and every device must sign in again.",
    "If this was not you, contact your clinic admin now.",
  ];
  return { kind: "password_changed", to, subject: "Your MamaCare password was changed", text: lines.join("\n"), html: layout("Password changed", "", lines) };
}

export function testEmail(to: string): Email {
  const lines = ["This is a test from the MamaCare admin panel. Email is working."];
  return { kind: "test", to, subject: "MamaCare test email", text: lines.join("\n"), html: layout("Email is working", "", lines) };
}
