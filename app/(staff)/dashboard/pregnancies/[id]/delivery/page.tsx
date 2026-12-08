import Link from "next/link";
import { ListSkeleton } from "@/components/app/skeletons";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { DeliveryForm } from "@/components/child/child-forms";
import { requireClinicalAccess } from "@/lib/auth/guards";
import { formatGa, gestationalAge, workingEdd } from "@/lib/pregnancy";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Record delivery" };

type Props = { params: Promise<{ id: string }> };

export default function DeliveryPage(props: Props) {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <Delivery {...props} />
    </Suspense>
  );
}

async function Delivery({ params }: Props) {
  await requireClinicalAccess();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const { data: p } = await supabase.from("pregnancies").select("id, status, edd_by_lmp, ultrasound_edd, persons(full_name)").eq("id", id).maybeSingle();
  if (!p) notFound();
  if (p.status !== "active") redirect(`/dashboard/pregnancies/${id}`);
  const mother = Array.isArray(p.persons) ? p.persons[0] : p.persons;
  const { edd } = workingEdd(p);
  return (
    <div className="flex flex-col gap-6">
      <Link href={`/dashboard/pregnancies/${id}`} className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-ink-soft hover:text-plum">
        <ArrowLeft className="size-4" /> Pregnancy record
      </Link>
      <PageHeader eyebrow="Delivery" title={`Record delivery for ${mother?.full_name}`}
        description={edd ? `Gestational age today: ${formatGa(gestationalAge(edd))}.` : undefined} />
      <div className="max-w-4xl"><DeliveryForm pregnancyId={id} motherName={mother?.full_name ?? ""} /></div>
    </div>
  );
}
