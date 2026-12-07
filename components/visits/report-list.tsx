import { FileText } from "lucide-react";
import { ReportScan } from "@/components/ai/report-scan";
import type { LabValue } from "@/lib/ai/lab";
import { doctorToolsOn } from "@/lib/auth/guards";
import { formatDate } from "@/lib/labels";
import { createClient } from "@/lib/supabase/server";
import { cn } from "cn";
import { REPORT_KIND_LABEL } from "@/lib/visits";

type Report = { id: string; title: string; kind: string; report_date: string | null };

/** Uploaded reports with their checked values, and "Read values" for doctors (Week 17). */
export async function ReportList({ reports, className }: { reports: Report[]; className?: string }) {
  if (!reports.length) return null;
  const supabase = await createClient(); // RLS: clinical roles, own clinic
  const [canScan, { data }] = await Promise.all([
    doctorToolsOn(),
    supabase.from("report_extractions").select("report_id, values").in("report_id", reports.map((r) => r.id)).order("created_at", { ascending: true }),
  ]);
  const saved = new Map((data ?? []).map((x) => [x.report_id, x.values as LabValue[]])); // newest wins
  return (
    <ul className={cn("mb-4 flex flex-col gap-1", className)}>
      {reports.map((r) => (
        <li key={r.id}>
          <a href={`/dashboard/reports/${r.id}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-blush/60">
            <FileText className="size-4 text-terracotta" />
            <span className="flex-1 font-medium text-plum">{r.title}</span>
            <span className="text-xs text-ink-soft">{r.report_date ? formatDate(r.report_date) : REPORT_KIND_LABEL[r.kind]}</span>
          </a>
          <ReportScan reportId={r.id} saved={saved.get(r.id)} canScan={canScan} />
        </li>
      ))}
    </ul>
  );
}
