"use client";

import { startTransition, useActionState, useState } from "react";
import { Check, Copy, MessageCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { generateReminders, setReminderStatus } from "@/app/(staff)/dashboard/reminders/actions";

export function GenerateButton() {
  const [state, action, pending] = useActionState(generateReminders, undefined);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      {state?.message && <span className="text-sm font-medium text-teal">{state.message}</span>}
      {state?.error && <span className="text-sm font-medium text-destructive">{state.error}</span>}
      <Button type="submit" variant="outline" disabled={pending} className="h-11 rounded-full px-5">
        <RefreshCw className={`size-4 ${pending ? "animate-spin" : ""}`} /> {pending ? "Checking…" : "Check for new reminders"}
      </Button>
    </form>
  );
}

/** "Send on WhatsApp" opens WhatsApp on this phone with the message ready, and marks the reminder as sent. */
export function ReminderActions({ id, status, waUrl, message }: { id: string; status: string; waUrl: string | null; message: string }) {
  const [state, action, pending] = useActionState(setReminderStatus, undefined);
  const [copied, setCopied] = useState(false);
  const submit = (to: string) => {
    const fd = new FormData();
    fd.set("reminder_id", id);
    fd.set("status", to);
    startTransition(() => action(fd));
  };
  if (status !== "pending") {
    return (
      <Button type="button" size="sm" variant="ghost" disabled={pending} className="rounded-full" onClick={() => submit("pending")}>Undo</Button>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {waUrl ? (
        <a href={waUrl} target="_blank" rel="noopener noreferrer" onClick={() => submit("sent")}
          className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#1f8f4e] px-4 text-sm font-semibold text-white hover:bg-[#1a7a43]">
          <MessageCircle className="size-4" /> Send on WhatsApp
        </a>
      ) : (
        <button type="button" onClick={async () => { await navigator.clipboard.writeText(message); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
          className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-4 text-sm font-medium text-plum ring-1 ring-border hover:bg-blush">
          {copied ? <Check className="size-4" /> : <Copy className="size-4" />} {copied ? "Copied" : "Copy message"}
        </button>
      )}
      {!waUrl && <Button type="button" size="sm" variant="outline" disabled={pending} className="rounded-full" onClick={() => submit("sent")}>Mark sent</Button>}
      <Button type="button" size="sm" variant="ghost" disabled={pending} className="rounded-full" onClick={() => submit("skipped")}>Skip</Button>
      {state?.error && <span className="text-xs text-destructive">{state.error}</span>}
    </div>
  );
}
