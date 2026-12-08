import Link from "next/link";
import { ListSkeleton } from "@/components/app/skeletons";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { SavingsPlanForm } from "@/components/billing/billing-forms";
import { PageHeader } from "@/components/app/page-header";
import { Panel } from "@/components/app/panel";
import { UpgradeNotice } from "@/components/app/upgrade-notice";
import { clinicHasPro, requireBilling } from "@/lib/auth/guards";
import { patientOptions } from "@/lib/patient-lookup";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "New savings plan" };

type Search = Promise<{ person?: string }>;

export default function NewSavingsPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <NewSavings searchParams={searchParams} />
    </Suspense>
  );
}

async function NewSavings({ searchParams }: { searchParams: Search }) {
  await requireBilling();
  if (!(await clinicHasPro())) return <UpgradeNotice feature="Billing" />;
  const { person } = await searchParams;
  const supabase = await createClient();
  const { data: p } = person && /^[0-9a-f-]{36}$/i.test(person)
    ? await supabase.from("persons").select("id, full_name").eq("id", person).maybeSingle()
    : { data: null };
  const patients = p ? [] : await patientOptions(supabase);
  return (
    <div className="flex flex-col gap-6">
      <Link href={p ? `/dashboard/patients/${p.id}` : "/dashboard/billing?tab=savings"} className="flex w-fit items-center gap-2 text-sm text-ink-soft hover:text-plum">
        <ArrowLeft className="size-4" /> {p ? p.full_name : "Savings plans"}
      </Link>
      <PageHeader eyebrow="Delivery savings plan" title={p ? `Savings plan for ${p.full_name}` : "New savings plan"}
        description="The family saves a fixed amount each month. At delivery, the saved money pays the delivery invoice." />
      <Panel><SavingsPlanForm personId={p?.id} patients={patients} /></Panel>
    </div>
  );
}
