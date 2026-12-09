"use client";

import { useActionState } from "react";
import { Plus, UserPlus } from "lucide-react";
import { addDonor, removeDonor, updateDonorStatus } from "@/app/(staff)/dashboard/pregnancies/donor-actions";
import { Field, SelectField } from "@/components/app/field";
import { PendingButton } from "@/components/app/pending-button";
import { useT } from "@/components/i18n/lang";
import { Button } from "@/components/ui/button";
import { BLOOD_GROUPS } from "@/lib/risk";

const GROUP_OPTIONS = [{ value: "unknown", label: "Not known" }, ...BLOOD_GROUPS.map((g) => ({ value: g, label: g }))];

/** Someone who is not in the records: name, phone, group. */
export function AddDonorForm({ pregnancyId }: { pregnancyId: string }) {
  const t = useT();
  const [state, action, pending] = useActionState(addDonor, undefined);
  const e = state?.fieldErrors ?? {};
  const err = (k: string) => (e[k] ? t(e[k]) : undefined);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="pregnancy_id" value={pregnancyId} />
      <Field label="Name" name="full_name" required maxLength={120} error={err("full_name")} />
      <Field label="Mobile (optional)" name="phone" inputMode="tel" placeholder="0300 1234567" error={err("phone")} />
      <SelectField label="Blood group" name="blood_group" options={GROUP_OPTIONS} defaultValue="unknown" error={err("blood_group")} />
      <Field label="Relation (optional)" name="relation" maxLength={40} placeholder="Brother, neighbour…" error={err("relation")} />
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <Button type="submit" disabled={pending} className="h-10 rounded-full px-4"><Plus className="size-4" /> {t(pending ? "Saving…" : "Add donor")}</Button>
        <p role="status" className={state?.error ? "text-sm font-medium text-danger" : "text-sm font-medium text-teal"}>
          {state?.error ? t(state.error) : state?.message ? t(state.message) : ""}
        </p>
      </div>
    </form>
  );
}

/** One click to list a family member already in the records. */
export function AddFamilyDonorButton({ pregnancyId, personId, relation }: { pregnancyId: string; personId: string; relation: string }) {
  const t = useT();
  const [state, action, pending] = useActionState(addDonor, undefined);
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="pregnancy_id" value={pregnancyId} />
      <input type="hidden" name="person_id" value={personId} />
      <input type="hidden" name="relation" value={relation} />
      {state?.error && <span className="text-xs text-danger">{t(state.error)}</span>}
      <Button type="submit" variant="outline" disabled={pending} className="h-8 rounded-full px-3 text-xs">
        <UserPlus className="size-3.5" /> {t(pending ? "Adding…" : "Add")}
      </Button>
    </form>
  );
}

const NEXT: { value: string; label: string }[] = [
  { value: "confirmed", label: "Confirmed" },
  { value: "donated", label: "Donated" },
  { value: "unavailable", label: "Not available" },
  { value: "listed", label: "Not asked yet" },
];

export function DonorStatusButtons({ id, pregnancyId, status }: { id: string; pregnancyId: string; status: string }) {
  const t = useT();
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <form action={updateDonorStatus} className="flex flex-wrap gap-1.5">
        <input type="hidden" name="donor_id" value={id} />
        <input type="hidden" name="pregnancy_id" value={pregnancyId} />
        {NEXT.filter((n) => n.value !== status).map((n) => (
          <PendingButton key={n.value} name="status" value={n.value}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full bg-muted px-2.5 text-xs font-medium text-plum hover:bg-blush disabled:opacity-60">
            {t(n.label)}
          </PendingButton>
        ))}
      </form>
      <form action={removeDonor}>
        <input type="hidden" name="donor_id" value={id} />
        <input type="hidden" name="pregnancy_id" value={pregnancyId} />
        <PendingButton className="inline-flex h-7 cursor-pointer items-center rounded-full px-2.5 text-xs font-medium text-ink-soft hover:text-danger disabled:opacity-60">
          {t("Remove")}
        </PendingButton>
      </form>
    </div>
  );
}
