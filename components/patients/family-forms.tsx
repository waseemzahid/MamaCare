"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { Plus, Unlink } from "lucide-react";
import { Field, SelectField } from "@/components/app/field";
import { Button } from "@/components/ui/button";
import { PersonFields } from "@/components/patients/patient-form";
import {
  addCondition,
  addFamilyMember,
  removeRelationship,
  saveConsents,
  setConditionActive,
  updateFamily,
} from "@/app/(staff)/dashboard/patients/family-actions";
import { CONDITION_OPTIONS, CONSENT_LABEL, CONSENT_SCOPES, RELATION_OPTIONS, type Relation } from "@/lib/family";
import type { ActionState } from "@/lib/actions";
import { cn } from "cn";

function Feedback({ state }: { state: ActionState }) {
  if (state?.error) return <p className="rounded-xl bg-terracotta-soft px-3 py-2 text-sm font-medium text-terracotta">{state.error}</p>;
  if (state?.ok && state.message) return <p className="rounded-xl bg-teal-soft px-3 py-2 text-sm font-medium text-teal">{state.message}</p>;
  return null;
}

/** Resets the form after a successful submit. */
function useResetOnOk(state: ActionState) {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) ref.current?.reset();
  }, [state]);
  return ref;
}

const MALE: Relation[] = ["husband", "father", "son", "brother", "father_in_law", "son_in_law", "grandfather", "grandson"];

export function AddMemberForm({
  personId,
  personName,
  linkable,
}: {
  personId: string;
  personName: string;
  linkable: { id: string; full_name: string }[];
}) {
  const [state, action, pending] = useActionState(addFamilyMember, undefined);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"new" | "existing">("new");
  const [relation, setRelation] = useState<Relation>("husband");
  const ref = useResetOnOk(state);
  const e = state?.fieldErrors ?? {};

  if (!open) {
    return (
      <Button type="button" variant="outline" className="h-10 w-full rounded-full" onClick={() => setOpen(true)}>
        <Plus className="size-4" /> Add family member
      </Button>
    );
  }

  return (
    <form ref={ref} action={action} className="flex flex-col gap-4 rounded-2xl bg-cream p-4 ring-1 ring-border">
      <input type="hidden" name="person_id" value={personId} />
      <input type="hidden" name="mode" value={mode} />
      <div className="inline-flex w-fit rounded-full bg-muted p-1">
        {(["new", "existing"] as const).map((m) => (
          <button key={m} type="button" onClick={() => setMode(m)} disabled={m === "existing" && linkable.length === 0}
            className={cn("rounded-full px-3 py-1 text-sm font-medium transition-colors disabled:opacity-40", mode === m ? "bg-white text-plum shadow-sm" : "text-ink-soft")}>
            {m === "new" ? "New person" : "Already in family"}
          </button>
        ))}
      </div>
      <SelectField label={`Relation to ${personName}`} name="relation" options={RELATION_OPTIONS} value={relation}
        onChange={(ev) => setRelation(ev.target.value as Relation)} error={e.relation} />
      {mode === "existing" ? (
        <SelectField label="Family member" name="relative_id" error={e.relative_id}
          options={[{ value: "", label: "Choose…" }, ...linkable.map((m) => ({ value: m.id, label: m.full_name }))]} />
      ) : (
        <PersonFields key={MALE.includes(relation) ? "m" : "f"} d={{ sex: MALE.includes(relation) ? "male" : "female" }} e={e} />
      )}
      <Feedback state={state} />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" className="rounded-full" onClick={() => setOpen(false)}>Close</Button>
        <Button type="submit" disabled={pending} className="rounded-full px-5">{pending ? "Saving…" : mode === "new" ? "Add member" : "Link member"}</Button>
      </div>
    </form>
  );
}

export function UnlinkButton({ linkId, personId, name }: { linkId: string; personId: string; name: string }) {
  const [state, action, pending] = useActionState(removeRelationship, undefined);
  return (
    <form action={action} onSubmit={(ev) => { if (!window.confirm(`Remove the link to ${name}? Their record stays.`)) ev.preventDefault(); }}>
      <input type="hidden" name="link_id" value={linkId} />
      <input type="hidden" name="person_id" value={personId} />
      <button type="submit" disabled={pending} title={state?.error ?? "Remove link"} aria-label={`Remove link to ${name}`}
        className="rounded-full p-1.5 text-ink-soft hover:bg-terracotta-soft hover:text-terracotta">
        <Unlink className="size-3.5" />
      </button>
    </form>
  );
}

export function ConsentForm({
  personId,
  members,
  granted,
}: {
  personId: string;
  members: { id: string; full_name: string; relation: string }[];
  granted: string[];
}) {
  const [state, action, pending] = useActionState(saveConsents, undefined);
  const on = new Set(granted);
  if (!members.length) {
    return <p className="text-sm text-muted-foreground">Link a family member first. Then record what the patient allows them to receive.</p>;
  }
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="person_id" value={personId} />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[480px] text-sm">
          <thead>
            <tr className="text-left text-xs text-ink-soft">
              <th className="pb-2 font-medium">Family member</th>
              {CONSENT_SCOPES.map((s) => (
                <th key={s} className="pb-2 text-center font-medium" title={CONSENT_LABEL[s].text}>{CONSENT_LABEL[s].title}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {members.map((m) => (
              <tr key={m.id}>
                <td className="py-2.5 pr-3">
                  <input type="hidden" name="grantee" value={m.id} />
                  <p className="font-medium text-plum">{m.full_name}</p>
                  <p className="text-xs text-muted-foreground">{m.relation}</p>
                </td>
                {CONSENT_SCOPES.map((s) => (
                  <td key={s} className="py-2.5 text-center">
                    <input type="checkbox" name={`c:${m.id}:${s}`} defaultChecked={on.has(`${m.id}:${s}`)}
                      aria-label={`${m.full_name}: ${CONSENT_LABEL[s].title}`} className="size-4 accent-teal" />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">Ask the patient in private. Nothing is shared with a family member unless it is ticked here.</p>
      <Feedback state={state} />
      <div className="flex justify-end">
        <Button type="submit" disabled={pending} className="rounded-full px-5">{pending ? "Saving…" : "Save consent"}</Button>
      </div>
    </form>
  );
}

export function ConditionForm({ personId }: { personId: string }) {
  const [state, action, pending] = useActionState(addCondition, undefined);
  const ref = useResetOnOk(state);
  const e = state?.fieldErrors ?? {};
  return (
    <form ref={ref} action={action} className="flex flex-col gap-3 rounded-2xl bg-cream p-4 ring-1 ring-border">
      <input type="hidden" name="person_id" value={personId} />
      <div className="grid gap-3 sm:grid-cols-[1fr_120px]">
        <SelectField label="Condition" name="condition" options={CONDITION_OPTIONS} defaultValue="diabetes" error={e.condition} />
        <Field label="Since (year)" name="since_year" type="number" inputMode="numeric" placeholder="2019" error={e.since_year} />
      </div>
      <Field label="Details" name="details" placeholder="e.g. penicillin allergy, C-section 2021, on metformin" error={e.details} />
      <Feedback state={state} />
      <div className="flex justify-end">
        <Button type="submit" disabled={pending} className="rounded-full px-5">{pending ? "Adding…" : "Add"}</Button>
      </div>
    </form>
  );
}

export function ConditionToggle({ id, personId, active }: { id: string; personId: string; active: boolean }) {
  const [, action, pending] = useActionState(setConditionActive, undefined);
  return (
    <form action={action}>
      <input type="hidden" name="condition_id" value={id} />
      <input type="hidden" name="person_id" value={personId} />
      <input type="hidden" name="active" value={active ? "false" : "true"} />
      <button type="submit" disabled={pending} className="text-xs font-medium text-teal hover:underline">
        {active ? "Mark resolved" : "Mark active"}
      </button>
    </form>
  );
}

export function FamilyForm({ family }: { family: { id: string; family_name: string; address: string | null; cousin_marriage: boolean } }) {
  const [state, action, pending] = useActionState(updateFamily, undefined);
  const e = state?.fieldErrors ?? {};
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="family_id" value={family.id} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Family name" name="family_name" defaultValue={family.family_name} error={e.family_name} />
        <Field label="Address" name="address" defaultValue={family.address ?? ""} error={e.address} />
      </div>
      <label className="flex items-center gap-2 text-sm text-plum">
        <input type="checkbox" name="cousin_marriage" defaultChecked={family.cousin_marriage} className="size-4 accent-teal" />
        Parents are cousins (used for thalassemia alerts)
      </label>
      <Feedback state={state} />
      <div className="flex justify-end">
        <Button type="submit" disabled={pending} className="rounded-full px-5">{pending ? "Saving…" : "Save family"}</Button>
      </div>
    </form>
  );
}
