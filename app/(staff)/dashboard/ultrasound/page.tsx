import Link from "next/link";
import { ListSkeleton } from "@/components/app/skeletons";
import { Suspense } from "react";
import { Plus } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, Panel } from "@/components/app/panel";
import { StatusChip } from "@/components/app/status-chip";
import { Tx } from "@/components/i18n/lang";
import { buttonVariants } from "@/components/ui/button";
import { requireClinicalAccess, ULTRASOUND_WRITE_ROLES } from "@/lib/auth/guards";
import { formatDate } from "@/lib/labels";
import { patientNo } from "@/lib/patients";
import { createClient } from "@/lib/supabase/server";
import { reportNo, STUDY_LABEL, US_STATUS_LABEL, US_STATUS_TONE } from "@/lib/ultrasound";
import { cn } from "cn";

export const metadata = { title: "Ultrasound" };

type Search = Promise<{ status?: string }>;
const VIEWS = [
  { key: "all", label: "All" },
  { key: "draft", label: "Drafts" },
  { key: "finalized", label: "Finalized" },
  { key: "delivered", label: "Shared" },
] as const;

export default function UltrasoundPage({ searchParams }: { searchParams: Search }) {
  return (
    <>
      <PageHeader
        eyebrow="Ultrasound"
        title="Ultrasound reports"
        description="Enter the scan details, finalize, then share the report with the patient on WhatsApp."
        actions={<Suspense fallback={null}><NewButton /></Suspense>}
      />
      <Suspense fallback={<ListSkeleton />}>
        <List searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function NewButton() {
  const ctx = await requireClinicalAccess();
  if (!ULTRASOUND_WRITE_ROLES.includes(ctx.staff.role)) return null;
  return (
    <Link href="/dashboard/ultrasound/new" className={buttonVariants({ className: "h-11 rounded-full px-5 text-base" })}>
      <Plus className="size-4" /> <Tx>New report</Tx>
    </Link>
  );
}

async function List({ searchParams }: { searchParams: Search }) {
  await requireClinicalAccess();
  const { status = "all" } = await searchParams;
  const supabase = await createClient(); // RLS: clinical roles, own clinic only
  let q = supabase.from("ultrasound_reports")
    .select("id, report_no, study_type, scan_date, status, impression, persons(full_name, patient_no)")
    .order("scan_date", { ascending: false }).order("report_no", { ascending: false }).limit(300);
  if (status !== "all" && VIEWS.some((v) => v.key === status)) q = q.eq("status", status);
  const { data } = await q;
  const rows = data ?? [];
  return (
    <div className="flex flex-col gap-4">
      <nav className="flex flex-wrap gap-2">
        {VIEWS.map((v) => (
          <Link key={v.key} href={v.key === "all" ? "/dashboard/ultrasound" : `/dashboard/ultrasound?status=${v.key}`}
            className={cn("rounded-full px-4 py-1.5 text-sm font-medium ring-1 ring-border", status === v.key ? "bg-plum text-cream" : "bg-paper text-plum hover:bg-blush")}>
            <Tx>{v.label}</Tx>
          </Link>
        ))}
      </nav>
      <Panel bodyClassName="p-0">
        {rows.length === 0 ? (
          <EmptyState title="No ultrasound reports yet">
            <Tx>Reports you enter appear here.</Tx>
          </EmptyState>
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((r) => {
              const p = Array.isArray(r.persons) ? r.persons[0] : r.persons;
              return (
                <li key={r.id}>
                  <Link href={`/dashboard/ultrasound/${r.id}`} className="flex flex-col gap-1 px-5 py-4 hover:bg-blush/40 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="font-semibold text-plum">{p?.full_name} <span className="font-mono text-xs text-ink-soft">{p ? patientNo(p.patient_no) : ""}</span></p>
                      <p className="text-sm text-ink-soft">
                        <span className="font-mono">{reportNo(r.report_no)}</span> · <Tx>{STUDY_LABEL[r.study_type]}</Tx> · {formatDate(r.scan_date)}
                      </p>
                      {r.impression && <p className="line-clamp-1 text-sm text-plum">{r.impression}</p>}
                    </div>
                    <StatusChip tone={US_STATUS_TONE[r.status]}>{US_STATUS_LABEL[r.status]}</StatusChip>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}
