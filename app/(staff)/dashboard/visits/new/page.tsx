import Link from "next/link";
import { ListSkeleton } from "@/components/app/skeletons";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { VisitForm } from "@/components/visits/visit-form";
import { VisitSummary } from "@/components/ai/visit-summary";
import { doctorToolsOn, requireClinicalAccess } from "@/lib/auth/guards";
import { patientNo } from "@/lib/patients";
import { formatGa, gestationalAge, workingEdd } from "@/lib/pregnancy";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "New visit" };

type Search = Promise<{ person?: string; appointment?: string }>;

export default function NewVisitPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <NewVisit searchParams={searchParams} />
    </Suspense>
  );
}

async function NewVisit({ searchParams }: { searchParams: Search }) {
  const ctx = await requireClinicalAccess();
  const { person, appointment } = await searchParams;
  if (!person || !/^[0-9a-f-]{36}$/i.test(person)) notFound();
  const supabase = await createClient();
  const [{ data: p }, { data: preg }] = await Promise.all([
    supabase.from("persons").select("id, full_name, patient_no, sex").eq("id", person).maybeSingle(),
    supabase.from("pregnancies").select("id, edd_by_lmp, ultrasound_edd").eq("person_id", person).eq("status", "active").maybeSingle(),
  ]);
  if (!p) notFound();
  const tools = await doctorToolsOn();
  const { edd } = preg ? workingEdd(preg) : { edd: null };
  const ga = edd ? gestationalAge(edd) : null;
  const appt = appointment && /^[0-9a-f-]{36}$/i.test(appointment) ? appointment : undefined;

  return (
    <div className="flex flex-col gap-6">
      <Link href={`/dashboard/patients/${p.id}`} className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-ink-soft hover:text-plum">
        <ArrowLeft className="size-4" /> {p.full_name}
      </Link>
      <PageHeader
        eyebrow={`Visit · ${patientNo(p.patient_no)}`}
        title={p.full_name}
        description={ga ? `Antenatal visit at ${formatGa(ga)}. Saved to the active pregnancy record.` : "General visit."}
      />
      <div className="flex max-w-4xl flex-col gap-6">
        {tools && <VisitSummary personId={p.id} />}
        <VisitForm
          personId={p.id}
          pregnancyId={preg?.id}
          appointmentId={appt}
          pregnant={Boolean(preg)}
          voiceDraft={tools}
          canPrescribe={ctx.staff.role === "doctor" || ctx.staff.role === "clinic_admin"}
        />
      </div>
    </div>
  );
}
