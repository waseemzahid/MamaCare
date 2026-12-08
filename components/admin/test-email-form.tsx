"use client";

import { useActionState } from "react";
import { Send } from "lucide-react";
import { sendTestEmail } from "@/app/admin/(panel)/email/actions";
import { Button } from "@/components/ui/button";

export function TestEmailForm() {
  const [state, action, pending] = useActionState(sendTestEmail, undefined);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <Button type="submit" disabled={pending} className="h-10 rounded-full px-5">
        <Send className="size-4" /> {pending ? "Sending…" : "Send me a test email"}
      </Button>
      <p role="status" className={state?.error ? "text-sm font-medium text-danger" : "text-sm font-medium text-teal"}>{state?.error ?? state?.message}</p>
    </form>
  );
}
