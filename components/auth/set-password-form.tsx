"use client";

import { useActionState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/app/field";
import { setPassword } from "@/lib/auth/invite-actions";

export function SetPasswordForm() {
  const [state, action, pending] = useActionState(setPassword, undefined);
  return (
    <form action={action} className="flex flex-col gap-4">
      {state?.error && (
        <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>
      )}
      <Field label="New password" name="password" type="password" autoComplete="new-password" required
        hint="At least 10 characters, with letters and numbers." error={state?.fieldErrors?.password} />
      <Field label="Confirm password" name="confirm" type="password" autoComplete="new-password" required
        error={state?.fieldErrors?.confirm} />
      <Button type="submit" size="lg" className="h-11 text-base" disabled={pending}>
        {pending ? "Saving…" : "Save password and continue"}
      </Button>
    </form>
  );
}
