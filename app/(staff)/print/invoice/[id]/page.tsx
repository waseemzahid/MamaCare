import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PrintField, PrintSheet } from "@/components/app/print-sheet";
import { requireBilling } from "@/lib/auth/guards";
import { asInstalments, asItems, formatRs, INVOICE_STATUS_LABEL, instalmentRows, INSTALMENT_STATE_LABEL } from "@/lib/billing";
import { formatDate } from "@/lib/labels";
import { patientNo } from "@/lib/patients";
import { pkToday } from "@/lib/pregnancy";
import { createClient } from "@/lib/supabase/server";
import { ThermalPrint } from "@/components/print/thermal-print";
import { formatPkPhone } from "@/lib/validation/pk";


export const metadata = { title: "Invoice" };

type Props = { params: Promise<{ id: string }> };

export default function InvoicePrintPage(props: Props) {
  return <Suspense fallback={null}><InvoicePrint {...props} /></Suspense>;
}

async function InvoicePrint({ params }: Props) {
  const ctx = await requireBilling();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient(); // RLS: front desk of this clinic (Pro plan)
  const [{ data: inv }, { data: clinic }] = await Promise.all([
    supabase.from("invoices").select("invoice_no, issued_on, items, instalments, discount, total, paid, status, persons(full_name, patient_no)").eq("id", id).maybeSingle(),
    supabase.from("clinics").select("name, city, phone").eq("id", ctx.clinic.id).maybeSingle(),
  ]);
  if (!inv) notFound();
  const p = Array.isArray(inv.persons) ? inv.persons[0] : inv.persons;
  const plan = instalmentRows(asInstalments(inv.instalments), inv.paid, pkToday());
  const thermal = {
    title: clinic?.name ?? ctx.clinic.name, subtitle: [clinic?.city, clinic?.phone ? formatPkPhone(clinic.phone) : null].filter(Boolean) as string[],
    heading: "INVOICE", void: inv.status === "cancelled",
    meta: [{ left: "Invoice no.", right: String(inv.invoice_no) }, { left: "Date", right: formatDate(inv.issued_on) }, { left: "Patient", right: p ? patientNo(p.patient_no) : "" }, { left: p?.full_name ?? "" }],
    items: asItems(inv.items).map((it) => ({ name: it.name, qty: it.qty, price: formatRs(it.unit_price), amount: formatRs(it.qty * it.unit_price) })),
    totals: [
      ...(inv.discount > 0 ? [{ left: "Discount", right: `- ${formatRs(inv.discount)}` }] : []),
      { left: "TOTAL", right: formatRs(inv.total), bold: true },
      { left: "Paid", right: formatRs(inv.paid) },
      { left: "BALANCE", right: formatRs(inv.total - inv.paid), bold: true },
    ],
    footer: ["Thank you."], qr: `INV-${inv.invoice_no}`,
  };
  return (
    <PrintSheet clinic={clinic} title={inv.status === "cancelled" ? "Invoice (cancelled)" : "Invoice"} toolbar={<ThermalPrint doc={thermal} />}>
      <section className="grid grid-cols-2 gap-3 border-b border-border py-4 text-sm sm:grid-cols-4">
        <PrintField label="Invoice no."><span className="font-mono">{inv.invoice_no}</span></PrintField>
        <PrintField label="Date">{formatDate(inv.issued_on)}</PrintField>
        <PrintField label="Patient"><span className="font-semibold">{p?.full_name}</span></PrintField>
        <PrintField label="Patient no."><span className="font-mono">{p ? patientNo(p.patient_no) : ""}</span></PrintField>
      </section>
      <table className="mt-4 w-full text-left text-sm">
        <thead className="border-b border-border text-xs text-ink-soft"><tr><th className="py-2 font-medium">Item</th><th className="py-2 text-right font-medium">Qty</th><th className="py-2 text-right font-medium">Price</th><th className="py-2 text-right font-medium">Amount</th></tr></thead>
        <tbody>
          {asItems(inv.items).map((it, i) => (
            <tr key={i} className="border-b border-border/60"><td className="py-2 text-plum">{it.name}</td><td className="py-2 text-right">{it.qty}</td><td className="py-2 text-right">{formatRs(it.unit_price)}</td><td className="py-2 text-right text-plum">{formatRs(it.qty * it.unit_price)}</td></tr>
          ))}
        </tbody>
        <tfoot>
          {inv.discount > 0 && <tr><td colSpan={3} className="pt-2 text-right text-ink-soft">Discount</td><td className="pt-2 text-right">− {formatRs(inv.discount)}</td></tr>}
          <tr><td colSpan={3} className="pt-2 text-right font-semibold text-plum">Total</td><td className="pt-2 text-right font-semibold text-plum">{formatRs(inv.total)}</td></tr>
          <tr><td colSpan={3} className="text-right text-ink-soft">Paid</td><td className="text-right">{formatRs(inv.paid)}</td></tr>
          <tr><td colSpan={3} className="text-right font-semibold text-plum">Balance</td><td className="text-right font-display text-lg font-semibold text-plum">{formatRs(inv.total - inv.paid)}</td></tr>
        </tfoot>
      </table>
      {plan.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-2 text-sm font-semibold text-plum">Instalment plan</h2>
          <table className="w-full text-left text-sm">
            <tbody>
              {plan.map((r, i) => (
                <tr key={i} className="border-b border-border/60"><td className="py-1.5">{i + 1}. {formatDate(r.due_on)}</td><td className="py-1.5 text-right">{formatRs(r.amount)}</td><td className="py-1.5 text-right text-ink-soft">{INSTALMENT_STATE_LABEL[r.state]}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      <p className="mt-6 text-sm text-ink-soft">Status: {INVOICE_STATUS_LABEL[inv.status]}</p>
    </PrintSheet>
  );
}
