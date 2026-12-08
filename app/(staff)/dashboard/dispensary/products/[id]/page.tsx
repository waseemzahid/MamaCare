import Link from "next/link";
import { ListSkeleton } from "@/components/app/skeletons";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { AdjustStockForm, ProductForm, ReceiveStockForm } from "@/components/dispensary/dispensary-forms";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, Panel } from "@/components/app/panel";
import { StatCard } from "@/components/app/stat-card";
import { StatusChip } from "@/components/app/status-chip";
import { UpgradeNotice } from "@/components/app/upgrade-notice";
import { clinicHasPro, requireDispensary } from "@/lib/auth/guards";
import { formatRs } from "@/lib/billing";
import { EXPIRY_LABEL, EXPIRY_TONE, expiryState, PRODUCT_FORM_LABEL, productLabel, sellable, type Batch } from "@/lib/dispensary";
import { formatDate } from "@/lib/labels";
import { addDays, pkToday } from "@/lib/pregnancy";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Medicine" };

type Props = { params: Promise<{ id: string }> };

export default function ProductPage(props: Props) {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <Product {...props} />
    </Suspense>
  );
}

async function Product({ params }: Props) {
  await requireDispensary();
  if (!(await clinicHasPro())) return <UpgradeNotice feature="The dispensary" />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const today = pkToday();
  const supabase = await createClient(); // RLS: dispensary staff of this clinic
  const [{ data: p }, { data: batches }, { data: sold }] = await Promise.all([
    supabase.from("products").select("id, name, generic_name, form, strength, unit, sale_price, reorder_level, active").eq("id", id).maybeSingle(),
    supabase.from("stock_batches").select("id, product_id, batch_no, expiry_on, qty_left, qty_received, cost_price, supplier, received_on, adjust_reason")
      .eq("product_id", id).order("expiry_on"),
    supabase.from("sale_items").select("qty, sales!inner(status, sold_at)").eq("product_id", id).eq("sales.status", "completed")
      .gte("sales.sold_at", new Date(`${addDays(today, -30)}T00:00:00+05:00`).toISOString()).limit(5000),
  ]);
  if (!p) notFound();
  const stock = sellable((batches ?? []) as Batch[], today);
  const sold30 = (sold ?? []).reduce((s, x) => s + x.qty, 0);

  return (
    <div className="flex flex-col gap-6">
      <Link href="/dashboard/dispensary/stock" className="flex w-fit items-center gap-2 text-sm text-ink-soft hover:text-plum"><ArrowLeft className="size-4" /> Stock</Link>
      <PageHeader eyebrow={PRODUCT_FORM_LABEL[p.form]} title={productLabel(p)} description={p.generic_name ?? undefined} />
      <div className="grid gap-4 sm:grid-cols-4">
        <StatCard label="In stock" value={stock.qty} hint={`${p.unit} that can be sold`} tone={stock.qty <= p.reorder_level ? "amber" : "teal"} />
        <StatCard label="Sale price" value={formatRs(p.sale_price)} hint={`per ${p.unit}`} tone="paper" />
        <StatCard label="Sold in 30 days" value={sold30} hint={p.unit} tone="blush" />
        <StatCard label="Next expiry" value={stock.nextExpiry ? formatDate(stock.nextExpiry) : "—"} hint={stock.expiredQty ? `${stock.expiredQty} expired on shelf` : undefined} tone={stock.expiredQty ? "amber" : "paper"} />
      </div>
      <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <Panel title="Batches" description="Sales take stock from the batch that expires first. Correct a count with a reason (recorded in the audit log)." bodyClassName="p-0">
          {!batches?.length ? <EmptyState title="No stock received yet" /> : (
            <ul className="divide-y divide-border">
              {batches.map((b) => {
                const state = expiryState(b.expiry_on, today);
                return (
                  <li key={b.id} className="flex flex-col gap-2 px-5 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-medium text-plum">Batch {b.batch_no}</p>
                        <p className="text-xs text-ink-soft">Received {formatDate(b.received_on)}{b.supplier ? ` from ${b.supplier}` : ""} · {b.qty_received} {p.unit}{b.cost_price != null ? ` at ${formatRs(b.cost_price)}` : ""}</p>
                        {b.adjust_reason && <p className="text-xs text-ink-soft">Last correction: {b.adjust_reason}</p>}
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-sm text-plum">Expires {formatDate(b.expiry_on)}</span>
                        {b.qty_left > 0 && state !== "ok" && <StatusChip tone={EXPIRY_TONE[state]}>{EXPIRY_LABEL[state]}</StatusChip>}
                        <span className="font-semibold text-plum">{b.qty_left} left</span>
                      </div>
                    </div>
                    {b.qty_left > 0 && <AdjustStockForm batchId={b.id} qtyLeft={b.qty_left} />}
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
        <div className="flex flex-col gap-6">
          {p.active && <Panel title="Receive stock"><ReceiveStockForm productId={p.id} /></Panel>}
          <Panel title="Details and price"><ProductForm product={{ ...p, sale_price: Number(p.sale_price) }} /></Panel>
        </div>
      </div>
    </div>
  );
}
