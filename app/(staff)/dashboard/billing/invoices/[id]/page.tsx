import Link from "next/link";
import { ListSkeleton } from "@/components/app/skeletons";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, MessageCircle, Printer } from "lucide-react";
import { cn } from "cn";
import { CancelInvoiceForm, PaymentForm, VoidPaymentForm } from "@/components/billing/billing-forms";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, Panel } from "@/components/app/panel";
import { StatusChip } from "@/components/app/status-chip";
import { UpgradeNotice } from "@/components/app/upgrade-notice";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { clinicHasPro, isAdmin, requireBilling } from "@/lib/auth/guards";
import {
  asInstalments, asItems, formatRs, INSTALMENT_STATE_LABEL, INSTALMENT_STATE_TONE, INVOICE_STATUS_LABEL, INVOICE_STATUS_TONE,
  instalmentRows, PAYMENT_METHOD_LABEL,
} from "@/lib/billing";
import { formatDate } from "@/lib/labels";
import { patientNo } from "@/lib/patients";
import { pkToday } from "@/lib/pregnancy";
import { createClient } from "@/lib/supabase/server";
import { whatsappUrl } from "@/lib/whatsapp";

export const metadata = { title: "Invoice" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string; payment_failed?: string }> };

export default function InvoicePage(props: Props) {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <Invoice {...props} />
    </Suspense>
  );
}

async function Invoice({ params, searchParams }: Props) {
  const ctx = await requireBilling();
  if (!(await clinicHasPro())) return <UpgradeNotice feature="Billing" />;
  const admin = isAdmin(ctx);
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient(); // RLS: own clinic only
  const { data: inv } = await supabase
    .from("invoices")
    .select("id, invoice_no, person_id, issued_on, items, instalments, subtotal, discount, total, paid, status, notes, cancelled_reason, persons(full_name, patient_no, phone)")
    .eq("id", id)
    .maybeSingle();
  if (!inv) notFound();
  const [{ data: payments }, { data: clinic }, { data: plans }] = await Promise.all([
    supabase.from("payments").select("id, receipt_no, paid_on, amount, method, reference, voided, voided_reason, savings_plan_id").eq("invoice_id", id).order("created_at"),
    supabase.from("clinics").select("name").eq("id", ctx.clinic.id).maybeSingle(),
    supabase.from("savings_plans").select("id").eq("person_id", inv.person_id).eq("status", "active").limit(1),
  ]);
  const p = Array.isArray(inv.persons) ? inv.persons[0] : inv.persons;
  const today = pkToday();
  const balance = inv.total - inv.paid;
  const items = asItems(inv.items);
  const plan = instalmentRows(asInstalments(inv.instalments), inv.paid, today);
  const nextDue = plan.find((r) => r.state !== "paid");
  const share = whatsappUrl(
    p?.phone,
    `Assalam-o-Alaikum. ${clinic?.name ?? "Clinic"}: invoice #${inv.invoice_no} for ${p?.full_name}. Total ${formatRs(inv.total)}, paid ${formatRs(inv.paid)}, balance ${formatRs(balance)}.`
      + (nextDue ? ` Next instalment ${formatRs(nextDue.amount - nextDue.covered)} on ${formatDate(nextDue.due_on)}.` : ""),
  );

  return (
    <div className="flex flex-col gap-6">
      <Link href="/dashboard/billing" className="flex w-fit items-center gap-2 text-sm text-ink-soft hover:text-plum"><ArrowLeft className="size-4" /> Billing</Link>
      <PageHeader
        eyebrow={`Invoice #${inv.invoice_no}`}
        title={p?.full_name ?? "Invoice"}
        description={<>Issued {formatDate(inv.issued_on)} · <Link href={`/dashboard/patients/${inv.person_id}`} className="hover:underline">{p ? patientNo(p.patient_no) : ""}</Link></>}
        actions={
          <>
            <a href={`/print/invoice/${inv.id}`} target="_blank" className={buttonVariants({ variant: "outline", className: "h-11 rounded-full px-5" })}><Printer className="size-4" /> Print / PDF</a>
            {share && inv.status !== "cancelled" && <a href={share} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline", className: "h-11 rounded-full px-5" })}><MessageCircle className="size-4" /> WhatsApp</a>}
          </>
        }
      />
      {sp.created && <Alert><AlertDescription>Invoice saved.</AlertDescription></Alert>}
      {sp.payment_failed && <Alert variant="destructive"><AlertDescription>The invoice was saved but the money received was not. Record it below.</AlertDescription></Alert>}

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="flex flex-col gap-6">
          <Panel title="Items" actions={<StatusChip tone={INVOICE_STATUS_TONE[inv.status as keyof typeof INVOICE_STATUS_TONE]}>{INVOICE_STATUS_LABEL[inv.status]}</StatusChip>} bodyClassName="p-0">
            <table className="w-full text-left text-sm">
              <thead className="bg-cream text-xs text-ink-soft"><tr><th className="px-5 py-2 font-medium">Item</th><th className="px-2 py-2 text-right font-medium">Qty</th><th className="px-2 py-2 text-right font-medium">Price</th><th className="px-5 py-2 text-right font-medium">Amount</th></tr></thead>
              <tbody className="divide-y divide-border">
                {items.map((it, i) => (
                  <tr key={i}><td className="px-5 py-2 text-plum">{it.name}</td><td className="px-2 py-2 text-right">{it.qty}</td><td className="px-2 py-2 text-right">{formatRs(it.unit_price)}</td><td className="px-5 py-2 text-right font-medium text-plum">{formatRs(it.qty * it.unit_price)}</td></tr>
                ))}
              </tbody>
              <tfoot className="text-sm">
                {inv.discount > 0 && <tr><td colSpan={3} className="px-5 py-1 text-right text-ink-soft">Discount</td><td className="px-5 py-1 text-right">− {formatRs(inv.discount)}</td></tr>}
                <tr className="border-t border-border"><td colSpan={3} className="px-5 py-2 text-right font-semibold text-plum">Total</td><td className="px-5 py-2 text-right font-semibold text-plum">{formatRs(inv.total)}</td></tr>
                <tr><td colSpan={3} className="px-5 py-1 text-right text-ink-soft">Paid</td><td className="px-5 py-1 text-right text-teal">{formatRs(inv.paid)}</td></tr>
                <tr><td colSpan={3} className="px-5 pt-1 pb-3 text-right font-semibold text-plum">Balance</td><td className="px-5 pt-1 pb-3 text-right font-display text-xl font-semibold text-plum">{formatRs(balance)}</td></tr>
              </tfoot>
            </table>
            {inv.notes && <p className="border-t border-border px-5 py-3 text-sm text-ink-soft">{inv.notes}</p>}
            {inv.status === "cancelled" && <p className="border-t border-border px-5 py-3 text-sm text-danger">Cancelled: {inv.cancelled_reason}</p>}
          </Panel>

          {plan.length > 0 && (
            <Panel title="Instalment plan" description="Payments are applied to instalments in order." bodyClassName="p-0">
              <ul className="divide-y divide-border">
                {plan.map((r, i) => (
                  <li key={i} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                    <span className="text-plum">{i + 1}. {formatDate(r.due_on)}</span>
                    <span className="flex items-center gap-3">
                      <span className="font-medium text-plum">{formatRs(r.amount)}</span>
                      {r.state === "part" && <span className="text-xs text-ink-soft">{formatRs(r.covered)} paid</span>}
                      <StatusChip tone={INSTALMENT_STATE_TONE[r.state]}>{INSTALMENT_STATE_LABEL[r.state]}</StatusChip>
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          <Panel title="Payments" bodyClassName="p-0">
            {!payments?.length ? <EmptyState title="No payments yet" /> : (
              <ul className="divide-y divide-border">
                {payments.map((pay) => (
                  <li key={pay.id} className={cn("flex flex-wrap items-center justify-between gap-2 px-5 py-3", pay.voided && "opacity-60")}>
                    <div>
                      <p className={cn("font-medium text-plum", pay.voided && "line-through")}>{formatRs(pay.amount)}</p>
                      <p className="text-xs text-ink-soft">Receipt {pay.receipt_no} · {formatDate(pay.paid_on)} · {PAYMENT_METHOD_LABEL[pay.method]}{pay.reference ? ` · ${pay.reference}` : ""}</p>
                      {pay.voided && <p className="text-xs text-danger">Void: {pay.voided_reason}</p>}
                    </div>
                    {!pay.voided && (
                      <div className="flex items-center gap-3">
                        <a href={`/print/receipt/${pay.id}`} target="_blank" className="text-sm font-medium text-teal hover:underline">Receipt</a>
                        {admin && <VoidPaymentForm paymentId={pay.id} />}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <div className="flex flex-col gap-6">
          {inv.status === "open" && (
            <Panel title="Record a payment" description={`Balance ${formatRs(balance)}`}>
              <PaymentForm invoiceId={inv.id} balance={nextDue ? Math.min(balance, nextDue.amount - nextDue.covered) : balance} />
              {plans?.[0] && (
                <p className="mt-4 rounded-xl bg-blush px-3 py-2 text-sm text-plum">
                  This patient has a delivery savings plan. <Link href={`/dashboard/billing/savings/${plans[0].id}`} className="font-semibold underline">Use the savings</Link> to pay this invoice.
                </p>
              )}
            </Panel>
          )}
          {admin && inv.status !== "cancelled" && inv.paid === 0 && (
            <Panel title="Cancel" description="For an invoice made by mistake. It stays on record.">
              <CancelInvoiceForm invoiceId={inv.id} />
            </Panel>
          )}
          {admin && inv.paid > 0 && inv.status !== "cancelled" && (
            <p className="px-1 text-xs text-ink-soft">To cancel this invoice, void its payments first.</p>
          )}
        </div>
      </div>
    </div>
  );
}
