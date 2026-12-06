import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PrintField, PrintSheet } from "@/components/app/print-sheet";
import { requireDispensary } from "@/lib/auth/guards";
import { formatRs, PAYMENT_METHOD_LABEL } from "@/lib/billing";
import { formatDateTime } from "@/lib/labels";
import { productLabel } from "@/lib/dispensary";
import { createClient } from "@/lib/supabase/server";
import { ThermalPrint } from "@/components/print/thermal-print";
import { formatPkPhone } from "@/lib/validation/pk";


export const metadata = { title: "Sale receipt" };

type Props = { params: Promise<{ id: string }> };

export default function SalePrintPage(props: Props) {
  return <Suspense fallback={null}><SalePrint {...props} /></Suspense>;
}

async function SalePrint({ params }: Props) {
  const ctx = await requireDispensary();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient(); // RLS: dispensary staff of this clinic (Pro plan)
  const [{ data: sale }, { data: items }, { data: clinic }] = await Promise.all([
    supabase.from("sales").select("sale_no, sold_at, customer_name, subtotal, discount, total, method, status").eq("id", id).maybeSingle(),
    supabase.from("sale_items").select("product_id, qty, unit_price, line_total, products(name, strength), stock_batches(batch_no, expiry_on)").eq("sale_id", id),
    supabase.from("clinics").select("name, city, phone").eq("id", ctx.clinic.id).maybeSingle(),
  ]);
  if (!sale) notFound();
  const thermal = {
    title: clinic?.name ?? ctx.clinic.name, subtitle: [clinic?.city, clinic?.phone ? formatPkPhone(clinic.phone) : null].filter(Boolean) as string[],
    heading: "DISPENSARY RECEIPT", void: sale.status === "voided",
    meta: [{ left: "Receipt no.", right: `S-${sale.sale_no}` }, { left: "Date", right: formatDateTime(sale.sold_at) }, { left: "Customer", right: sale.customer_name ?? "Walk-in" }],
    items: (items ?? []).map((it) => {
      const prod = Array.isArray(it.products) ? it.products[0] : it.products;
      const b = Array.isArray(it.stock_batches) ? it.stock_batches[0] : it.stock_batches;
      return { name: prod ? productLabel(prod) : "", qty: it.qty, price: formatRs(it.unit_price), amount: formatRs(it.line_total), note: b ? `Batch ${b.batch_no} exp ${b.expiry_on?.slice(0, 7)}` : undefined };
    }),
    totals: [
      ...(Number(sale.discount) > 0 ? [{ left: "Discount", right: `- ${formatRs(sale.discount)}` }] : []),
      { left: "TOTAL", right: formatRs(sale.total), bold: true },
      { left: "Paid by", right: PAYMENT_METHOD_LABEL[sale.method] },
    ],
    footer: ["Medicines are not returned without this receipt.", "Thank you."], qr: `S-${sale.sale_no}`,
  };
  return (
    <PrintSheet clinic={clinic} title={sale.status === "voided" ? "Receipt (VOID)" : "Dispensary receipt"} toolbar={<ThermalPrint doc={thermal} />} footer="Medicines once sold are not returned without the receipt. Thank you.">
      <section className="grid grid-cols-2 gap-3 border-b border-border py-4 text-sm sm:grid-cols-3">
        <PrintField label="Receipt no."><span className="font-mono">S-{sale.sale_no}</span></PrintField>
        <PrintField label="Date">{formatDateTime(sale.sold_at)}</PrintField>
        <PrintField label="Customer">{sale.customer_name ?? "Walk-in"}</PrintField>
      </section>
      <table className="mt-4 w-full text-left text-sm">
        <thead className="border-b border-border text-xs text-ink-soft"><tr><th className="py-2 font-medium">Medicine</th><th className="py-2 font-medium">Batch / expiry</th><th className="py-2 text-right font-medium">Qty</th><th className="py-2 text-right font-medium">Price</th><th className="py-2 text-right font-medium">Amount</th></tr></thead>
        <tbody>
          {(items ?? []).map((it, i) => {
            const prod = Array.isArray(it.products) ? it.products[0] : it.products;
            const b = Array.isArray(it.stock_batches) ? it.stock_batches[0] : it.stock_batches;
            return (
              <tr key={i} className="border-b border-border/60">
                <td className="py-2 text-plum">{prod ? productLabel(prod) : ""}</td>
                <td className="py-2 text-xs text-ink-soft">{b?.batch_no} · {b?.expiry_on?.slice(0, 7)}</td>
                <td className="py-2 text-right">{it.qty}</td>
                <td className="py-2 text-right">{formatRs(it.unit_price)}</td>
                <td className="py-2 text-right text-plum">{formatRs(it.line_total)}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          {Number(sale.discount) > 0 && <tr><td colSpan={4} className="pt-2 text-right text-ink-soft">Discount</td><td className="pt-2 text-right">− {formatRs(sale.discount)}</td></tr>}
          <tr><td colSpan={4} className="pt-2 text-right font-semibold text-plum">Total</td><td className="pt-2 text-right font-display text-lg font-semibold text-plum">{formatRs(sale.total)}</td></tr>
          <tr><td colSpan={4} className="text-right text-ink-soft">Paid by</td><td className="text-right">{PAYMENT_METHOD_LABEL[sale.method]}</td></tr>
        </tfoot>
      </table>
    </PrintSheet>
  );
}
