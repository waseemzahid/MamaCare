"use client";

import { useActionState, useEffect, useRef } from "react";
import { addStarterEntries, saveKbEntry, setAiEnabled, setDoctorTools, setKbStatus } from "@/app/(staff)/dashboard/knowledge/actions";
import { Field, SelectField } from "@/components/app/field";
import { useT } from "@/components/i18n/lang";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { ActionState } from "@/lib/actions";
import { KB_TOPICS } from "@/lib/ai/kb-topics";


function Feedback({ state }: { state: ActionState }) {
  const t = useT();
  if (state?.error) return <Alert variant="destructive"><AlertDescription>{t(state.error)}</AlertDescription></Alert>;
  if (state?.ok && state.message) return <p className="rounded-xl bg-teal-soft px-3 py-2 text-sm font-medium text-teal">{t(state.message)}</p>;
  return null;
}

type Entry = { id: string; topic: string; question: string; answer_ur: string | null; answer_en: string | null };

export function KbEntryForm({ entry, isDoctor }: { entry?: Entry; isDoctor: boolean }) {
  const t = useT();
  const [state, action, pending] = useActionState(saveKbEntry, undefined);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok && !entry) ref.current?.reset();
  }, [state, entry]);
  const e = state?.fieldErrors ?? {};
  const area = "min-h-24 w-full rounded-xl border border-input bg-white px-3 py-2 text-base text-plum outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30";
  return (
    <form ref={ref} action={action} className="flex flex-col gap-3">
      {entry && <input type="hidden" name="id" value={entry.id} />}
      <Feedback state={state} />
      <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
        <SelectField label="Topic" name="topic" defaultValue={entry?.topic ?? "general"} options={KB_TOPICS} error={e.topic} />
        <Field label="Patient's question" name="question" defaultValue={entry?.question} maxLength={500} required error={e.question}
          hint="How patients ask it. Add the Roman Urdu wording too, e.g. “Hamal mein kya khana chahiye?”" />
      </div>
      <label className="flex flex-col gap-1.5 text-sm font-medium text-plum">
        {t("Answer in Urdu")}
        <textarea name="answer_ur" defaultValue={entry?.answer_ur ?? ""} maxLength={2000} dir="rtl" lang="ur" className={area} />
        {e.answer_ur && <span className="text-xs font-medium text-destructive">{t(e.answer_ur)}</span>}
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium text-plum">
        {t("Answer in English")}
        <textarea name="answer_en" defaultValue={entry?.answer_en ?? ""} maxLength={2000} className={area} />
      </label>
      <p className="text-xs text-ink-soft">{t("Never write a medicine, dose or diagnosis. Tell her when to come to the clinic or hospital.")}</p>
      <div className="flex flex-wrap items-center justify-end gap-3">
        {isDoctor ? (
          <label className="flex items-center gap-2 text-sm text-plum">
            <input type="checkbox" name="approve" className="size-4" /> {t("I have checked this answer. Approve it for the AI.")}
          </label>
        ) : (
          <span className="text-xs text-ink-soft">{t("A doctor must approve it before the AI uses it.")}</span>
        )}
        <Button type="submit" disabled={pending} className="h-10 rounded-full px-5">{pending ? t("Saving…") : entry ? t("Save changes") : t("Add entry")}</Button>
      </div>
    </form>
  );
}

export function KbStatusButton({ id, status, label, variant = "outline" }: { id: string; status: string; label: string; variant?: "outline" | "default" }) {
  const t = useT();
  const [state, action, pending] = useActionState(setKbStatus, undefined);
  return (
    <form action={action} className="flex flex-col items-end gap-1">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value={status} />
      <Button type="submit" size="sm" variant={variant} disabled={pending} className="rounded-full">{pending ? t("Saving…") : t(label)}</Button>
      {state?.error && <span className="text-xs font-medium text-destructive">{t(state.error)}</span>}
    </form>
  );
}

export function StarterButton() {
  const t = useT();
  const [state, action, pending] = useActionState(addStarterEntries, undefined);
  return (
    <form action={action} className="flex flex-col gap-2">
      <Feedback state={state} />
      <Button type="submit" variant="outline" disabled={pending} className="h-10 self-start rounded-full px-5">
        {pending ? t("Adding…") : t("Add 10 starter answers (as drafts)")}
      </Button>
    </form>
  );
}

export function DoctorToolsToggle({ enabled, canChange }: { enabled: boolean; canChange: boolean }) {
  const t = useT();
  const [state, action, pending] = useActionState(setDoctorTools, undefined);
  return (
    <form action={action} className="flex flex-col gap-2">
      <Feedback state={state} />
      <input type="hidden" name="enabled" value={enabled ? "false" : "true"} />
      {canChange ? (
        <Button type="submit" disabled={pending} variant={enabled ? "outline" : "default"} className="h-10 self-start rounded-full px-5">
          {pending ? t("Saving…") : enabled ? t("Turn the doctor tools off") : t("Turn the doctor tools on")}
        </Button>
      ) : (
        <p className="text-sm text-ink-soft">{t("Only the Clinic Admin can turn the doctor tools on or off.")}</p>
      )}
    </form>
  );
}

export function AiToggle({ enabled, canChange }: { enabled: boolean; canChange: boolean }) {
  const t = useT();
  const [state, action, pending] = useActionState(setAiEnabled, undefined);
  return (
    <form action={action} className="flex flex-col gap-2">
      <Feedback state={state} />
      <input type="hidden" name="enabled" value={enabled ? "false" : "true"} />
      {canChange ? (
        <Button type="submit" disabled={pending} variant={enabled ? "outline" : "default"} className="h-10 self-start rounded-full px-5">
          {pending ? t("Saving…") : enabled ? t("Turn the AI assistant off") : t("Turn the AI assistant on")}
        </Button>
      ) : (
        <p className="text-sm text-ink-soft">{t("Only the Clinic Admin can turn the assistant on or off.")}</p>
      )}
    </form>
  );
}
