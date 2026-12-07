"use client";

import { useState, useTransition } from "react";
import { postAi, Recorder } from "@/components/ai/recorder";
import { useT } from "@/components/i18n/lang";
import type { RxItem } from "@/lib/visits";

export type Draft = { transcript: string; fields: Record<string, string>; prescription: RxItem[] };

const LABEL: Record<string, string> = {
  bp_systolic: "BP", bp_diastolic: "BP", weight_kg: "Weight (kg)", hb: "Hb (g/dL)", blood_sugar: "Blood sugar (mg/dL)", sugar_type: "Sugar test",
  fetal_heart_rate: "Fetal heart rate (bpm)", complaints: "Complaints", notes: "Findings and notes", advice: "Advice", next_visit_on: "Next visit on",
};

/** The doctor speaks, the form fills. Nothing is saved until the doctor presses Save. */
export function VoiceToRecord({ personId, onDraft }: { personId: string; onDraft: (d: Draft) => string[] }) {
  const t = useT();
  const [result, setResult] = useState<{ draft: Draft; kept: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();

  const send = (audio: Blob) => start(async () => {
    const fd = new FormData();
    fd.set("person_id", personId);
    fd.set("audio", audio);
    const r = await postAi<Draft>("/api/ai/visit-draft", fd);
    setError(r.error ?? null);
    setResult(r.data ? { draft: r.data, kept: onDraft(r.data) } : null);
  });
  const names = (keys: string[]) => [...new Set(keys.map((k) => t(LABEL[k] ?? k)))].join(", ");

  return (
    <section className="flex flex-col gap-3 rounded-2xl bg-blush/60 p-4 ring-1 ring-border">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold text-plum">{t("Speak the visit (AI)")}</h2>
          <p className="text-sm text-ink-soft">{t("Say vitals, findings, medicines and next visit in Urdu, English or both. Do not say the patient's name.")}</p>
        </div>
        {busy ? <p className="text-sm font-medium text-plum">{t("Writing the draft…")}</p> : <Recorder label="Start speaking" maxSeconds={300} onDone={send} />}
      </div>
      {error && <p className="text-sm font-medium text-destructive">{t(error)}</p>}
      {result && (
        <div className="flex flex-col gap-2 rounded-xl bg-paper px-4 py-3 text-sm text-plum">
          <p className="font-medium text-amber-ink">{t("Draft added to the form. Check every field before saving.")}</p>
          {result.kept.length > 0 && <p>{t("Already filled in, so not changed:")} {names(result.kept)}</p>}
          <details>
            <summary className="text-teal">{t("What the AI heard")}</summary>
            <p className="mt-1 whitespace-pre-line" dir="auto">{result.draft.transcript || "—"}</p>
          </details>
        </div>
      )}
    </section>
  );
}
