import Link from "next/link";
import { ListSkeleton } from "@/components/app/skeletons";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Panel } from "@/components/app/panel";
import { StatusChip } from "@/components/app/status-chip";
import { FamilyForm } from "@/components/patients/family-forms";
import { requirePatientAccess } from "@/lib/auth/guards";
import { ThalassemiaBanner } from "@/components/risk/risk-flags";
import { thalassemiaCheck } from "@/lib/risk";
import { RELATION_LABEL, THALASSEMIA_LABEL, inverseRelation, relationsOf, type RelRow } from "@/lib/family";
import { ageFrom, patientNo } from "@/lib/patients";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Family" };

type Props = { params: Promise<{ id: string }> };

export default function FamilyPage(props: Props) {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <Family {...props} />
    </Suspense>
  );
}

async function Family({ params }: Props) {
  await requirePatientAccess();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const { data: fam } = await supabase.from("families").select("id, family_name, address, cousin_marriage, created_at").eq("id", id).maybeSingle();
  if (!fam) notFound();
  const [{ data: members }, { data: rels }] = await Promise.all([
    supabase.from("persons").select("id, full_name, patient_no, sex, date_of_birth, blood_group, thalassemia_status").eq("family_id", id).order("patient_no"),
    supabase.from("relationships").select("id, person_id, relative_id, relation").eq("family_id", id),
  ]);
  const list = members ?? [];
  const sexById = Object.fromEntries(list.map((m) => [m.id, m.sex]));
  const nameById = Object.fromEntries(list.map((m) => [m.id, m.full_name]));
  const carriers = list.filter((m) => m.thalassemia_status === "carrier" || m.thalassemia_status === "major").length;
  // Thalassemia check for every married couple in the family.
  const byId = Object.fromEntries(list.map((m) => [m.id, m]));
  const couples = (rels ?? [])
    .filter((r) => r.relation === "husband" || r.relation === "wife")
    .map((r) => {
      const wife = byId[r.relation === "husband" ? r.person_id : r.relative_id];
      const husband = byId[r.relation === "husband" ? r.relative_id : r.person_id];
      return { id: r.id, names: `${wife?.full_name ?? "?"} & ${husband?.full_name ?? "?"}`, check: thalassemiaCheck(wife?.thalassemia_status, husband?.thalassemia_status, fam.cousin_marriage) };
    })
    .filter((c) => c.check);

  return (
    <div className="flex flex-col gap-6">
      <Link href="/dashboard/patients" className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-ink-soft hover:text-plum">
        <ArrowLeft className="size-4" /> All patients
      </Link>
      {couples.map((c) => (
        <div key={c.id} className="flex flex-col gap-1">
          <p className="text-xs font-semibold text-ink-soft">{c.names}</p>
          <ThalassemiaBanner check={c.check} />
        </div>
      ))}
      <PageHeader
        eyebrow="Family tree"
        title={fam.family_name}
        description={fam.address ?? "No address recorded"}
        actions={
          <div className="flex flex-wrap gap-2">
            <StatusChip tone="plum">{list.length} member{list.length === 1 ? "" : "s"}</StatusChip>
            {fam.cousin_marriage && <StatusChip tone="warning">Cousin marriage</StatusChip>}
            {carriers > 0 && <StatusChip tone="warning">{carriers} thalassemia carrier{carriers === 1 ? "" : "s"}</StatusChip>}
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {list.map((m) => {
          const r = relationsOf(m.id, (rels ?? []) as RelRow[], sexById);
          return (
            <Link key={m.id} href={`/dashboard/patients/${m.id}`} className="flex flex-col gap-3 surface surface-link p-5">
              <div className="flex items-center gap-3">
                <span className={`flex size-11 items-center justify-center rounded-full font-semibold ${m.sex === "female" ? "bg-terracotta-soft text-terracotta" : "bg-teal-soft text-teal"}`}>
                  {m.full_name.split(" ").slice(0, 2).map((s: string) => s[0]).join("").toUpperCase()}
                </span>
                <div className="min-w-0">
                  <p className="truncate font-semibold text-plum">{m.full_name}</p>
                  <p className="font-mono text-xs text-terracotta">{patientNo(m.patient_no)}</p>
                </div>
              </div>
              <dl className="grid grid-cols-3 gap-2 text-xs">
                <div><dt className="text-ink-soft">Age</dt><dd className="font-medium text-plum">{ageFrom(m.date_of_birth)}</dd></div>
                <div><dt className="text-ink-soft">Blood</dt><dd className="font-medium text-plum">{m.blood_group === "unknown" ? "—" : m.blood_group}</dd></div>
                <div><dt className="text-ink-soft">Thalassemia</dt><dd className="font-medium text-plum">{THALASSEMIA_LABEL[m.thalassemia_status]}</dd></div>
              </dl>
              <div className="flex flex-wrap gap-1.5 border-t border-border pt-3">
                {r.size === 0 ? (
                  <span className="text-xs text-muted-foreground">Not linked to anyone yet</span>
                ) : (
                  [...r.entries()].map(([otherId, v]) => (
                    <span key={otherId} className="rounded-full bg-cream px-2.5 py-1 text-xs text-ink-soft ring-1 ring-border">
                      {RELATION_LABEL[inverseRelation(v.relation, m.sex)]} of <span className="font-medium text-plum">{nameById[otherId]?.split(" ")[0]}</span>
                    </span>
                  ))
                )}
              </div>
            </Link>
          );
        })}
      </div>

      <Panel title="Family details" description="Open any member to add relatives or record consent." className="max-w-3xl">
        <FamilyForm family={fam} />
      </Panel>
    </div>
  );
}
