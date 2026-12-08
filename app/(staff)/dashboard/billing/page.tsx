import Link from "next/link";
import { ListSkeleton } from "@/components/app/skeletons";
import { Suspense } from "react";
import { cn } from "cn";
import { CommissionForm, CommissionReceivedButton, PackageForm } from "@/components/billing/billing-forms";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, Panel } from "@/components/app/panel";
import { StatCard } from "@/components/app/stat-card";
import { StatusChip } from "@/components/app/status-chip";
import { UpgradeNotice } from "@/components/app/upgrade-notice";
import { buttonVariants } from "@/components/ui/button";
import { clinicHasPro, isAdmin, requireBilling } from "@/lib/auth/guards";
import {
  asInstalments, formatRs, instalmentRows, PACKAGE_KIND_LABEL, PAYMENT_METHOD_LABEL,
  REFERRAL_KIND_LABEL, savingsExpected,
} from "@/lib/billing";
import { formatDate } from "@/lib/labels";
import { patientOptions } from "@/lib/patient-lookup";
import { patientNo } from "@/lib/patients";
import { addDays, pkToday } from "@/lib/pregnancy";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Billing" };

type Search = Promise<{ tab?: string }>;
type Person = { full_name: string; patient_no: number };
const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v);

export default function BillingPage({ searchParams }: { searchParams: Search }) {
  return (
    <>
      <PageHeader
        eyebrow="Billing"
        title="Invoices and payments"
        description="Packages, advances, instalments and the delivery savings plan. Every payment gets a numbered receipt."
        actions={
          <>
            <Link href="/dashboard/billing/savings/new" className={buttonVariants({ variant: "outline", className: "h-11 rounded-full px-5" })}>New savings plan</Link>
            <Link href="/dashboard/billing/invoices/new" className={buttonVariants({ className: "h-11 rounded-full px-5" })}>New invoice</Link>
          </>
        }
      />
      <Suspense fallback={<ListSkeleton />}>
        <Billing searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Billing({ searchParams }: { searchParams: Search }) {
  const ctx = await requireBilling();
  if (!(await clinicHasPro())) return <UpgradeNotice feature="Billing" />;
  const admin = isAdmin(ctx);
  const sp = await searchParams;
  const tabs = [
    { k: "invoices", l: "Balance due" },
    { k: "payments", l: "Payments" },
    { k: "savings", l: "Savings plans" },
    { k: "prices", l: "Price list" },
    ...(admin ? [{ k: "commissions", l: "Commissions" }] : []),
  ];
  const tab = tabs.some((t) => t.k === sp.tab) ? sp.tab! : "invoices";
  const today = pkToday();
  const supabase = await createClient(); // RLS: front desk of this clinic only

  const [{ data: todays }, { data: open }] = await Promise.all([
    supabase.from("payments").select("amount, method").eq("paid_on", today).eq("voided", false).is("savings_plan_id", null),
    supabase.from("invoices").select("id, invoice_no, person_id, issued_on, total, paid, instalments, persons(full_name, patient_no)")
      .eq("status", "open").order("issued_on", { ascending: false }).limit(500),
  ]);
  const { data: todaysDeposits } = await supabase.from("payments").select("amount").eq("paid_on", today).eq("voided", false).is("invoice_id", null);
  const collected = (todays ?? []).reduce((s, p) => s + p.amount, 0) + (todaysDeposits ?? []).reduce((s, p) => s + p.amount, 0);
  const outstanding = (open ?? []).reduce((s, i) => s + i.total - i.paid, 0);
  const dueSoon = (open ?? []).flatMap((i) =>
    instalmentRows(asInstalments(i.instalments), i.paid, today)
      .filter((r) => r.state === "overdue" || (r.state !== "paid" && r.due_on <= addDays(today, 7)))
      .map((r) => ({ ...r, invoice: i })),
  );

  const tabNav = (
    <nav className="flex flex-wrap gap-2">
      {tabs.map((t) => (
        <Link key={t.k} href={`/dashboard/billing?tab=${t.k}`}
          className={cn("rounded-full px-4 py-1.5 text-sm font-medium ring-1", tab === t.k ? "bg-plum text-white ring-plum" : "bg-paper text-ink-soft ring-border hover:text-plum")}>
          {t.l}
        </Link>
      ))}
    </nav>
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-4">
        <StatCard label="Collected today" value={formatRs(collected)} hint="Payments and deposits" tone="teal" />
        <StatCard label="Balance due" value={formatRs(outstanding)} hint={`${open?.length ?? 0} open invoices`} tone="amber" />
        <StatCard label="Instalments due" value={dueSoon.length} hint="Overdue or in the next 7 days" tone="blush" />
        <StatCard label="Payments today" value={todays?.length ?? 0} hint="Receipts issued" tone="paper" />
      </div>
      {tabNav}
      {tab === "invoices" && <OpenInvoices open={open ?? []} dueSoon={dueSoon} today={today} />}
      {tab === "payments" && <Payments />}
      {tab === "savings" && <Savings today={today} />}
      {tab === "prices" && <Prices admin={admin} />}
      {tab === "commissions" && admin && <Commissions />}
    </div>
  );
}

type OpenRow = { id: string; invoice_no: number; person_id: string; issued_on: string; total: number; paid: number; instalments: unknown; persons: Person | Person[] | null };

function OpenInvoices({ open, dueSoon, today }: {
  open: OpenRow[]; today: string;
  dueSoon: (ReturnType<typeof instalmentRows>[number] & { invoice: OpenRow })[];
}) {
  return (
    <>
      {dueSoon.length > 0 && (
        <Panel title={`Instalments to collect (${dueSoon.length})`} description="Overdue or due in the next 7 days. Reminders are on the Reminders page." bodyClassName="p-0">
          <ul className="divide-y divide-border">
            {dueSoon.map((r, i) => {
              const p = one(r.invoice.persons);
              return (
                <li key={i} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                  <div>
                    <Link href={`/dashboard/billing/invoices/${r.invoice.id}`} className="font-medium text-plum hover:underline">{p?.full_name}</Link>
                    <p className="text-sm text-ink-soft">Invoice {r.invoice.invoice_no} · due {formatDate(r.due_on)}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-semibold text-plum">{formatRs(r.amount - r.covered)}</span>
                    <StatusChip tone={r.state === "overdue" ? "danger" : "warning"}>{r.state === "overdue" ? "Overdue" : r.due_on === today ? "Due today" : "Due soon"}</StatusChip>
                  </div>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}
      <Panel title={`Invoices with a balance (${open.length})`} bodyClassName="p-0">
        {open.length === 0 ? <EmptyState title="Nothing owed">Every invoice is paid. New invoices appear here until they are paid in full.</EmptyState> : (
          <table className="w-full text-left text-sm">
            <thead className="bg-cream text-xs text-ink-soft">
              <tr><th className="px-5 py-2 font-medium">No.</th><th className="px-2 py-2 font-medium">Patient</th><th className="px-2 py-2 font-medium">Date</th><th className="px-2 py-2 text-right font-medium">Total</th><th className="px-5 py-2 text-right font-medium">Balance</th></tr>
            </thead>
            <tbody className="divide-y divide-border">
              {open.map((i) => {
                const p = one(i.persons);
                return (
                  <tr key={i.id} className="hover:bg-cream/60">
                    <td className="px-5 py-3"><Link href={`/dashboard/billing/invoices/${i.id}`} className="font-mono text-plum hover:underline">#{i.invoice_no}</Link></td>
                    <td className="px-2 py-3"><Link href={`/dashboard/billing/invoices/${i.id}`} className="font-medium text-plum hover:underline">{p?.full_name}</Link><span className="ml-2 text-xs text-ink-soft">{p ? patientNo(p.patient_no) : ""}</span></td>
                    <td className="px-2 py-3 text-ink-soft">{formatDate(i.issued_on)}</td>
                    <td className="px-2 py-3 text-right text-ink-soft">{formatRs(i.total)}</td>
                    <td className="px-5 py-3 text-right font-semibold text-plum">{formatRs(i.total - i.paid)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}

async function Payments() {
  const supabase = await createClient();
  const { data } = await supabase
    .from("payments")
    .select("id, receipt_no, paid_on, amount, method, voided, invoice_id, savings_plan_id, persons(full_name, patient_no), invoices(invoice_no)")
    .order("created_at", { ascending: false })
    .limit(100);
  return (
    <Panel title="Recent payments" description="Last 100 receipts, newest first." bodyClassName="p-0">
      {!data?.length ? <EmptyState title="No payments yet" /> : (
        <ul className="divide-y divide-border">
          {data.map((p) => {
            const person = one(p.persons as Person | Person[] | null);
            const inv = one(p.invoices as { invoice_no: number } | { invoice_no: number }[] | null);
            const what = p.method === "savings" ? `Savings moved to invoice #${inv?.invoice_no}` : p.invoice_id ? `Invoice #${inv?.invoice_no}` : "Savings deposit";
            return (
              <li key={p.id} className={cn("flex flex-wrap items-center justify-between gap-2 px-5 py-3", p.voided && "opacity-60")}>
                <div>
                  <p className="font-medium text-plum">{person?.full_name} <span className="text-xs text-ink-soft">{person ? patientNo(person.patient_no) : ""}</span></p>
                  <p className="text-sm text-ink-soft">Receipt {p.receipt_no} · {formatDate(p.paid_on)} · {what} · {PAYMENT_METHOD_LABEL[p.method]}</p>
                </div>
                <div className="flex items-center gap-3">
                  <span className={cn("font-semibold text-plum", p.voided && "line-through")}>{formatRs(p.amount)}</span>
                  {p.voided ? <StatusChip tone="neutral">Void</StatusChip> : <a href={`/print/receipt/${p.id}`} target="_blank" className="text-sm font-medium text-teal hover:underline">Receipt</a>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

async function Savings({ today }: { today: string }) {
  const supabase = await createClient();
  const [{ data: plans }, { data: pays }] = await Promise.all([
    supabase.from("savings_plans").select("id, person_id, target_amount, monthly_amount, start_on, status, persons(full_name, patient_no)")
      .order("status").order("created_at", { ascending: false }).limit(300),
    supabase.from("payments").select("savings_plan_id, invoice_id, amount").not("savings_plan_id", "is", null).eq("voided", false).limit(5000),
  ]);
  const saved = new Map<string, number>();
  for (const p of pays ?? []) saved.set(p.savings_plan_id!, (saved.get(p.savings_plan_id!) ?? 0) + (p.invoice_id ? -p.amount : p.amount));
  return (
    <Panel title="Delivery savings plans" description="Monthly deposits towards the delivery. Saved money can pay the delivery invoice." bodyClassName="p-0">
      {!plans?.length ? <EmptyState title="No savings plans yet">Start one from a mother&apos;s profile or the New savings plan button.</EmptyState> : (
        <ul className="divide-y divide-border">
          {plans.map((s) => {
            const p = one(s.persons as Person | Person[] | null);
            const bal = saved.get(s.id) ?? 0;
            const behind = s.status === "active" && bal < savingsExpected(s.start_on, s.monthly_amount, s.target_amount, today);
            return (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                <div>
                  <Link href={`/dashboard/billing/savings/${s.id}`} className="font-medium text-plum hover:underline">{p?.full_name}</Link>
                  <p className="text-sm text-ink-soft">{formatRs(s.monthly_amount)} a month · target {formatRs(s.target_amount)}</p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-semibold text-plum">{formatRs(bal)} saved</span>
                  {s.status === "closed" ? <StatusChip tone="neutral">Closed</StatusChip> : behind ? <StatusChip tone="warning">Behind</StatusChip> : <StatusChip tone="success">On track</StatusChip>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

async function Prices({ admin }: { admin: boolean }) {
  const supabase = await createClient();
  const { data } = await supabase.from("packages").select("id, name, kind, price, description, active").order("active", { ascending: false }).order("kind", { ascending: false }).order("name");
  return (
    <Panel title="Price list" description={admin ? "Services and packages offered when making an invoice. Prices can still be changed on each invoice." : "Set by the Clinic Admin."}>
      <div className="flex flex-col gap-4">
        {admin && <PackageForm />}
        {!data?.length ? <EmptyState title="No prices yet">{admin ? "Add your consultation fee, ultrasound and delivery packages." : "Ask the Clinic Admin to add the clinic's prices."}</EmptyState> : admin ? (
          <div className="flex flex-col gap-3 border-t border-border pt-4">
            {data.map((p) => <PackageForm key={p.id} pkg={p} />)}
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {data.filter((p) => p.active).map((p) => (
              <li key={p.id} className="flex items-center justify-between py-2">
                <span className="text-plum">{p.name} <span className="text-xs text-ink-soft">{PACKAGE_KIND_LABEL[p.kind]}</span></span>
                <span className="font-semibold text-plum">{formatRs(p.price)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}

async function Commissions() {
  const supabase = await createClient(); // RLS: Clinic Admin only
  const [{ data }, patients] = await Promise.all([
    supabase.from("referral_commissions").select("id, partner_name, kind, test_name, referred_on, amount, received_on, persons(full_name)").order("referred_on", { ascending: false }).limit(200),
    patientOptions(supabase),
  ]);
  const pending = (data ?? []).filter((c) => !c.received_on).reduce((s, c) => s + c.amount, 0);
  const received = (data ?? []).filter((c) => c.received_on).reduce((s, c) => s + c.amount, 0);
  return (
    <>
      <Panel title="Record a referral commission" description="Lab and ultrasound referral commissions. Only the Clinic Admin sees this.">
        <CommissionForm patients={patients} />
      </Panel>
      <Panel title="Commissions" description={`${formatRs(received)} received · ${formatRs(pending)} still to receive`} bodyClassName="p-0">
        {!data?.length ? <EmptyState title="Nothing recorded yet" /> : (
          <ul className="divide-y divide-border">
            {data.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                <div>
                  <p className="font-medium text-plum">{c.partner_name} <span className="text-xs text-ink-soft">{REFERRAL_KIND_LABEL[c.kind]}</span></p>
                  <p className="text-sm text-ink-soft">{formatDate(c.referred_on)}{c.test_name ? ` · ${c.test_name}` : ""}{one(c.persons as { full_name: string } | { full_name: string }[] | null)?.full_name ? ` · ${one(c.persons as { full_name: string }[])?.full_name}` : ""}</p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-semibold text-plum">{formatRs(c.amount)}</span>
                  <StatusChip tone={c.received_on ? "success" : "warning"}>{c.received_on ? `Received ${formatDate(c.received_on)}` : "To receive"}</StatusChip>
                  <CommissionReceivedButton id={c.id} received={Boolean(c.received_on)} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}

