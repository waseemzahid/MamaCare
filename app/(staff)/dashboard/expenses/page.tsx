import { Suspense } from "react";
import { cn } from "cn";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, Panel } from "@/components/app/panel";
import { ListSkeleton } from "@/components/app/skeletons";
import { StatusChip } from "@/components/app/status-chip";
import { UpgradeNotice } from "@/components/app/upgrade-notice";
import { AddExpenseForm, VoidExpenseForm } from "@/components/expenses/expense-forms";
import { EXPENSE_LABEL } from "@/lib/analytics";
import { clinicHasPro, requireClinicAdmin } from "@/lib/auth/guards";
import { formatRs } from "@/lib/billing";
import { getT } from "@/lib/i18n/server";
import { formatDate } from "@/lib/labels";
import { pkToday } from "@/lib/pregnancy";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Expenses" };

export default function ExpensesPage() {
  return (
    <>
      <PageHeader eyebrow="Money" title="Expenses" description="Salaries, rent and other running costs. Medicine purchases are counted from the dispensary stock, so do not add them here." />
      <Suspense fallback={<ListSkeleton />}>
        <Expenses />
      </Suspense>
    </>
  );
}

async function Expenses() {
  await requireClinicAdmin();
  if (!(await clinicHasPro())) return <UpgradeNotice feature="Expenses" />;
  const supabase = await createClient(); // RLS: Clinic Admin, own clinic only
  const [{ data: rows }, t] = await Promise.all([
    supabase.from("expenses").select("id, spent_on, category, amount, note, voided, voided_reason")
      .order("spent_on", { ascending: false }).order("created_at", { ascending: false }).limit(200),
    getT(),
  ]);
  return (
    <div className="grid items-start gap-6 xl:grid-cols-[1fr_340px]">
      <Panel title="Latest expenses" description="A wrong entry is voided, never deleted." bodyClassName="p-0" className="order-2 xl:order-1">
        {!rows?.length ? <EmptyState title="No expenses yet">{t("Add your first one to see what is left over in Analytics.")}</EmptyState> : (
          <ul className="divide-y divide-border">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div className={cn("min-w-0", r.voided && "opacity-60")}>
                  <p className="font-medium text-plum">{t(EXPENSE_LABEL[r.category] ?? r.category)}</p>
                  <p className="text-sm text-ink-soft">{formatDate(r.spent_on)}{r.note ? ` · ${r.note}` : ""}{r.voided ? ` · ${r.voided_reason}` : ""}</p>
                </div>
                <div className="flex items-center gap-3">
                  <span className={cn("font-semibold text-plum tabular-nums", r.voided && "line-through opacity-60")}>{formatRs(r.amount)}</span>
                  {r.voided ? <StatusChip tone="danger">Voided</StatusChip> : <VoidExpenseForm id={r.id} />}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel title="Add an expense" className="order-1 xl:order-2"><AddExpenseForm today={pkToday()} /></Panel>
    </div>
  );
}
