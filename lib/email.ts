import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Transactional email (login codes, password reset).
 *
 * - Reserved *.test addresses (fake seed accounts) are never delivered: the
 *   message is stored in dev_mail_outbox so the test project stays usable.
 *   If DEV_MAIL_FORWARD_TO is set (test project only), a copy is also sent to
 *   that one address, with the test account named in the subject.
 * - Everything else goes through Resend's REST API (RESEND_API_KEY, EMAIL_FROM,
 *   optional EMAIL_REPLY_TO). EMAIL_FROM must use a domain verified in Resend
 *   (or onboarding@resend.dev, which only delivers to the Resend account owner).
 * - Without a key outside production, the message is dropped and only the
 *   recipient and subject are logged (never the body, which may hold a code).
 */
export type Email = { to: string; subject: string; text: string; html: string };

export function isReservedTestAddress(email: string): boolean {
  return /\.test$/i.test(email.trim());
}

export async function sendEmail(mail: Email): Promise<void> {
  if (isReservedTestAddress(mail.to)) {
    const { error } = await createAdminClient()
      .from("dev_mail_outbox")
      .insert({ to_email: mail.to.toLowerCase(), subject: mail.subject, body: mail.text });
    if (error) throw new Error("Could not store the test email.");
    const forward = process.env.DEV_MAIL_FORWARD_TO?.trim();
    if (forward && !isReservedTestAddress(forward)) {
      // Best effort: the code is already in dev_mail_outbox.
      await deliver({ ...mail, to: forward, subject: `[${mail.to}] ${mail.subject}` }).catch(() => {});
    }
    return;
  }
  await deliver(mail);
}

async function deliver(mail: Email): Promise<void> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!key || !from) {
    if (process.env.NODE_ENV === "production") throw new Error("Email is not configured (RESEND_API_KEY, EMAIL_FROM).");
    console.warn(`[email] not configured; dropped "${mail.subject}" to ${mail.to}`);
    return;
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from, to: [mail.to], subject: mail.subject, text: mail.text, html: mail.html,
      ...(process.env.EMAIL_REPLY_TO ? { reply_to: process.env.EMAIL_REPLY_TO } : {}),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    // Status only: never log the message body.
    console.error(`[email] Resend refused the message (HTTP ${res.status})`);
    throw new Error("Could not send the email. Please try again.");
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Shared layout: plain, readable on phones, no links that sign anyone in. */
function layout(title: string, code: string, lines: string[]): string {
  return `<!doctype html><html><body style="margin:0;background:#f4f7fb;font-family:Arial,sans-serif;color:#0b2a6f">
<div style="max-width:480px;margin:0 auto;padding:32px 24px">
<p style="font-weight:bold;font-size:18px;margin:0 0 24px">MamaCare PK</p>
<h1 style="font-size:20px;margin:0 0 12px">${esc(title)}</h1>
<p style="font-size:34px;letter-spacing:8px;font-weight:bold;background:#fff;border-radius:12px;padding:16px;text-align:center;margin:16px 0">${esc(code)}</p>
${lines.map((l) => `<p style="font-size:14px;line-height:1.5;color:#55647e;margin:8px 0">${esc(l)}</p>`).join("")}
</div></body></html>`;
}

export function loginCodeEmail(to: string, code: string, minutes: number): Email {
  const lines = [
    `This code expires in ${minutes} minutes and works once.`,
    "Never share this code. MamaCare staff will never ask for it.",
    "Didn't request this? Someone may know your password. Contact your clinic admin.",
  ];
  return {
    to,
    subject: "Your login code",
    text: `Your MamaCare login code is ${code}\n\n${lines.join("\n")}`,
    html: layout("Your login code", code, lines),
  };
}

export function passwordResetEmail(to: string, code: string, minutes: number): Email {
  const lines = [
    `Enter this code on the reset page to choose a new password. It expires in ${minutes} minutes.`,
    "Didn't request this? You can ignore this email; your password has not changed. Tell your clinic admin.",
  ];
  return {
    to,
    subject: "Reset your MamaCare password",
    text: `Your MamaCare password reset code is ${code}\n\n${lines.join("\n")}`,
    html: layout("Password reset code", code, lines),
  };
}
