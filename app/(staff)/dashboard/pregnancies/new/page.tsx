import { Suspense } from "react";
import { ListSkeleton } from "@/components/app/skeletons";
import { PageHeader } from "@/components/app/page-header";
import { NewPregnancyForm } from "@/components/pregnancy/pregnancy-form";
import { requireClinicalAccess } from "@/lib/auth/guards";
import { patientNo } from "@/lib/patients";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "New pregnancy" };

type Search = Promise<{ person?: string }>;

export default function NewPregnancyPage({ searchParams }: { searchParams: Search }) {
  return (
    <>
      <PageHeader eyebrow="Pregnancy" title="Start a pregnancy record" description="Book the pregnancy once. Visits are added to it from week 5." />
      <Suspense fallback={<ListSkeleton />}>
        <Form searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Form({ searchParams }: { searchParams: Search }) {
  await requireClinicalAccess();
  const { person } = await searchParams;
  const supabase = await createClient();
  const [{ data: women }, { data: active }] = await Promise.all([
    supabase.from("persons").select("id, full_name, patient_no").eq("sex", "female").order("full_name").limit(1000),
    supabase.from("pregnancies").select("person_id").eq("status", "active"),
  ]);
  const busy = new Set((active ?? []).map((a) => a.person_id));
  const patients = (women ?? [])
    .filter((w) => !busy.has(w.id))
    .map((w) => ({ id: w.id, label: `${w.full_name} · ${patientNo(w.patient_no)}` }));
  const preselect = person && patients.some((p) => p.id === person) ? person : undefined;
  return <div className="max-w-4xl"><NewPregnancyForm patients={patients} personId={preselect} /></div>;
}
