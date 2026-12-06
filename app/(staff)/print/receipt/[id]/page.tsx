import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PrintField, PrintSheet } from "@/components/app/print-sheet";
import { requireBilling } from "@/lib/auth/guards";
import { formatRs, PAYMENT_METHOD_LABEL } from "@/lib/billing";
import { formatDate } from "@/lib/labels";
import { patientNo } from "@/lib/patients";
import { createClient } from "@/lib/supabase/server";
import { ThermalPrint } from "@/components/print/thermal-print";
import { formatPkPhone } from "@/lib/validation/pk";


export const metadata = { title: "Receipt" };

type Props = { params: Promise<{ id: string }> };

export default function ReceiptPrintPage(props: Props) {
  return <Suspense fallback={null}><ReceiptPrint {...props} /></Suspense>;
}

async function ReceiptPrint({ params }: Props) {
  const ctx = await requireBilling();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient(); // RLS: front desk of this clinic (Pro plan)
  const [{ data: pay }, { data: clinic }] = await Promise.all([
    supabase.from("payments")
      .select("receipt_no, paid_on, amount, method, reference, voided, invoice_id, savings_plan_id, received_by, persons(full_name, patient_no), invoices(invoice_no, total, paid)")
      .eq("id", id).maybeSingle(),
    supabase.from("clinics").select("name, city, phone").eq("id", ctx.clinic.id).maybeSingle(),
  ]);
  if (!pay) notFound();
  const { data: staff } = pay.received_by
    ? await supabase.from("staff").select("name").eq("user_id", pay.received_by).maybeSingle()
    : { data: null };
  const p = Array.isArray(pay.persons) ? pay.persons[0] : pay.persons;
  const inv = Array.isArray(pay.invoices) ? pay.invoices[0] : pay.invoices;
  const forWhat = pay.method === "savings" ? `Invoice #${inv?.invoice_no} (paid from delivery savings)` : pay.invoice_id ? `Invoice #${inv?.invoice_no}` : "Delivery savings plan deposit";
  const thermal = {
    title: clinic?.name ?? ctx.clinic.name, subtitle: [clinic?.city, clinic?.phone ? formatPkPhone(clinic.phone) : null].filter(Boolean) as string[],
    heading: "PAYMENT RECEIPT", void: Boolean(pay.voided),
    meta: [
      { left: "Receipt no.", right: String(pay.receipt_no) }, { left: "Date", right: formatDate(pay.paid_on) },
      { left: "Patient", right: p ? patientNo(p.patient_no) : "" }, { left: p?.full_name ?? "" }, { left: `For: ${forWhat}` },
    ],
    totals: [
      { left: "AMOUNT", right: formatRs(pay.amount), bold: true },
      { left: "Paid by", right: `${PAYMENT_METHOD_LABEL[pay.method]}${pay.reference ? ` ${pay.reference}` : ""}` },
      ...(inv && pay.invoice_id ? [{ left: "Balance now", right: formatRs(inv.total - inv.paid) }] : []),
      { left: "Received by", right: staff?.name ?? "-" },
    ],
    footer: ["Thank you. Please keep this receipt."], qr: String(pay.receipt_no),
  };
  return (
    <PrintSheet clinic={clinic} title={pay.voided ? "Receipt (VOID)" : "Payment receipt"} toolbar={<ThermalPrint doc={thermal} />}>
      <section className="grid grid-cols-2 gap-3 border-b border-border py-4 text-sm sm:grid-cols-4">
        <PrintField label="Receipt no."><span className="font-mono">{pay.receipt_no}</span></PrintField>
        <PrintField label="Date">{formatDate(pay.paid_on)}</PrintField>
        <PrintField label="Received from"><span className="font-semibold">{p?.full_name}</span></PrintField>
        <PrintField label="Patient no."><span className="font-mono">{p ? patientNo(p.patient_no) : ""}</span></PrintField>
      </section>
      <section className="flex flex-col gap-3 py-6">
        <p className="text-sm text-ink-soft">For</p>
        <p className="text-plum">{forWhat}</p>
        <p className="text-sm text-ink-soft">Amount received</p>
        <p className={pay.voided ? "font-display text-4xl font-semibold text-plum line-through" : "font-display text-4xl font-semibold text-plum"}>{formatRs(pay.amount)}</p>
        <p className="text-sm text-plum">{PAYMENT_METHOD_LABEL[pay.method]}{pay.reference ? ` · Ref. ${pay.reference}` : ""}</p>
        {inv && pay.invoice_id && <p className="text-sm text-ink-soft">Invoice balance now: {formatRs(inv.total - inv.paid)}</p>}
      </section>
      <p className="text-sm text-ink-soft">Received by: {staff?.name ?? "—"}</p>
    </PrintSheet>
  );
}
