import { Droplets } from "lucide-react";
import { Panel } from "@/components/app/panel";
import { StatusChip, type ChipTone } from "@/components/app/status-chip";
import { T } from "@/components/i18n/lang";
import { AddDonorForm, AddFamilyDonorButton, DonorStatusButtons } from "@/components/risk/donor-forms";
import { RELATION_LABEL, relationsOf, type RelRow } from "@/lib/family";
import { formatPkPhone } from "@/lib/validation/pk";
import { compatibleDonorGroups, donorMatch, donorsNeeded } from "@/lib/risk";
import { createClient } from "@/lib/supabase/server";

const STATUS: Record<string, { label: string; tone: ChipTone }> = {
  listed: { label: "Not asked yet", tone: "neutral" },
  confirmed: { label: "Confirmed", tone: "success" },
  donated: { label: "Donated", tone: "success" },
  unavailable: { label: "Not available", tone: "danger" },
};
const MATCH: Record<string, { label: string; tone: ChipTone }> = {
  same: { label: "Same group", tone: "success" },
  compatible: { label: "Compatible", tone: "success" },
  no: { label: "Not compatible", tone: "danger" },
  unknown: { label: "Group not known", tone: "warning" },
};

function yearsOld(dob: string | null): number | null {
  if (!dob) return null;
  const d = new Date(dob);
  const n = new Date();
  return n.getFullYear() - d.getFullYear() - (n.getMonth() < d.getMonth() || (n.getMonth() === d.getMonth() && n.getDate() < d.getDate()) ? 1 : 0);
}

/**
 * Blood donor ready list (USP 5): matching donors from the family, lined up
 * before the delivery. Compatibility is a guide; the blood bank cross-matches.
 */
export async function DonorPanel({ pregnancyId, mother, highRisk, active }: {
  pregnancyId: string;
  mother: { id: string; family_id: string | null; blood_group: string | null };
  highRisk: boolean;
  active: boolean;
}) {
  const supabase = await createClient();
  const [{ data: donors }, { data: members }, { data: rels }] = await Promise.all([
    supabase.from("blood_donors").select("id, person_id, full_name, phone, blood_group, relation, status, last_donated_on")
      .eq("pregnancy_id", pregnancyId).order("created_at"),
    mother.family_id
      ? supabase.from("persons").select("id, full_name, sex, date_of_birth, blood_group").eq("family_id", mother.family_id).neq("id", mother.id).limit(50)
      : Promise.resolve({ data: [] as { id: string; full_name: string; sex: string; date_of_birth: string | null; blood_group: string }[] }),
    mother.family_id
      ? supabase.from("relationships").select("id, person_id, relative_id, relation").eq("family_id", mother.family_id)
      : Promise.resolve({ data: [] as RelRow[] }),
  ]);
  const list = donors ?? [];
  const sexById = Object.fromEntries((members ?? []).map((m) => [m.id, m.sex]));
  const relOf = relationsOf(mother.id, (rels ?? []) as RelRow[], sexById);
  const listed = new Set(list.map((d) => d.person_id).filter(Boolean));
  const groups = compatibleDonorGroups(mother.blood_group);
  // Adults (18-60, or age not recorded) not yet on the list; compatible ones first.
  const suggestions = (members ?? [])
    .filter((m) => !listed.has(m.id))
    .filter((m) => { const a = yearsOld(m.date_of_birth); return a == null || (a >= 18 && a <= 60); })
    .map((m) => ({ ...m, match: donorMatch(mother.blood_group, m.blood_group), relation: relOf.get(m.id)?.relation }))
    .filter((m) => m.match !== "no")
    .sort((a, b) => ["same", "compatible", "unknown"].indexOf(a.match) - ["same", "compatible", "unknown"].indexOf(b.match));
  const ready = list.filter((d) => d.status === "confirmed" || d.status === "donated").length;
  const need = donorsNeeded(highRisk);

  return (
    <Panel
      title={<span className="flex items-center gap-2"><Droplets className="size-5 text-danger" /> <T>Blood donors</T></span>}
      description={mother.blood_group && mother.blood_group !== "unknown"
        ? `Patient ${mother.blood_group}. Can receive: ${groups.join(", ")}. The blood bank still cross-matches.`
        : "Record the patient's blood group to see which donors match."}
      actions={<StatusChip tone={ready >= need ? "success" : "warning"}>{`${ready} / ${need} ready`}</StatusChip>}
    >
      <div className="flex flex-col gap-5">
        {list.length > 0 ? (
          <ul className="flex flex-col divide-y divide-border">
            {list.map((d) => {
              const m = donorMatch(mother.blood_group, d.blood_group);
              return (
                <li key={d.id} className="flex flex-col gap-2 py-3 first:pt-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium text-plum">{d.full_name}{d.relation ? <span className="text-sm font-normal text-ink-soft"> · <T>{d.relation}</T></span> : null}</p>
                      <p className="text-sm text-ink-soft">{d.blood_group === "unknown" ? "—" : d.blood_group}{d.phone ? ` · ${formatPkPhone(d.phone)}` : ""}</p>
                    </div>
                    <span className="flex flex-wrap gap-1.5">
                      <StatusChip tone={MATCH[m].tone}>{MATCH[m].label}</StatusChip>
                      <StatusChip tone={STATUS[d.status].tone}>{STATUS[d.status].label}</StatusChip>
                    </span>
                  </div>
                  {active && <DonorStatusButtons id={d.id} pregnancyId={pregnancyId} status={d.status} />}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground"><T>No donors listed yet. Ask the family early: at least two ready donors before the delivery.</T></p>
        )}

        {active && suggestions.length > 0 && (
          <div className="flex flex-col gap-2">
            <p className="text-xs font-semibold tracking-wide text-ink-soft uppercase"><T>From the family</T></p>
            <ul className="flex flex-col gap-2">
              {suggestions.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-cream px-3.5 py-2.5 ring-1 ring-border">
                  <span className="min-w-0">
                    <span className="font-medium text-plum">{s.full_name}</span>
                    <span className="text-sm text-ink-soft">
                      {s.relation ? <> · <T>{RELATION_LABEL[s.relation]}</T></> : null} · {s.blood_group === "unknown" ? <T>Group not known</T> : s.blood_group}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    <StatusChip tone={MATCH[s.match].tone}>{MATCH[s.match].label}</StatusChip>
                    <AddFamilyDonorButton pregnancyId={pregnancyId} personId={s.id} relation={s.relation ? RELATION_LABEL[s.relation] : ""} />
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {active && (
          <details className="group rounded-xl ring-1 ring-border">
            <summary className="cursor-pointer list-none px-4 py-2.5 text-sm font-medium text-plum hover:bg-blush/50"><T>Add someone else</T></summary>
            <div className="border-t border-border p-4"><AddDonorForm pregnancyId={pregnancyId} /></div>
          </details>
        )}
      </div>
    </Panel>
  );
}
