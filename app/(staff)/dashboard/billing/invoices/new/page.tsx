import Link from "next/link";
import { ListSkeleton } from "@/components/app/skeletons";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { InvoiceForm } from "@/components/billing/billing-forms";
import { PageHeader } from "@/components/app/page-header";
import { Panel } from "@/components/app/panel";
import { UpgradeNotice } from "@/components/app/upgrade-notice";
import { clinicHasPro, requireBilling } from "@/lib/auth/guards";
import { patientOptions } from "@/lib/patient-lookup";
import { patientNo } from "@/lib/patients";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "New invoice" };

type Search = Promise<{ person?: string }>;

export default function NewInvoicePage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <NewInvoice searchParams={searchParams} />
    </Suspense>
  );
}

async function NewInvoice({ searchParams }: { searchParams: Search }) {
  await requireBilling();
  if (!(await clinicHasPro())) return <UpgradeNotice feature="Billing" />;
  const { person } = await searchParams;
  const supabase = await createClient(); // RLS: own clinic only
  const [{ data: packages }, { data: p }] = await Promise.all([
    supabase.from("packages").select("id, name, price, kind").eq("active", true).order("kind", { ascending: false }).order("name"),
    person && /^[0-9a-f-]{36}$/i.test(person)
      ? supabase.from("persons").select("id, full_name, patient_no").eq("id", person).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const patients = p ? [] : await patientOptions(supabase);

  return (
    <div className="flex flex-col gap-6">
      <Link href={p ? `/dashboard/patients/${p.id}` : "/dashboard/billing"} className="flex w-fit items-center gap-2 text-sm text-ink-soft hover:text-plum">
        <ArrowLeft className="size-4" /> {p ? p.full_name : "Billing"}
      </Link>
      <PageHeader eyebrow={p ? `Invoice · ${patientNo(p.patient_no)}` : "Invoice"} title={p ? `New invoice for ${p.full_name}` : "New invoice"}
        description="Add services or a package, take an advance and set monthly instalments if needed." />
      <Panel>
        <InvoiceForm personId={p?.id} patients={patients} packages={packages ?? []} />
      </Panel>
    </div>
  );
}
