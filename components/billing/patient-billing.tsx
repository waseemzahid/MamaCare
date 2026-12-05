import Link from "next/link";
import { PiggyBank, Receipt } from "lucide-react";
import { Panel } from "@/components/app/panel";
import { StatusChip } from "@/components/app/status-chip";
import { formatRs, INVOICE_STATUS_LABEL, INVOICE_STATUS_TONE } from "@/lib/billing";
import { formatDate } from "@/lib/labels";
import { createClient } from "@/lib/supabase/server";

/** Billing summary on a patient's profile (front desk, Pro plan). RLS limits it to the caller's clinic. */
export async function PatientBilling({ personId }: { personId: string }) {
  const supabase = await createClient();
  const [{ data: invoices }, { data: plans }, { data: pays }] = await Promise.all([
    supabase.from("invoices").select("id, invoice_no, issued_on, total, paid, status").eq("person_id", personId).order("issued_on", { ascending: false }).limit(10),
    supabase.from("savings_plans").select("id, status, target_amount").eq("person_id", personId).order("created_at", { ascending: false }).limit(3),
    supabase.from("payments").select("savings_plan_id, invoice_id, amount").eq("person_id", personId).not("savings_plan_id", "is", null).eq("voided", false),
  ]);
  const balance = (invoices ?? []).filter((i) => i.status === "open").reduce((s, i) => s + i.total - i.paid, 0);
  const saved = (planId: string) => (pays ?? []).filter((p) => p.savings_plan_id === planId).reduce((s, p) => s + (p.invoice_id ? -p.amount : p.amount), 0);

  return (
    <Panel
      title={<span className="flex items-center gap-2"><Receipt className="size-5 text-terracotta" /> Billing</span>}
      description={balance > 0 ? `${formatRs(balance)} still to pay` : "Nothing owed"}
    >
      {invoices?.length ? (
        <ul className="mb-4 flex flex-col gap-2">
          {invoices.map((i) => (
            <li key={i.id}>
              <Link href={`/dashboard/billing/invoices/${i.id}`} className="flex items-center justify-between rounded-xl bg-cream px-3 py-2 text-sm ring-1 ring-border hover:bg-blush/50">
                <span>
                  <span className="font-medium text-plum">Invoice #{i.invoice_no} · {formatRs(i.total)}</span>
                  <span className="block text-xs text-ink-soft">{formatDate(i.issued_on)}{i.status === "open" ? ` · balance ${formatRs(i.total - i.paid)}` : ""}</span>
                </span>
                <StatusChip tone={INVOICE_STATUS_TONE[i.status as keyof typeof INVOICE_STATUS_TONE]}>{INVOICE_STATUS_LABEL[i.status]}</StatusChip>
              </Link>
            </li>
          ))}
        </ul>
      ) : <p className="mb-4 text-sm text-muted-foreground">No invoices yet.</p>}
      {plans?.map((s) => (
        <Link key={s.id} href={`/dashboard/billing/savings/${s.id}`} className="mb-3 flex items-center justify-between rounded-xl bg-teal-soft px-3 py-2 text-sm hover:opacity-90">
          <span className="flex items-center gap-2 font-medium text-teal"><PiggyBank className="size-4" /> Savings plan · {formatRs(saved(s.id))} saved</span>
          <span className="text-xs text-teal">{s.status === "closed" ? "Closed" : `of ${formatRs(s.target_amount)}`}</span>
        </Link>
      ))}
      <div className="flex flex-wrap gap-3 text-sm">
        <Link href={`/dashboard/billing/invoices/new?person=${personId}`} className="font-medium text-teal hover:underline">New invoice</Link>
        {!plans?.some((s) => s.status === "active") && (
          <Link href={`/dashboard/billing/savings/new?person=${personId}`} className="font-medium text-teal hover:underline">Start a delivery savings plan</Link>
        )}
      </div>
    </Panel>
  );
}
