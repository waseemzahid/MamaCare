"use client";

import { useActionState } from "react";
import Link from "next/link";
import { requestPasswordReset, resetPassword, type ResetState } from "@/lib/auth/actions";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/app/field";
import { useT } from "@/components/i18n/lang";

export function ForgotPasswordForm() {
  const t = useT();
  const [state, action, pending] = useActionState<ResetState, FormData>(requestPasswordReset, undefined);
  return (
    <form action={action} className="flex flex-col gap-4">
      {state?.error && <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>}
      <Field label="Email" name="email" type="email" autoComplete="username" required error={state?.fieldErrors?.email} />
      <Button type="submit" size="lg" className="h-11 text-base" disabled={pending}>{pending ? "Sending…" : "Email me a code"}</Button>
      <Link href="/login" className="text-center text-sm text-teal hover:underline">{t("Back to sign in")}</Link>
    </form>
  );
}

export function ResetPasswordForm({ email }: { email: string }) {
  const t = useT();
  const [state, action, pending] = useActionState<ResetState, FormData>(resetPassword, undefined);
  return (
    <form action={action} className="flex flex-col gap-4">
      <p className="text-sm text-ink-soft">{t("If an account exists for this email, we sent it a reset code.")}</p>
      {state?.error && <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>}
      <Field label="Email" name="email" type="email" defaultValue={email} required />
      <Field label="Reset code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required />
      <Field label="New password" name="password" type="password" autoComplete="new-password" required error={state?.fieldErrors?.password} hint="At least 10 characters, with letters and numbers." />
      <Field label="Confirm password" name="confirm" type="password" autoComplete="new-password" required error={state?.fieldErrors?.confirm} />
      <Button type="submit" size="lg" className="h-11 text-base" disabled={pending}>{pending ? "Saving…" : "Save new password"}</Button>
      <Link href="/forgot-password" className="text-center text-sm text-teal hover:underline">{t("Send a new code")}</Link>
    </form>
  );
}
