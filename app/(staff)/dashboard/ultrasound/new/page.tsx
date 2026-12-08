import { Suspense } from "react";
import { ListSkeleton } from "@/components/app/skeletons";
import { PageHeader } from "@/components/app/page-header";
import { NewUltrasoundForm } from "@/components/ultrasound/ultrasound-forms";
import { requireUltrasoundWrite } from "@/lib/auth/guards";
import { patientOptions } from "@/lib/patient-lookup";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "New ultrasound report" };

type Search = Promise<{ person?: string }>;

export default function NewUltrasoundPage({ searchParams }: { searchParams: Search }) {
  return (
    <>
      <PageHeader eyebrow="Ultrasound" title="New ultrasound report" description="Saved as a draft. A doctor or sonographer finalizes it before it is shared." />
      <Suspense fallback={<ListSkeleton />}>
        <Form searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Form({ searchParams }: { searchParams: Search }) {
  await requireUltrasoundWrite();
  const { person } = await searchParams;
  const supabase = await createClient(); // RLS: own clinic's patients only
  const patients = await patientOptions(supabase);
  const preselect = person && patients.some((p) => p.id === person) ? person : undefined;
  return <div className="max-w-4xl"><NewUltrasoundForm patients={patients} personId={preselect} /></div>;
}
