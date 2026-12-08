import Link from "next/link";
import { ListSkeleton } from "@/components/app/skeletons";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, Printer } from "lucide-react";
import { VoidSaleForm } from "@/components/dispensary/dispensary-forms";
import { PageHeader } from "@/components/app/page-header";
import { Panel } from "@/components/app/panel";
import { StatusChip } from "@/components/app/status-chip";
import { UpgradeNotice } from "@/components/app/upgrade-notice";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { clinicHasPro, isAdmin, requireDispensary } from "@/lib/auth/guards";
import { formatRs, PAYMENT_METHOD_LABEL } from "@/lib/billing";
import { productLabel } from "@/lib/dispensary";
import { formatDateTime } from "@/lib/labels";
import { createClient } from "@/lib/supabase/server";
import { formatPkPhone } from "@/lib/validation/pk";

export const metadata = { title: "Sale" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ new?: string }> };

export default function SaleDetailPage(props: Props) {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <SaleDetail {...props} />
    </Suspense>
  );
}

async function SaleDetail({ params, searchParams }: Props) {
  const ctx = await requireDispensary();
  if (!(await clinicHasPro())) return <UpgradeNotice feature="The dispensary" />;
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const [{ data: sale }, { data: items }] = await Promise.all([
    supabase.from("sales").select("id, sale_no, sold_at, customer_name, customer_phone, subtotal, discount, total, method, status, voided_reason, sold_by").eq("id", id).maybeSingle(),
    supabase.from("sale_items").select("id, qty, unit_price, line_total, products(name, strength), stock_batches(batch_no, expiry_on)").eq("sale_id", id),
  ]);
  if (!sale) notFound();
  const { data: seller } = sale.sold_by ? await supabase.from("staff").select("name").eq("user_id", sale.sold_by).maybeSingle() : { data: null };

  return (
    <div className="flex flex-col gap-6">
      <Link href="/dashboard/dispensary" className="flex w-fit items-center gap-2 text-sm text-ink-soft hover:text-plum"><ArrowLeft className="size-4" /> Dispensary</Link>
      <PageHeader
        eyebrow="Dispensary sale"
        title={`Receipt S-${sale.sale_no}`}
        description={`${formatDateTime(sale.sold_at)} · ${sale.customer_name ?? "Walk-in"}${sale.customer_phone ? ` · ${formatPkPhone(sale.customer_phone)}` : ""} · sold by ${seller?.name ?? "—"}`}
        actions={
          <>
            <a href={`/print/sale/${sale.id}`} target="_blank" className={buttonVariants({ className: "h-11 rounded-full px-5" })}><Printer className="size-4" /> Print receipt</a>
            <Link href="/dashboard/dispensary/sale" className={buttonVariants({ variant: "outline", className: "h-11 rounded-full px-5" })}>Next sale</Link>
          </>
        }
      />
      {sp.new && sale.status === "completed" && <Alert><AlertDescription>Sale complete. Collect {formatRs(sale.total)} ({PAYMENT_METHOD_LABEL[sale.method]}).</AlertDescription></Alert>}
      <Panel title="Items" actions={sale.status === "voided" ? <StatusChip tone="neutral">Void</StatusChip> : <StatusChip tone="success">Completed</StatusChip>} bodyClassName="p-0">
        <table className="w-full text-left text-sm">
          <thead className="bg-cream text-xs text-ink-soft"><tr><th className="px-5 py-2 font-medium">Medicine</th><th className="px-2 py-2 font-medium">Batch</th><th className="px-2 py-2 text-right font-medium">Qty</th><th className="px-2 py-2 text-right font-medium">Price</th><th className="px-5 py-2 text-right font-medium">Amount</th></tr></thead>
          <tbody className="divide-y divide-border">
            {(items ?? []).map((it) => {
              const prod = Array.isArray(it.products) ? it.products[0] : it.products;
              const b = Array.isArray(it.stock_batches) ? it.stock_batches[0] : it.stock_batches;
              return (
                <tr key={it.id}><td className="px-5 py-2 text-plum">{prod ? productLabel(prod) : ""}</td><td className="px-2 py-2 text-xs text-ink-soft">{b?.batch_no} · exp. {b?.expiry_on}</td><td className="px-2 py-2 text-right">{it.qty}</td><td className="px-2 py-2 text-right">{formatRs(it.unit_price)}</td><td className="px-5 py-2 text-right font-medium text-plum">{formatRs(it.line_total)}</td></tr>
              );
            })}
          </tbody>
          <tfoot>
            {Number(sale.discount) > 0 && <tr><td colSpan={4} className="px-5 pt-2 text-right text-ink-soft">Discount</td><td className="px-5 pt-2 text-right">− {formatRs(sale.discount)}</td></tr>}
            <tr><td colSpan={4} className="px-5 py-3 text-right font-semibold text-plum">Total</td><td className="px-5 py-3 text-right font-display text-xl font-semibold text-plum">{formatRs(sale.total)}</td></tr>
          </tfoot>
        </table>
        {sale.status === "voided" && <p className="border-t border-border px-5 py-3 text-sm text-danger">Void: {sale.voided_reason}</p>}
      </Panel>
      {isAdmin(ctx) && sale.status === "completed" && (
        <Panel title="Void" description="For a sale entered by mistake or returned. The medicines go back into stock."><VoidSaleForm saleId={sale.id} /></Panel>
      )}
    </div>
  );
}
