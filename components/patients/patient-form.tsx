"use client";

import { useActionState, useState } from "react";
import { Field, SelectField } from "@/components/app/field";
import { Panel } from "@/components/app/panel";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { registerPatient, updatePatient } from "@/app/(staff)/dashboard/patients/actions";
import { THALASSEMIA_OPTIONS } from "@/lib/family";
import { BLOOD_GROUP_OPTIONS, LANGUAGE_OPTIONS, SEX_OPTIONS } from "@/lib/patients";
import { T } from "@/components/i18n/lang";
import { cn } from "cn";

export type PersonDefaults = {
  id?: string; full_name?: string; sex?: string; date_of_birth?: string | null; dob_is_estimated?: boolean;
  phone?: string; cnic?: string; blood_group?: string; preferred_language?: string; thalassemia_status?: string; whatsapp_opt_in?: boolean;
};

export function PersonFields({ d, e }: { d: PersonDefaults; e: Record<string, string> }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Full name" name="full_name" required defaultValue={d.full_name} placeholder="Ayesha Bibi" error={e.full_name} className="sm:col-span-2" />
      <SelectField label="Sex" name="sex" options={SEX_OPTIONS} defaultValue={d.sex ?? "female"} error={e.sex} />
      <SelectField label="Blood group" name="blood_group" options={BLOOD_GROUP_OPTIONS} defaultValue={d.blood_group ?? "unknown"} error={e.blood_group} />
      <Field label="Date of birth" name="date_of_birth" type="date" defaultValue={d.dob_is_estimated ? "" : d.date_of_birth ?? ""} error={e.date_of_birth} hint="Or enter age if the date is not known." />
      <Field label="Age (years)" name="age_years" type="number" min={0} max={110} inputMode="numeric" error={e.age_years}
        placeholder={d.dob_is_estimated && d.date_of_birth ? `About ${new Date().getFullYear() - new Date(d.date_of_birth).getFullYear()}` : "e.g. 28"} />
      <Field label="Mobile number" name="phone" inputMode="tel" defaultValue={d.phone} placeholder="0300 1234567" error={e.phone} hint="Used for WhatsApp reminders." />
      <Field label="CNIC (optional)" name="cnic" inputMode="numeric" defaultValue={d.cnic} placeholder="35202-1234567-1" error={e.cnic} />
      <SelectField label="Preferred language" name="preferred_language" options={LANGUAGE_OPTIONS} defaultValue={d.preferred_language ?? "ur"} />
      <SelectField label="Thalassemia" name="thalassemia_status" options={THALASSEMIA_OPTIONS} defaultValue={d.thalassemia_status ?? "unknown"} error={e.thalassemia_status} className="sm:col-span-2" hint="Carrier status of both spouses is checked for thalassemia risk." />
      <label className="flex items-start gap-2 text-sm text-plum sm:col-span-2">
        <input type="checkbox" name="whatsapp_opt_in" defaultChecked={Boolean(d.whatsapp_opt_in)} className="mt-0.5 size-4 accent-teal" />
        <span><T>Patient agrees to receive automatic WhatsApp reminders on this mobile number</T>
          <span className="block text-xs text-ink-soft"><T>Ask her first. She can send STOP at any time to turn them off.</T></span></span>
      </label>
    </div>
  );
}

export function RegisterPatientForm({ families }: { families: { id: string; family_name: string; members: number }[] }) {
  const [state, action, pending] = useActionState(registerPatient, undefined);
  const [mode, setMode] = useState<"new" | "existing">("new");
  const e = state?.fieldErrors ?? {};
  return (
    <form action={action} className="flex flex-col gap-6">
      {state?.error && <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>}
      <Panel title="Patient" description="Only the name is required. Fill in the rest when you have it.">
        <PersonFields d={{}} e={e} />
      </Panel>
      <Panel title="Family" description="Every patient belongs to a family. Husband, children and in-laws are added from the patient profile.">
        <input type="hidden" name="family_mode" value={mode} />
        <div className="mb-5 inline-flex rounded-full bg-muted p-1">
          {(["new", "existing"] as const).map((m) => (
            <button key={m} type="button" onClick={() => setMode(m)}
              className={cn("rounded-full px-4 py-1.5 text-sm font-medium transition-colors", mode === m ? "bg-white text-plum shadow-sm" : "text-ink-soft")}
              disabled={m === "existing" && families.length === 0}>
              {m === "new" ? "New family" : "Existing family"}
            </button>
          ))}
        </div>
        {mode === "new" ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Family name" name="family_name" placeholder="Khan family" error={e.family_name} />
            <Field label="Address" name="address" placeholder="Street, area, city" />
            <label className="flex items-center gap-2 text-sm text-plum sm:col-span-2">
              <input type="checkbox" name="cousin_marriage" className="size-4 accent-teal" /> Parents are cousins (used for thalassemia alerts)
            </label>
          </div>
        ) : (
          <SelectField label="Family" name="family_id" error={e.family_id}
            options={[{ value: "", label: "Choose a family…" }, ...families.map((f) => ({ value: f.id, label: `${f.family_name} (${f.members} member${f.members === 1 ? "" : "s"})` }))]} />
        )}
      </Panel>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending} className="h-11 rounded-full px-6 text-base">{pending ? "Registering…" : "Register patient"}</Button>
      </div>
    </form>
  );
}

export function EditPatientForm({ person }: { person: PersonDefaults & { id: string } }) {
  const [state, action, pending] = useActionState(updatePatient, undefined);
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="person_id" value={person.id} />
      {state?.error && <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>}
      {state?.ok && <p className="rounded-xl bg-teal-soft px-3 py-2 text-sm font-medium text-teal">{state.message}</p>}
      <PersonFields d={person} e={state?.fieldErrors ?? {}} />
      <div className="flex justify-end">
        <Button type="submit" disabled={pending} className="h-10 rounded-full px-5">{pending ? "Saving…" : "Save changes"}</Button>
      </div>
    </form>
  );
}
