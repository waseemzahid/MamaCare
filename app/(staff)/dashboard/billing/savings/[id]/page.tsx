import Link from "next/link";
import { ListSkeleton } from "@/components/app/skeletons";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { cn } from "cn";
import { CloseSavingsForm, DepositForm, UseSavingsForm, VoidPaymentForm } from "@/components/billing/billing-forms";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, Panel } from "@/components/app/panel";
import { StatCard } from "@/components/app/stat-card";
import { StatusChip } from "@/components/app/status-chip";
import { UpgradeNotice } from "@/components/app/upgrade-notice";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { clinicHasPro, isAdmin, requireBilling } from "@/lib/auth/guards";
import { formatRs, nextSavingsDate, PAYMENT_METHOD_LABEL, savingsExpected } from "@/lib/billing";
import { formatDate } from "@/lib/labels";
import { patientNo } from "@/lib/patients";
import { pkToday } from "@/lib/pregnancy";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Savings plan" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string; deposit_failed?: string }> };

export default function SavingsPage(props: Props) {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <Savings {...props} />
    </Suspense>
  );
}

async function Savings({ params, searchParams }: Props) {
  const ctx = await requireBilling();
  if (!(await clinicHasPro())) return <UpgradeNotice feature="Billing" />;
  const admin = isAdmin(ctx);
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient(); // RLS: own clinic only
  const { data: plan } = await supabase
    .from("savings_plans")
    .select("id, person_id, target_amount, monthly_amount, start_on, status, notes, persons(full_name, patient_no)")
    .eq("id", id)
    .maybeSingle();
  if (!plan) notFound();
  const [{ data: pays }, { data: invoices }] = await Promise.all([
    supabase.from("payments").select("id, receipt_no, paid_on, amount, method, invoice_id, voided, voided_reason, invoices(invoice_no)")
      .eq("savings_plan_id", id).order("created_at"),
    supabase.from("invoices").select("id, invoice_no, total, paid").eq("person_id", plan.person_id).eq("status", "open").order("issued_on"),
  ]);
  const p = Array.isArray(plan.persons) ? plan.persons[0] : plan.persons;
  const today = pkToday();
  const live = (pays ?? []).filter((x) => !x.voided);
  const deposited = live.filter((x) => !x.invoice_id).reduce((s, x) => s + x.amount, 0);
  const used = live.filter((x) => x.invoice_id).reduce((s, x) => s + x.amount, 0);
  const balance = deposited - used;
  const expected = savingsExpected(plan.start_on, plan.monthly_amount, plan.target_amount, today);
  const pct = Math.min(100, Math.round((deposited / plan.target_amount) * 100));

  return (
    <div className="flex flex-col gap-6">
      <Link href="/dashboard/billing?tab=savings" className="flex w-fit items-center gap-2 text-sm text-ink-soft hover:text-plum"><ArrowLeft className="size-4" /> Savings plans</Link>
      <PageHeader
        eyebrow="Delivery savings plan"
        title={p?.full_name ?? "Savings plan"}
        description={<>Started {formatDate(plan.start_on)} · {formatRs(plan.monthly_amount)} a month · <Link href={`/dashboard/patients/${plan.person_id}`} className="hover:underline">{p ? patientNo(p.patient_no) : ""}</Link></>}
        actions={plan.status !== "active" ? <StatusChip tone="neutral">Closed</StatusChip> : (balance === 0 || admin) ? <CloseSavingsForm planId={plan.id} refund={balance > 0} /> : undefined}
      />
      {sp.created && <Alert><AlertDescription>Savings plan started.</AlertDescription></Alert>}
      {sp.deposit_failed && <Alert variant="destructive"><AlertDescription>The plan was saved but the first deposit was not. Add it below.</AlertDescription></Alert>}

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Saved now" value={formatRs(balance)} hint={used ? `${formatRs(used)} already used for invoices` : `Target ${formatRs(plan.target_amount)}`} tone="teal" />
        <StatCard label="Deposited" value={`${pct}%`} hint={`${formatRs(deposited)} of ${formatRs(plan.target_amount)}`} tone="blush" />
        <StatCard
          label={plan.status === "active" ? "Next deposit" : "Status"}
          value={plan.status === "active" ? formatDate(nextSavingsDate(plan.start_on, today)) : "Closed"}
          hint={plan.status === "active" ? (deposited < expected ? `Behind by ${formatRs(expected - deposited)}` : "On track") : undefined}
          tone={plan.status === "active" && deposited < expected ? "amber" : "paper"}
        />
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-blush" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Saved towards the target">
        <div className="h-full rounded-full bg-teal" style={{ width: `${pct}%` }} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Panel title="Deposits and use" bodyClassName="p-0">
          {!pays?.length ? <EmptyState title="No deposits yet" /> : (
            <ul className="divide-y divide-border">
              {pays.map((x) => {
                const inv = Array.isArray(x.invoices) ? x.invoices[0] : x.invoices;
                return (
                  <li key={x.id} className={cn("flex flex-wrap items-center justify-between gap-2 px-5 py-3", x.voided && "opacity-60")}>
                    <div>
                      <p className={cn("font-medium", x.invoice_id ? "text-terracotta" : "text-plum", x.voided && "line-through")}>
                        {x.invoice_id ? "− " : "+ "}{formatRs(x.amount)}
                      </p>
                      <p className="text-xs text-ink-soft">
                        Receipt {x.receipt_no} · {formatDate(x.paid_on)} · {x.invoice_id ? <Link href={`/dashboard/billing/invoices/${x.invoice_id}`} className="underline">Used for invoice #{inv?.invoice_no}</Link> : PAYMENT_METHOD_LABEL[x.method]}
                      </p>
                      {x.voided && <p className="text-xs text-danger">Void: {x.voided_reason}</p>}
                    </div>
                    {!x.voided && (
                      <div className="flex items-center gap-3">
                        <a href={`/print/receipt/${x.id}`} target="_blank" className="text-sm font-medium text-teal hover:underline">Receipt</a>
                        {admin && <VoidPaymentForm paymentId={x.id} />}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
        <div className="flex flex-col gap-6">
          {plan.status === "active" && <Panel title="Add a deposit"><DepositForm planId={plan.id} monthly={plan.monthly_amount} /></Panel>}
          <Panel title="Pay an invoice from savings" description={balance > 0 ? `${formatRs(balance)} available` : "Nothing saved yet."}>
            <UseSavingsForm planId={plan.id} invoices={(invoices ?? []).map((i) => ({ id: i.id, label: `Invoice #${i.invoice_no} · balance ${formatRs(i.total - i.paid)}` }))} />
            {!invoices?.length && <p className="mt-2 text-xs text-ink-soft">No open invoice for this patient. <Link href={`/dashboard/billing/invoices/new?person=${plan.person_id}`} className="underline">Make one</Link>.</p>}
          </Panel>
          {plan.notes && <Panel title="Note"><p className="text-sm text-plum">{plan.notes}</p></Panel>}
        </div>
      </div>
    </div>
  );
}
