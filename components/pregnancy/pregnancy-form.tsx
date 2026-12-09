"use client";

import { useActionState, useState } from "react";
import { CalendarHeart } from "lucide-react";
import { Field, SelectField } from "@/components/app/field";
import { Panel } from "@/components/app/panel";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { closePregnancy, createPregnancy, updatePregnancy } from "@/app/(staff)/dashboard/pregnancies/actions";
import { CLOSE_OPTIONS, RISK_OPTIONS, eddFromLmp, formatGa, gestationalAge, pkToday } from "@/lib/pregnancy";

export type PregnancyDefaults = {
  id?: string; lmp?: string | null; ultrasound_edd?: string | null; ultrasound_scan_date?: string | null;
  gravida?: number | null; para?: number | null; miscarriages?: number; c_sections?: number; previous_twins?: boolean;
  risk_level?: string; risk_notes?: string | null; notes?: string | null;
};

function fmt(d: string) {
  return new Date(`${d}T00:00:00`).toLocaleDateString("en-PK", { day: "numeric", month: "short", year: "numeric" });
}

function Fields({ d, e }: { d: PregnancyDefaults; e: Record<string, string> }) {
  const [lmp, setLmp] = useState(d.lmp ?? "");
  const [us, setUs] = useState(d.ultrasound_edd ?? "");
  const today = pkToday();
  const valid = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
  const lmpEdd = valid(lmp) && lmp <= today ? eddFromLmp(lmp) : null;
  const working = valid(us) ? us : lmpEdd;
  const ga = working ? gestationalAge(working, today) : null;

  return (
    <div className="flex flex-col gap-6">
      <Panel title="Dating" description="Enter the first day of the last menstrual period. The EDD is calculated automatically (LMP + 280 days).">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="LMP" name="lmp" type="date" max={today} value={lmp} onChange={(ev) => setLmp(ev.target.value)} error={e.lmp} />
          <Field label="Ultrasound EDD (optional)" name="ultrasound_edd" type="date" value={us} onChange={(ev) => setUs(ev.target.value)} error={e.ultrasound_edd} hint="Entered by the doctor. Used instead of the LMP EDD." />
          <Field label="Scan date" name="ultrasound_scan_date" type="date" max={today} defaultValue={d.ultrasound_scan_date ?? ""} error={e.ultrasound_scan_date} />
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-x-8 gap-y-3 rounded-2xl bg-cream px-5 py-4 ring-1 ring-border">
          <CalendarHeart className="size-6 text-terracotta" />
          <div>
            <p className="text-xs font-semibold tracking-wide text-ink-soft uppercase">EDD from LMP</p>
            <p className="font-display text-xl font-semibold text-plum">{lmpEdd ? fmt(lmpEdd) : "—"}</p>
          </div>
          {valid(us) && (
            <div>
              <p className="text-xs font-semibold tracking-wide text-ink-soft uppercase">Working EDD (ultrasound)</p>
              <p className="font-display text-xl font-semibold text-plum">{fmt(us)}</p>
            </div>
          )}
          <div>
            <p className="text-xs font-semibold tracking-wide text-ink-soft uppercase">Gestational age today</p>
            <p className="font-display text-xl font-semibold text-plum">{ga ? formatGa(ga) : "—"}</p>
          </div>
        </div>
      </Panel>

      <Panel title="Obstetric history" description="Previous pregnancies, before this one.">
        <div className="grid gap-4 sm:grid-cols-4">
          <Field label="Gravida (G)" name="gravida" type="number" min={1} max={30} inputMode="numeric" defaultValue={d.gravida ?? ""} error={e.gravida} hint="Including this one" />
          <Field label="Para (P)" name="para" type="number" min={0} max={30} inputMode="numeric" defaultValue={d.para ?? ""} error={e.para} hint="Births after 24 weeks" />
          <Field label="Miscarriages" name="miscarriages" type="number" min={0} max={30} inputMode="numeric" defaultValue={d.miscarriages ?? 0} error={e.miscarriages} />
          <Field label="C-sections" name="c_sections" type="number" min={0} max={15} inputMode="numeric" defaultValue={d.c_sections ?? 0} error={e.c_sections} />
        </div>
        <label className="mt-4 flex items-center gap-2 text-sm text-plum">
          <input type="checkbox" name="previous_twins" defaultChecked={d.previous_twins} className="size-4 accent-teal" /> Twins in a previous pregnancy
        </label>
      </Panel>

      <Panel title="Risk and notes" description="The doctor's own assessment. The Risk check above lists the automatic flags.">
        <div className="grid gap-4 sm:grid-cols-[200px_1fr]">
          <SelectField label="Risk level" name="risk_level" options={RISK_OPTIONS} defaultValue={d.risk_level ?? "low"} error={e.risk_level} />
          <Field label="Risk reasons" name="risk_notes" defaultValue={d.risk_notes ?? ""} placeholder="e.g. previous C-section, age over 35, anaemia" error={e.risk_notes} />
        </div>
        <div className="mt-4 flex flex-col gap-1.5">
          <label htmlFor="f-notes" className="text-sm font-medium text-plum">Notes</label>
          <textarea id="f-notes" name="notes" rows={3} defaultValue={d.notes ?? ""} maxLength={2000}
            className="rounded-lg border border-input bg-white px-3 py-2 text-base text-plum outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30" />
          {e.notes && <p className="text-xs font-medium text-destructive">{e.notes}</p>}
        </div>
      </Panel>
    </div>
  );
}

export function NewPregnancyForm({ patients, personId }: { patients: { id: string; label: string }[]; personId?: string }) {
  const [state, action, pending] = useActionState(createPregnancy, undefined);
  const e = state?.fieldErrors ?? {};
  return (
    <form action={action} className="flex flex-col gap-6">
      {state?.error && <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>}
      <Panel title="Patient">
        <SelectField label="Mother" name="person_id" defaultValue={personId ?? ""} error={e.person_id}
          options={[{ value: "", label: patients.length ? "Choose a patient…" : "No female patients without an active pregnancy" }, ...patients.map((p) => ({ value: p.id, label: p.label }))]} />
      </Panel>
      <Fields d={{}} e={e} />
      <div className="flex justify-end">
        <Button type="submit" disabled={pending} className="h-11 rounded-full px-6 text-base">{pending ? "Saving…" : "Start pregnancy record"}</Button>
      </div>
    </form>
  );
}

export function EditPregnancyForm({ pregnancy }: { pregnancy: PregnancyDefaults & { id: string } }) {
  const [state, action, pending] = useActionState(updatePregnancy, undefined);
  return (
    <form action={action} className="flex flex-col gap-6">
      <input type="hidden" name="pregnancy_id" value={pregnancy.id} />
      {state?.error && <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>}
      <Fields d={pregnancy} e={state?.fieldErrors ?? {}} />
      <div className="flex items-center justify-end gap-3">
        {state?.ok && <p className="rounded-xl bg-teal-soft px-3 py-2 text-sm font-medium text-teal">{state.message}</p>}
        <Button type="submit" disabled={pending} className="h-11 rounded-full px-6 text-base">{pending ? "Saving…" : "Save changes"}</Button>
      </div>
    </form>
  );
}

export function ClosePregnancyForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState(closePregnancy, undefined);
  const e = state?.fieldErrors ?? {};
  return (
    <form action={action} className="flex flex-col gap-4"
      onSubmit={(ev) => { if (!window.confirm("Close this pregnancy record? It can no longer be edited as active.")) ev.preventDefault(); }}>
      <input type="hidden" name="pregnancy_id" value={id} />
      <SelectField label="Outcome" name="status" options={[{ value: "", label: "Choose…" }, ...CLOSE_OPTIONS]} error={e.status} />
      <Field label="Date" name="ended_on" type="date" max={pkToday()} defaultValue={pkToday()} error={e.ended_on} />
      {state?.error && <p className="text-sm font-medium text-destructive">{state.error}</p>}
      <Button type="submit" variant="outline" disabled={pending} className="rounded-full">{pending ? "Closing…" : "Close record"}</Button>
    </form>
  );
}
