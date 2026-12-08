import { Suspense } from "react";
import { ListSkeleton } from "@/components/app/skeletons";
import { PageHeader } from "@/components/app/page-header";
import { RegisterPatientForm } from "@/components/patients/patient-form";
import { requirePatientAccess } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Register patient" };

export default function NewPatientPage() {
  return (
    <>
      <PageHeader eyebrow="Patients" title="Register a patient" description="Takes under a minute. The patient number is assigned automatically." />
      <Suspense fallback={<ListSkeleton />}>
        <Form />
      </Suspense>
    </>
  );
}

async function Form() {
  await requirePatientAccess();
  const supabase = await createClient();
  const { data } = await supabase
    .from("families")
    .select("id, family_name, persons(count)")
    .order("family_name")
    .limit(500);
  const families = (data ?? []).map((f) => ({
    id: f.id,
    family_name: f.family_name,
    members: (f.persons as unknown as { count: number }[])?.[0]?.count ?? 0,
  }));
  return <div className="max-w-3xl"><RegisterPatientForm families={families} /></div>;
}
