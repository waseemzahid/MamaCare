"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { resendLoginCode, verifyLoginCode, type CodeState } from "@/lib/auth/actions";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/components/i18n/lang";

/** Step 2 of sign-in: the 6-digit code sent by email. */
export function EmailCodeForm({
  maskedEmail, waitSeconds, autoSend, sendFailed, allowRemember,
}: {
  maskedEmail: string;
  waitSeconds: number;
  autoSend: boolean;
  sendFailed: boolean;
  allowRemember: boolean;
}) {
  const t = useT();
  const [state, formAction, pending] = useActionState<CodeState, FormData>(verifyLoginCode, undefined);
  const [resend, setResend] = useState<CodeState>(sendFailed ? { error: t("We could not send the email. Please try again in a minute.") } : undefined);
  const [left, setLeft] = useState(waitSeconds);
  const [sending, startSending] = useTransition();
  const auto = useRef(false);

  useEffect(() => {
    if (left <= 0) return;
    const id = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [left]);

  const send = () =>
    startSending(async () => {
      const r = await resendLoginCode();
      setResend(r);
      setLeft(r?.retryAfter ?? 60);
    });

  useEffect(() => {
    // Arrived without a code (e.g. right after setting a password): send one once.
    if (autoSend && !auto.current) {
      auto.current = true;
      send();
    }
  });

  const error = state?.error ?? resend?.error;
  return (
    <form action={formAction} className="flex flex-col gap-4">
      <p className="text-sm text-ink-soft">
        {t("We sent a 6-digit code to")} <span className="font-medium text-plum" dir="ltr">{maskedEmail}</span>
      </p>
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      {resend?.sent && !error && <p className="rounded-xl bg-teal-soft px-3 py-2 text-sm text-teal">{t("A new code is on its way.")}</p>}
      <div className="flex flex-col gap-2">
        <Label htmlFor="code">{t("Login code")}</Label>
        <Input
          id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required autoFocus
          className="h-12 bg-white text-center font-mono text-2xl tracking-[0.4em]" dir="ltr"
        />
      </div>
      {allowRemember && (
        <label className="flex items-center gap-2 text-sm text-plum">
          <input type="checkbox" name="remember" className="size-4 accent-teal" />
          {t("Remember this device for 30 days")}
        </label>
      )}
      <Button type="submit" size="lg" className="h-11 text-base" disabled={pending}>{pending ? "Checking…" : "Verify"}</Button>
      <button type="button" onClick={send} disabled={left > 0 || sending} className="text-sm font-medium text-teal disabled:text-ink-soft">
        {sending ? t("Sending…") : left > 0 ? t("Send a new code in {s}s", { s: left }) : t("Send a new code")}
      </button>
      <p className="text-xs text-ink-soft">{t("The code expires in 10 minutes. Didn't get it? Check spam, or contact your clinic admin.")}</p>
    </form>
  );
}
