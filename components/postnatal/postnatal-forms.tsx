"use client";

import { useActionState, useState } from "react";
import { Check, MessageCircle, Send } from "lucide-react";
import { addPostnatalVisit, reviewMoodScreening, saveMoodScreening, sendDeliveryUpdate } from "@/app/(staff)/dashboard/postnatal/actions";
import { Field, SelectField } from "@/components/app/field";
import { useT } from "@/components/i18n/lang";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import type { ActionState } from "@/lib/actions";
import {
  BLEEDING_LABEL, BREAST_LABEL, CONTACT_LABEL, EPDS, EPDS_SOURCE, FEEDING_LABEL, FP_LABEL, STAGES, STAGE_LABEL,
  WOUND_LABEL, stageMessage, type DeliveryStage, type PostnatalContact,
} from "@/lib/postnatal";

function Status({ state }: { state: ActionState }) {
  const t = useT();
  return (
    <p role="status" className={state?.error ? "text-sm font-medium text-danger" : "text-sm font-medium text-teal"}>
      {state?.error ? t(state.error) : state?.message ?? ""}
    </p>
  );
}

/** A new id after each successful save, so the form below resets (key). */
const fresh = (fn: (p: ActionState, fd: FormData) => Promise<ActionState>) =>
  async (p: ActionState, fd: FormData): Promise<ActionState> => { const r = await fn(p, fd); return r?.ok ? { ...r, id: crypto.randomUUID() } : r; };

const opts = (m: Record<string, string>, blank = "Not checked") => [{ value: "", label: blank }, ...Object.entries(m).map(([value, label]) => ({ value, label }))];

// ---------------------------------------------------------------------------
// Live delivery updates
// ---------------------------------------------------------------------------
export function DeliveryUpdateForm({ pregnancyId, mother, clinic, sentStages }: {
  pregnancyId: string; mother: string; clinic: string; sentStages: DeliveryStage[];
}) {
  const t = useT();
  const [state, action, pending] = useActionState(sendDeliveryUpdate, undefined);
  const [stage, setStage] = useState<DeliveryStage>(STAGES.find((s) => !sentStages.includes(s)) ?? "delivered");
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="pregnancy_id" value={pregnancyId} />
      <fieldset className="flex flex-wrap gap-2">
        <legend className="mb-2 text-sm font-medium text-plum">{t("Update")}</legend>
        {STAGES.map((s) => (
          <label key={s} className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium ring-1 transition ${stage === s ? "bg-plum text-cream ring-plum" : "bg-white text-plum ring-border hover:bg-blush"}`}>
            <input type="radio" name="stage" value={s} checked={stage === s} onChange={() => setStage(s)} className="sr-only" />
            {sentStages.includes(s) && <Check className="size-3.5" />}
            {t(STAGE_LABEL[s])}
          </label>
        ))}
      </fieldset>
      <div className="rounded-xl bg-cream px-4 py-3 text-sm whitespace-pre-line text-plum ring-1 ring-border">{stageMessage(stage, mother, clinic)}</div>
      <p className="text-xs text-muted-foreground">
        {t("Fixed wording only, never medical details. Never send bad news this way: the doctor talks to the family in person.")}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending} className="h-10 rounded-full px-4"><Send className="size-4" /> {t(pending ? "Sending…" : "Send update")}</Button>
        <Status state={state} />
      </div>
      {state?.links && state.links.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {state.links.map((l) => (
            <li key={l.url}>
              <a href={l.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-full bg-teal-soft px-3.5 py-1.5 text-sm font-medium text-teal hover:bg-teal hover:text-white">
                <MessageCircle className="size-4" /> {t("Send to {name}", { name: l.name })}
              </a>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}

// ---------------------------------------------------------------------------
// Postnatal visit
// ---------------------------------------------------------------------------
export function PostnatalVisitForm({ pregnancyId, today, suggested, cSection }: {
  pregnancyId: string; today: string; suggested: PostnatalContact; cSection: boolean;
}) {
  const t = useT();
  const [state, action, pending] = useActionState(fresh(addPostnatalVisit), undefined);
  const [fp, setFp] = useState(false);
  const e = state?.fieldErrors ?? {};
  const err = (k: string) => (e[k] ? t(e[k]) : undefined);
  return (
    <form action={action} key={state?.ok ? state.id : "form"} className="flex flex-col gap-5">
      <input type="hidden" name="pregnancy_id" value={pregnancyId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Visit date" name="visit_date" type="date" defaultValue={today} max={today} required error={err("visit_date")} />
        <SelectField label="Check-up" name="contact" defaultValue={suggested} error={err("contact")}
          options={(Object.keys(CONTACT_LABEL) as PostnatalContact[]).map((k) => ({ value: k, label: CONTACT_LABEL[k] }))} />
      </div>
      <div className="grid gap-3 grid-cols-2 sm:grid-cols-5">
        <Field label="BP systolic" name="bp_systolic" inputMode="numeric" placeholder="120" error={err("bp_systolic")} />
        <Field label="BP diastolic" name="bp_diastolic" inputMode="numeric" placeholder="80" error={err("bp_diastolic")} />
        <Field label="Pulse" name="pulse" inputMode="numeric" placeholder="80" error={err("pulse")} />
        <Field label="Temp °C" name="temperature_c" inputMode="decimal" placeholder="37.0" error={err("temperature_c")} />
        <Field label="Hb g/dL" name="hb" inputMode="decimal" placeholder="11.0" error={err("hb")} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField label="Bleeding" name="bleeding" options={opts(BLEEDING_LABEL)} defaultValue="" />
        <SelectField label="Stitches or C-section wound" name="wound" options={opts(WOUND_LABEL)} defaultValue={cSection ? "" : "not_applicable"} />
        <SelectField label="Feeding" name="breastfeeding" options={opts(FEEDING_LABEL)} defaultValue="" />
        <SelectField label="Breasts" name="breast_problem" options={opts(BREAST_LABEL)} defaultValue="" />
      </div>
      <label className="flex items-center gap-2 text-sm text-plum">
        <input type="checkbox" name="feeding_advice" className="size-4 accent-[var(--color-plum)]" /> {t("Breastfeeding guidance given")}
      </label>
      <div className="flex flex-col gap-3 rounded-xl bg-cream p-4 ring-1 ring-border">
        <label className="flex items-start gap-2 text-sm text-plum">
          <input type="checkbox" name="fp_consent" checked={fp} onChange={(ev) => setFp(ev.target.checked)} className="mt-0.5 size-4 accent-[var(--color-plum)]" />
          <span>{t("She agreed to talk about family planning")}<span className="block text-xs text-muted-foreground">{t("Ask her privately. Leave unticked if she does not want to discuss it.")}</span></span>
        </label>
        {fp && <SelectField label="Family planning" name="fp_method" options={Object.entries(FP_LABEL).map(([value, label]) => ({ value, label }))} defaultValue="undecided" />}
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="pn-notes" className="text-sm font-medium text-plum">{t("Notes")}</Label>
        <textarea id="pn-notes" name="notes" rows={3} maxLength={2000} className="rounded-lg border border-input bg-white px-3 py-2 text-base text-plum outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30" />
        {err("notes") && <p className="text-xs font-medium text-destructive">{err("notes")}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending} className="h-10 rounded-full px-4">{t(pending ? "Saving…" : "Save visit")}</Button>
        <Status state={state} />
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// EPDS
// ---------------------------------------------------------------------------
export function MoodScreeningForm({ personId, pregnancyId }: { personId: string; pregnancyId: string | null }) {
  const t = useT();
  const [state, action, pending] = useActionState(fresh(saveMoodScreening), undefined);
  const e = state?.fieldErrors ?? {};
  return (
    <form action={action} key={state?.ok ? state.id : "form"} className="flex flex-col gap-4">
      <input type="hidden" name="person_id" value={personId} />
      <input type="hidden" name="pregnancy_id" value={pregnancyId ?? ""} />
      <p className="text-sm text-muted-foreground">
        {t("Ask in private, away from family. Read each question and the four answers; she picks the one closest to how she has felt in the past 7 days.")}
      </p>
      <ol className="flex flex-col gap-4">
        {EPDS.map((item, i) => (
          <li key={i}>
            <fieldset aria-invalid={e[`q${i + 1}`] ? true : undefined}>
              <legend className="text-sm font-medium text-plum">{i + 1}. {item.q}</legend>
              <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                {item.options.map((o) => (
                  <label key={o.text} className="flex cursor-pointer items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm text-plum ring-1 ring-border has-[:checked]:bg-blush has-[:checked]:ring-plum">
                    <input type="radio" name={`q${i + 1}`} value={o.score} required className="size-4 accent-[var(--color-plum)]" />
                    {o.text}
                  </label>
                ))}
              </div>
              {e[`q${i + 1}`] && <p className="mt-1 text-xs font-medium text-destructive">{t(e[`q${i + 1}`])}</p>}
            </fieldset>
          </li>
        ))}
      </ol>
      <Field label="Notes (optional)" name="notes" maxLength={1000} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending} className="h-10 rounded-full px-4">{t(pending ? "Saving…" : "Save screening")}</Button>
        <Status state={state} />
      </div>
      <p className="text-xs text-muted-foreground">{EPDS_SOURCE}</p>
    </form>
  );
}

export function MoodReviewForm({ screeningId, pregnancyId }: { screeningId: string; pregnancyId: string | null }) {
  const t = useT();
  const [state, action, pending] = useActionState(reviewMoodScreening, undefined);
  return (
    <form action={action} className="flex flex-col gap-2 sm:flex-row sm:items-end">
      <input type="hidden" name="screening_id" value={screeningId} />
      <input type="hidden" name="pregnancy_id" value={pregnancyId ?? ""} />
      <Field label="What was done" name="review_note" maxLength={1000} placeholder="Talked with her, referred, follow-up date…" className="flex-1"
        error={state?.fieldErrors?.review_note ? t(state.fieldErrors.review_note) : undefined} />
      <Button type="submit" disabled={pending} className="h-11 rounded-full px-4">{t(pending ? "Saving…" : "Mark reviewed")}</Button>
      {state?.error && <p className="text-sm font-medium text-danger">{t(state.error)}</p>}
    </form>
  );
}
