"use client";

import { useActionState } from "react";
import { Bot, Hand } from "lucide-react";
import { setAiPaused } from "@/app/(staff)/dashboard/messages/actions";
import { useT } from "@/components/i18n/lang";
import { Button } from "@/components/ui/button";

/** The doctor (or any messaging role) takes over from the AI, or hands the chat back. */
export function TakeOverForm({ phone, paused }: { phone: string; paused: boolean }) {
  const t = useT();
  const [state, action, pending] = useActionState(setAiPaused, undefined);
  return (
    <form action={action} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-blush px-4 py-2.5">
      <input type="hidden" name="phone" value={phone} />
      <input type="hidden" name="paused" value={paused ? "false" : "true"} />
      <span className="flex items-center gap-2 text-sm text-plum">
        {paused ? <Hand className="size-4" /> : <Bot className="size-4" />}
        {paused ? t("Staff have taken over. The AI is not answering this patient.") : t("The AI assistant answers this patient from approved answers.")}
      </span>
      <Button type="submit" size="sm" variant={paused ? "outline" : "default"} disabled={pending} className="rounded-full">
        {pending ? t("Saving…") : paused ? t("Hand back to AI") : t("Take over")}
      </Button>
      {state?.error && <span className="w-full text-xs font-medium text-destructive">{t(state.error)}</span>}
    </form>
  );
}
