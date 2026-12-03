"use client";

import { useActionState } from "react";
import { useSearchParams } from "next/navigation";
import type { LoginState } from "@/lib/auth/actions";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const REDIRECT_MESSAGES: Record<string, string> = {
  no_access: "This account has no access to a clinic. Ask your Clinic Admin.",
  not_admin: "This account cannot use the admin panel.",
  invite_invalid: "This invite link has expired or was already used. Ask for a new one.",
};

export function LoginForm({
  action,
}: {
  action: (state: LoginState, formData: FormData) => Promise<LoginState>;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const params = useSearchParams();
  const error = state?.error ?? REDIRECT_MESSAGES[params.get("error") ?? ""];

  return (
    <form action={formAction} className="flex flex-col gap-4">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <div className="flex flex-col gap-2">
        <Label htmlFor="email">Email</Label>
        <Input className="h-11 bg-white text-base" id="email" name="email" type="email" autoComplete="username" required />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="password">Password</Label>
        <Input className="h-11 bg-white text-base" id="password" name="password" type="password" autoComplete="current-password" required />
      </div>
      <Button type="submit" size="lg" className="h-11 text-base" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}
