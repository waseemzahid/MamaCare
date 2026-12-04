"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { submitKeepingValues } from "@/lib/forms";
import { Plus, X } from "lucide-react";
import { Field, SelectField } from "@/components/app/field";
import { Panel } from "@/components/app/panel";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  addGrowthRecord, addOptionalVaccine, markVaccineGiven, recordDelivery, saveVaccineTemplate,
} from "@/app/(staff)/dashboard/child/actions";
import { DELIVERY_MODE_OPTIONS } from "@/lib/child";
import type { ActionState } from "@/lib/actions";
import { pkToday } from "@/lib/pregnancy";

function Msg({ state }: { state: ActionState }) {
  if (state?.error) return <p className="text-xs font-medium text-destructive">{state.error}</p>;
  if (state?.ok && state.message) return <p className="text-xs font-medium text-teal">{state.message}</p>;
  return null;
}

export function DeliveryForm({ pregnancyId, motherName }: { pregnancyId: string; motherName: string }) {
  const [state, action, pending] = useActionState(recordDelivery, undefined);
  const [babies, setBabies] = useState([0]);
  const e = state?.fieldErrors ?? {};
  const today = pkToday();
  return (
    <form className="flex flex-col gap-6"
      onSubmit={submitKeepingValues(action, "Save the delivery? The baby's profile and vaccine schedule are created, and the pregnancy is closed.")}>
      <input type="hidden" name="pregnancy_id" value={pregnancyId} />
      {state?.error && <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>}
      <Panel title="Delivery">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Date" name="delivered_on" type="date" max={today} defaultValue={today} error={e.delivered_on} />
          <Field label="Time" name="delivered_at_time" type="time" error={e.delivered_at_time} />
          <SelectField label="Mode" name="mode" options={[{ value: "", label: "Choose…" }, ...DELIVERY_MODE_OPTIONS]} error={e.mode} />
        </div>
        <div className="mt-4 flex flex-col gap-1.5">
          <label htmlFor="f-dnotes" className="text-sm font-medium text-plum">Notes</label>
          <textarea id="f-dnotes" name="notes" rows={2} maxLength={2000} placeholder="Complications, blood loss, referral…"
            className="rounded-lg border border-input bg-white px-3 py-2 text-base text-plum outline-none focus-visible:ring-3 focus-visible:ring-ring/30" />
        </div>
      </Panel>
      <Panel title={babies.length > 1 ? `Babies (${babies.length})` : "Baby"} description="Each baby gets a profile in the family, linked to the mother (and father, if linked), with the EPI schedule.">
        <div className="flex flex-col gap-3">
          {babies.map((key, i) => (
            <div key={key} className="grid gap-3 rounded-xl bg-cream p-3 ring-1 ring-border sm:grid-cols-[2fr_1fr_1fr_auto]">
              <Field label="Name (optional)" name="baby_name" placeholder={`Baby of ${motherName}`} />
              <SelectField label="Sex" name="baby_sex" options={[{ value: "female", label: "Girl" }, { value: "male", label: "Boy" }, { value: "other", label: "Other" }]} defaultValue="female" />
              <Field label="Birth weight (g)" name="baby_weight" inputMode="numeric" placeholder="3100" />
              <div className="flex items-end">
                {babies.length > 1 && (
                  <button type="button" aria-label={`Remove baby ${i + 1}`} onClick={() => setBabies(babies.filter((b) => b !== key))}
                    className="flex size-11 items-center justify-center rounded-lg text-ink-soft hover:bg-terracotta-soft hover:text-terracotta"><X className="size-4" /></button>
                )}
              </div>
              {e[`baby_${i}`] && <p className="text-xs font-medium text-destructive sm:col-span-4">{e[`baby_${i}`]}</p>}
            </div>
          ))}
          {babies.length < 4 && (
            <Button type="button" variant="outline" className="w-fit rounded-full" onClick={() => setBabies([...babies, Math.max(...babies) + 1])}>
              <Plus className="size-4" /> Add another baby (twins)
            </Button>
          )}
        </div>
      </Panel>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending} className="h-11 rounded-full px-6 text-base">{pending ? "Saving…" : "Save delivery"}</Button>
      </div>
    </form>
  );
}

export function MarkGivenForm({ id, given }: { id: string; given: boolean }) {
  const [state, action, pending] = useActionState(markVaccineGiven, undefined);
  const [open, setOpen] = useState(false);
  if (given) {
    return (
      <form action={action} onSubmit={(ev) => { if (!window.confirm("Mark this vaccine as not given?")) ev.preventDefault(); }}>
        <input type="hidden" name="vaccination_id" value={id} />
        <input type="hidden" name="undo" value="1" />
        <button type="submit" disabled={pending} className="text-xs text-ink-soft hover:text-terracotta hover:underline">Undo</button>
      </form>
    );
  }
  if (!open) return <Button type="button" size="sm" variant="outline" className="rounded-full" onClick={() => setOpen(true)}>Mark given</Button>;
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="vaccination_id" value={id} />
      <input name="given_on" type="date" max={pkToday()} defaultValue={pkToday()} aria-label="Date given" className="h-8 rounded-lg border border-input bg-white px-2 text-sm" />
      <input name="batch_no" placeholder="Batch no." aria-label="Batch number" className="h-8 w-28 rounded-lg border border-input bg-white px-2 text-sm" />
      <Button type="submit" size="sm" disabled={pending} className="rounded-full">Save</Button>
      <Msg state={state} />
    </form>
  );
}

export function OptionalVaccineForm({ personId, options }: { personId: string; options: { id: string; label: string }[] }) {
  const [state, action, pending] = useActionState(addOptionalVaccine, undefined);
  if (!options.length) return null;
  return (
    <form action={action} className="flex flex-wrap items-end gap-2 border-t border-border pt-4">
      <input type="hidden" name="person_id" value={personId} />
      <SelectField label="Add optional (private) vaccine" name="template_id" options={[{ value: "", label: "Choose…" }, ...options.map((o) => ({ value: o.id, label: o.label }))]} className="min-w-56 flex-1" />
      <Button type="submit" disabled={pending} variant="outline" className="h-11 rounded-full">Add</Button>
      <div className="w-full"><Msg state={state} /></div>
    </form>
  );
}

export function GrowthForm({ personId }: { personId: string }) {
  const [state, action, pending] = useActionState(addGrowthRecord, undefined);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok) ref.current?.reset(); }, [state]);
  const e = state?.fieldErrors ?? {};
  return (
    <form ref={ref} action={action} className="grid gap-3 rounded-2xl bg-cream p-4 ring-1 ring-border sm:grid-cols-5">
      <input type="hidden" name="person_id" value={personId} />
      <Field label="Date" name="measured_on" type="date" max={pkToday()} defaultValue={pkToday()} error={e.measured_on} />
      <Field label="Weight (kg)" name="weight_kg" inputMode="decimal" placeholder="6.4" error={e.weight_kg} />
      <Field label="Height (cm)" name="height_cm" inputMode="decimal" placeholder="62" error={e.height_cm} />
      <Field label="Head (cm)" name="head_cm" inputMode="decimal" placeholder="40" error={e.head_cm} />
      <div className="flex flex-col justify-end gap-1">
        <Button type="submit" disabled={pending} className="h-11 rounded-full">{pending ? "Saving…" : "Add"}</Button>
      </div>
      <div className="sm:col-span-5"><Msg state={state} /></div>
    </form>
  );
}

export function TemplateToggle({ id, active }: { id: string; active: boolean }) {
  const [, action, pending] = useActionState(saveVaccineTemplate, undefined);
  return (
    <form action={action}>
      <input type="hidden" name="template_id" value={id} />
      <input type="hidden" name="active" value={active ? "false" : "true"} />
      <button type="submit" disabled={pending} className="text-xs font-medium text-teal hover:underline">{active ? "Turn off" : "Turn on"}</button>
    </form>
  );
}

export function AddTemplateForm() {
  const [state, action, pending] = useActionState(saveVaccineTemplate, undefined);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok) ref.current?.reset(); }, [state]);
  const e = state?.fieldErrors ?? {};
  return (
    <form ref={ref} action={action} className="grid gap-3 rounded-2xl bg-cream p-4 ring-1 ring-border sm:grid-cols-[2fr_1fr_1fr_1fr_auto]">
      <Field label="Optional vaccine" name="vaccine_name" placeholder="e.g. Hepatitis A" error={e.vaccine_name} />
      <Field label="Dose" name="dose_label" placeholder="1" error={e.dose_label} />
      <Field label="Age" name="age_amount" type="number" min={0} max={120} placeholder="12" error={e.age_amount} />
      <SelectField label="Unit" name="age_unit" options={[{ value: "months", label: "Months" }, { value: "weeks", label: "Weeks" }, { value: "years", label: "Years" }]} defaultValue="months" />
      <div className="flex items-end"><Button type="submit" disabled={pending} className="h-11 rounded-full">Add</Button></div>
      <div className="sm:col-span-5"><Msg state={state} /></div>
    </form>
  );
}
