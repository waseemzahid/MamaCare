"use client";

import { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { Siren } from "lucide-react";
import { markAlertHandled } from "@/app/(staff)/dashboard/alerts/actions";
import { useT } from "@/components/i18n/lang";
import { Button } from "@/components/ui/button";

export function HandleAlertForm({ alertId }: { alertId: string }) {
  const t = useT();
  const [state, action, pending] = useActionState(markAlertHandled, undefined);
  return (
    <form action={action} className="flex flex-col gap-2 sm:flex-row sm:items-start">
      <input type="hidden" name="alert_id" value={alertId} />
      <div className="flex flex-1 flex-col gap-1">
        <input name="note" required minLength={3} maxLength={1000} placeholder={t("What was done? e.g. Called her, coming to hospital")}
          aria-label={t("What was done?")}
          className="h-10 rounded-lg border border-input bg-white px-3 text-sm text-plum outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30" />
        {state?.fieldErrors?.note && <p className="text-xs font-medium text-destructive">{t(state.fieldErrors.note)}</p>}
        {state?.error && <p className="text-xs font-medium text-destructive">{t(state.error)}</p>}
      </div>
      <Button type="submit" disabled={pending} className="h-10 rounded-full px-5">{pending ? t("Saving…") : t("Mark handled")}</Button>
    </form>
  );
}

/** Red bar on every staff page while danger alerts are open. Checks every 30 seconds. */
export function AlertBanner({ initialRed, initialOrange }: { initialRed: number; initialOrange: number }) {
  const t = useT();
  const [counts, setCounts] = useState({ red: initialRed, orange: initialOrange });
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      try {
        const r = await fetch("/api/alerts/open", { cache: "no-store" });
        if (r.ok && !stop) setCounts(await r.json());
      } catch { /* offline: keep the last count */ }
    };
    const id = setInterval(tick, 30_000);
    return () => { stop = true; clearInterval(id); };
  }, []);
  if (!counts.red && !counts.orange) return null;
  const red = counts.red > 0;
  return (
    <Link href="/dashboard/alerts" role="alert"
      className={red
        ? "flex items-center gap-3 rounded-2xl bg-danger px-5 py-3 font-semibold text-white shadow-sm hover:bg-danger/90"
        : "flex items-center gap-3 rounded-2xl bg-amber-soft px-5 py-3 font-semibold text-amber-ink ring-1 ring-amber-ink/20 hover:brightness-95"}>
      <Siren className={red ? "size-5 shrink-0 motion-safe:animate-pulse" : "size-5 shrink-0"} />
      <span className="flex-1">
        {red
          ? t("{n} danger alert(s) open: a patient may need urgent care.", { n: counts.red })
          : t("{n} alert(s) to check.", { n: counts.orange })}
      </span>
      <span className="text-sm underline">{t("Open alerts")}</span>
    </Link>
  );
}
