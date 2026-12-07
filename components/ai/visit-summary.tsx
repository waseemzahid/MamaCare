"use client";

import { useState, useTransition } from "react";
import { Sparkles } from "lucide-react";
import { postAi } from "@/components/ai/recorder";
import { useT } from "@/components/i18n/lang";
import { Button } from "@/components/ui/button";

/** All earlier visits in a few bullets. Shown once, never saved. */
export function VisitSummary({ personId }: { personId: string }) {
  const t = useT();
  const [data, setData] = useState<{ bullets: string[]; visits: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const load = () => start(async () => {
    const r = await postAi<{ bullets: string[]; visits: number }>("/api/ai/visit-summary", { person_id: personId });
    setError(r.error ?? null);
    setData(r.data ?? null);
  });
  return (
    <section className="flex flex-col gap-3 rounded-2xl bg-paper p-4 ring-1 ring-border">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold text-plum"><Sparkles className="size-4 text-terracotta" /> {t("Visit summary (AI)")}</h2>
        <Button type="button" size="sm" variant="outline" className="rounded-full" disabled={busy} onClick={load}>
          {busy ? t("Reading earlier visits…") : t(data ? "Refresh" : "Summarise earlier visits")}
        </Button>
      </div>
      {error && <p className="text-sm font-medium text-destructive">{t(error)}</p>}
      {data && (
        <>
          <ul className="list-disc pl-5 text-sm text-plum" dir="ltr">{data.bullets.map((b, i) => <li key={i} className="py-0.5">{b}</li>)}</ul>
          <p className="text-xs text-amber-ink">{t("Written by AI from the saved records. It can miss or mix up things: check the records before deciding.")}</p>
        </>
      )}
    </section>
  );
}
