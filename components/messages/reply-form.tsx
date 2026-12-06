"use client";

import { useActionState, useEffect, useRef } from "react";
import { Send } from "lucide-react";
import { sendReply } from "@/app/(staff)/dashboard/messages/actions";
import { useT } from "@/components/i18n/lang";
import { Button } from "@/components/ui/button";

export function ReplyForm({ phone, open }: { phone: string; open: boolean }) {
  const t = useT();
  const [state, action, pending] = useActionState(sendReply, undefined);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) ref.current?.reset();
  }, [state]);
  if (!open) {
    return (
      <p className="rounded-xl bg-cream px-4 py-3 text-sm text-ink-soft">
        {t("WhatsApp only allows a reply within 24 hours of the patient's last message. Please call her instead.")}
      </p>
    );
  }
  return (
    <form ref={ref} action={action} className="flex flex-col gap-2">
      <input type="hidden" name="phone" value={phone} />
      <div className="flex items-end gap-2">
        <textarea name="body" rows={2} maxLength={4096} required placeholder={t("Write a reply…")} dir="auto"
          aria-label={t("Reply")}
          className="min-h-11 flex-1 rounded-xl border border-input bg-white px-3 py-2 text-base text-plum outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30" />
        <Button type="submit" disabled={pending} className="h-11 rounded-full px-5"><Send className="size-4" /> {pending ? t("Sending…") : t("Send")}</Button>
      </div>
      {state?.error && <p className="text-sm font-medium text-destructive">{t(state.error)}</p>}
      {state?.fieldErrors?.body && <p className="text-sm font-medium text-destructive">{t(state.fieldErrors.body)}</p>}
      {state?.ok && state.message && <p className="text-sm text-teal">{t(state.message)}</p>}
      <p className="text-xs text-ink-soft">{t("Never give a diagnosis or medicine dose on WhatsApp. Ask the patient to come in or call.")}</p>
    </form>
  );
}
