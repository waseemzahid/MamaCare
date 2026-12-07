"use client";

import { useActionState, useRef, useState } from "react";
import { submitKeepingValues } from "@/lib/forms";
import { Plus, X } from "lucide-react";
import { VoiceToRecord, type Draft } from "@/components/ai/voice-to-record";
import { Field, SelectField } from "@/components/app/field";
import { Panel } from "@/components/app/panel";
import { useT } from "@/components/i18n/lang";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { saveVisit } from "@/app/(staff)/dashboard/visits/actions";
import { pkToday } from "@/lib/pregnancy";
import { FREQUENCIES, SUGAR_OPTIONS, type RxItem } from "@/lib/visits";

export type VisitDefaults = {
  id?: string; visit_date?: string; bp_systolic?: number | null; bp_diastolic?: number | null; weight_kg?: number | null;
  hb?: number | null; blood_sugar?: number | null; sugar_type?: string | null; fetal_heart_rate?: number | null;
  complaints?: string | null; notes?: string | null; advice?: string | null; next_visit_on?: string | null; prescription?: RxItem[];
};

type Row = RxItem & { key: number; ai?: boolean };
let nextKey = 1;
const row = (r?: RxItem, ai?: boolean): Row => ({ medicine: "", dose: "", frequency: "", duration: "", instructions: "", ...r, key: nextKey++, ai });

function TextArea({ label, name, defaultValue, rows = 2, placeholder, error }: { label: string; name: string; defaultValue?: string | null; rows?: number; placeholder?: string; error?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={`f-${name}`} className="text-sm font-medium text-plum">{label}</label>
      <textarea id={`f-${name}`} name={name} rows={rows} defaultValue={defaultValue ?? ""} placeholder={placeholder}
        className="rounded-lg border border-input bg-white px-3 py-2 text-base text-plum outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30" />
      {error && <p className="text-xs font-medium text-destructive">{error}</p>}
    </div>
  );
}

export function VisitForm({
  personId, pregnancyId, appointmentId, canPrescribe, pregnant, visit, voiceDraft,
}: {
  personId: string; pregnancyId?: string; appointmentId?: string; canPrescribe: boolean; pregnant: boolean; visit?: VisitDefaults; voiceDraft?: boolean;
}) {
  const [state, action, pending] = useActionState(saveVisit, undefined);
  const [rx, setRx] = useState<Row[]>(() => (visit?.prescription?.length ? visit.prescription.map((r) => row(r)) : [row()]));
  const [rxChecked, setRxChecked] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const aiRx = rx.some((r) => r.ai);
  const edit = (key: number, k: keyof RxItem, value: string) => { setRxChecked(false); setRx((rows) => rows.map((r) => (r.key === key ? { ...r, [k]: value } : r))); };

  /** Puts a spoken draft into EMPTY fields only. Returns the fields that already had a value and were left alone. */
  function applyDraft(d: Draft): string[] {
    const kept: string[] = [];
    const input = (name: string) => formRef.current?.elements.namedItem(name) as HTMLInputElement | null;
    // A pair belongs together: never mix a typed and a spoken number.
    const bpTyped = Boolean(input("bp_systolic")?.value || input("bp_diastolic")?.value);
    const sugarTyped = Boolean(input("blood_sugar")?.value);
    for (const [name, value] of Object.entries(d.fields)) {
      const box = input(name);
      if (!box) continue;
      const taken = name.startsWith("bp_") ? bpTyped : name === "sugar_type" ? sugarTyped : Boolean(box.value);
      if (!taken) box.value = value;
      else if (box.value !== value) kept.push(name);
    }
    if (canPrescribe && d.prescription.length) {
      setRxChecked(false);
      setRx((rows) => [...rows.filter((r) => r.medicine || r.dose || r.instructions), ...d.prescription.map((r) => row(r, true))].slice(0, 30));
    }
    return kept;
  }
  const t = useT();
  const e = state?.fieldErrors ?? {};
  const v = visit ?? {};
  const today = pkToday();

  return (
    <form ref={formRef} onSubmit={submitKeepingValues(action)} className="flex flex-col gap-6">
      {visit?.id && <input type="hidden" name="visit_id" value={visit.id} />}
      <input type="hidden" name="person_id" value={personId} />
      {pregnancyId && <input type="hidden" name="pregnancy_id" value={pregnancyId} />}
      {appointmentId && <input type="hidden" name="appointment_id" value={appointmentId} />}
      {state?.error && <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>}

      {voiceDraft && <VoiceToRecord personId={personId} onDraft={applyDraft} />}

      <Panel title="Vitals" description="Leave blank what was not measured.">
        <div className="grid gap-4 sm:grid-cols-4">
          <Field label="Visit date" name="visit_date" type="date" max={today} defaultValue={v.visit_date ?? today} error={e.visit_date} />
          <div className="flex flex-col gap-1.5 sm:col-span-1">
            <span className="text-sm font-medium text-plum">BP (mmHg)</span>
            <div className="flex items-center gap-1.5">
              <input name="bp_systolic" inputMode="numeric" aria-label="Systolic" placeholder="120" defaultValue={v.bp_systolic ?? ""}
                className="h-11 w-full min-w-0 rounded-lg border border-input bg-white px-3 text-base text-plum outline-none focus-visible:ring-3 focus-visible:ring-ring/30" />
              <span className="text-ink-soft">/</span>
              <input name="bp_diastolic" inputMode="numeric" aria-label="Diastolic" placeholder="80" defaultValue={v.bp_diastolic ?? ""}
                className="h-11 w-full min-w-0 rounded-lg border border-input bg-white px-3 text-base text-plum outline-none focus-visible:ring-3 focus-visible:ring-ring/30" />
            </div>
            {(e.bp_systolic || e.bp_diastolic) && <p className="text-xs font-medium text-destructive">{e.bp_systolic ?? e.bp_diastolic}</p>}
          </div>
          <Field label="Weight (kg)" name="weight_kg" inputMode="decimal" placeholder="62.5" defaultValue={v.weight_kg ?? ""} error={e.weight_kg} />
          <Field label="Hb (g/dL)" name="hb" inputMode="decimal" placeholder="11.2" defaultValue={v.hb ?? ""} error={e.hb} />
          <Field label="Blood sugar (mg/dL)" name="blood_sugar" inputMode="decimal" placeholder="95" defaultValue={v.blood_sugar ?? ""} error={e.blood_sugar} />
          <SelectField label="Sugar test" name="sugar_type" options={SUGAR_OPTIONS} defaultValue={v.sugar_type ?? "random"} />
          {pregnant && <Field label="Fetal heart rate (bpm)" name="fetal_heart_rate" inputMode="numeric" placeholder="140" defaultValue={v.fetal_heart_rate ?? ""} error={e.fetal_heart_rate} />}
        </div>
      </Panel>

      <Panel title="Consultation">
        <div className="grid gap-4">
          <TextArea label="Complaints" name="complaints" defaultValue={v.complaints} placeholder="What the patient reports" error={e.complaints} />
          <TextArea label="Findings and notes" name="notes" rows={3} defaultValue={v.notes} error={e.notes} />
        </div>
      </Panel>

      {canPrescribe ? (
        <Panel title="Prescription" description="Printed on the prescription and shareable on WhatsApp.">
          <datalist id="rx-frequencies">{FREQUENCIES.map((f) => <option key={f} value={f} />)}</datalist>
          <div className="flex flex-col gap-3">
            {rx.map((r, i) => (
              <div key={r.key} className={`grid gap-2 rounded-xl p-3 ring-1 ${r.ai ? "bg-amber-soft ring-amber-ink/40" : "bg-cream ring-border"} sm:grid-cols-[2fr_1fr_1.4fr_1fr_auto]`}>
                <input name="rx_medicine" aria-label={`Medicine ${i + 1}`} placeholder="Medicine, e.g. Tab. Folic acid 5 mg" value={r.medicine} onChange={(ev) => edit(r.key, "medicine", ev.target.value)} className="h-10 rounded-lg border border-input bg-white px-3 text-sm text-plum outline-none" />
                <input name="rx_dose" aria-label={`Dose ${i + 1}`} placeholder="Dose, e.g. 1 tab" value={r.dose} onChange={(ev) => edit(r.key, "dose", ev.target.value)} className="h-10 rounded-lg border border-input bg-white px-3 text-sm text-plum outline-none" />
                <input name="rx_frequency" list="rx-frequencies" aria-label={`Frequency ${i + 1}`} placeholder="How often" value={r.frequency} onChange={(ev) => edit(r.key, "frequency", ev.target.value)} className="h-10 rounded-lg border border-input bg-white px-3 text-sm text-plum outline-none" />
                <input name="rx_duration" aria-label={`Duration ${i + 1}`} placeholder="e.g. 30 days" value={r.duration} onChange={(ev) => edit(r.key, "duration", ev.target.value)} className="h-10 rounded-lg border border-input bg-white px-3 text-sm text-plum outline-none" />
                <button type="button" aria-label={`Remove medicine ${i + 1}`} onClick={() => setRx(rx.length > 1 ? rx.filter((x) => x.key !== r.key) : [row()])}
                  className="flex size-10 items-center justify-center rounded-lg text-ink-soft hover:bg-terracotta-soft hover:text-terracotta"><X className="size-4" /></button>
                <input name="rx_instructions" aria-label={`Instructions ${i + 1}`} placeholder="Instructions, e.g. after meal" value={r.instructions} onChange={(ev) => edit(r.key, "instructions", ev.target.value)} className="h-10 rounded-lg border border-input bg-white px-3 text-sm text-plum outline-none sm:col-span-4" />
              </div>
            ))}
            <Button type="button" variant="outline" className="w-fit rounded-full" onClick={() => setRx([...rx, row()])} disabled={rx.length >= 30}>
              <Plus className="size-4" /> Add medicine
            </Button>
            {aiRx && (
              <label className="flex items-start gap-2 rounded-xl bg-amber-soft px-3 py-2 text-sm font-medium text-amber-ink">
                <input type="hidden" name="ai_rx" value="1" />
                <input type="checkbox" name="rx_checked" className="mt-0.5 size-4" checked={rxChecked} onChange={(ev) => setRxChecked(ev.target.checked)} />
                {t("AI wrote the highlighted medicines. I have checked every medicine, dose and duration.")}
              </label>
            )}
            <TextArea label="Advice" name="advice" defaultValue={v.advice} placeholder="Diet, rest, warning signs to come back for" error={e.advice} />
          </div>
        </Panel>
      ) : (
        <Panel title="Prescription"><p className="text-sm text-muted-foreground">The doctor adds the prescription.</p></Panel>
      )}

      <Panel title="Next visit">
        <Field label="Next visit on" name="next_visit_on" type="date" min={today} defaultValue={v.next_visit_on ?? ""} error={e.next_visit_on}
          hint={visit?.id ? "Changing this does not move an appointment already booked." : "An appointment is booked automatically and a reminder is sent the day before."} className="max-w-xs" />
      </Panel>

      <div className="flex items-center justify-end gap-3">
        {state?.ok && <p className="rounded-xl bg-teal-soft px-3 py-2 text-sm font-medium text-teal">{state.message}</p>}
        <Button type="submit" disabled={pending} className="h-11 rounded-full px-6 text-base">{pending ? "Saving…" : visit?.id ? "Save changes" : "Save visit"}</Button>
      </div>
    </form>
  );
}
