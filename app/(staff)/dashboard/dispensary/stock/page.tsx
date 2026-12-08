import Link from "next/link";
import { ListSkeleton } from "@/components/app/skeletons";
import { Suspense } from "react";
import Form from "next/form";
import { ArrowLeft } from "lucide-react";
import { cn } from "cn";
import { ProductForm, ReceiveStockForm } from "@/components/dispensary/dispensary-forms";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, Panel } from "@/components/app/panel";
import { StatusChip } from "@/components/app/status-chip";
import { UpgradeNotice } from "@/components/app/upgrade-notice";
import { clinicHasPro, requireDispensary } from "@/lib/auth/guards";
import { formatRs } from "@/lib/billing";
import { EXPIRY_LABEL, EXPIRY_TONE, expiryState, PRODUCT_FORM_LABEL, productLabel, sellable, type Batch } from "@/lib/dispensary";
import { formatDate } from "@/lib/labels";
import { pkToday } from "@/lib/pregnancy";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Stock" };

type Search = Promise<{ q?: string }>;

export default function StockPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <Stock searchParams={searchParams} />
    </Suspense>
  );
}

async function Stock({ searchParams }: { searchParams: Search }) {
  await requireDispensary();
  if (!(await clinicHasPro())) return <UpgradeNotice feature="The dispensary" />;
  const { q = "" } = await searchParams;
  const today = pkToday();
  const supabase = await createClient(); // RLS: dispensary staff of this clinic
  const [{ data: products }, { data: batches }] = await Promise.all([
    supabase.from("products").select("id, name, generic_name, strength, form, unit, sale_price, reorder_level, active").order("active", { ascending: false }).order("name").limit(2000),
    supabase.from("stock_batches").select("id, product_id, batch_no, expiry_on, qty_left, qty_received").gt("qty_left", 0).limit(10000),
  ]);
  const byProduct = new Map<string, Batch[]>();
  for (const b of (batches ?? []) as Batch[]) byProduct.set(b.product_id, [...(byProduct.get(b.product_id) ?? []), b]);
  const needle = q.trim().toLowerCase();
  const rows = (products ?? [])
    .filter((p) => !needle || p.name.toLowerCase().includes(needle) || (p.generic_name ?? "").toLowerCase().includes(needle))
    .map((p) => ({ ...p, ...sellable(byProduct.get(p.id) ?? [], today) }));

  return (
    <div className="flex flex-col gap-6">
      <Link href="/dashboard/dispensary" className="flex w-fit items-center gap-2 text-sm text-ink-soft hover:text-plum"><ArrowLeft className="size-4" /> Dispensary</Link>
      <PageHeader eyebrow="Dispensary" title="Medicines and stock" description="Add each medicine once, then receive stock by batch with its expiry date." />
      <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <Panel
          title={`Medicines (${rows.length})`}
          actions={
            <Form action="/dashboard/dispensary/stock" key={q} data-nav="" className="flex">
              <input name="q" defaultValue={q} placeholder="Search" aria-label="Search medicines" className="h-9 w-40 rounded-full border border-input bg-white px-3 text-sm" />
            </Form>
          }
          bodyClassName="p-0"
        >
          {rows.length === 0 ? <EmptyState title={q ? "No match" : "No medicines yet"}>{q ? "Try another name." : "Add the medicines you keep in the dispensary."}</EmptyState> : (
            <table className="w-full text-left text-sm">
              <thead className="bg-cream text-xs text-ink-soft">
                <tr><th className="px-5 py-2 font-medium">Medicine</th><th className="px-2 py-2 text-right font-medium">Price</th><th className="px-2 py-2 text-right font-medium">In stock</th><th className="px-5 py-2 font-medium">Next expiry</th></tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((p) => {
                  const low = p.qty <= p.reorder_level;
                  const state = p.nextExpiry ? expiryState(p.nextExpiry, today) : null;
                  return (
                    <tr key={p.id} className={cn("hover:bg-cream/60", !p.active && "opacity-50")}>
                      <td className="px-5 py-2.5">
                        <Link href={`/dashboard/dispensary/products/${p.id}`} className="font-medium text-plum hover:underline">{productLabel(p)}</Link>
                        <p className="text-xs text-ink-soft">{PRODUCT_FORM_LABEL[p.form]}{p.generic_name ? ` · ${p.generic_name}` : ""}{!p.active ? " · not on sale" : ""}</p>
                      </td>
                      <td className="px-2 py-2.5 text-right text-ink-soft">{formatRs(p.sale_price)}</td>
                      <td className={cn("px-2 py-2.5 text-right font-semibold", p.qty === 0 ? "text-danger" : low ? "text-amber-ink" : "text-plum")}>
                        {p.qty} <span className="text-xs font-normal text-ink-soft">{p.unit}</span>
                        {p.expiredQty > 0 && <p className="text-xs font-medium text-danger">{p.expiredQty} expired</p>}
                      </td>
                      <td className="px-5 py-2.5">
                        {p.nextExpiry && state ? <span className="flex items-center gap-2">{formatDate(p.nextExpiry)}{state !== "ok" && <StatusChip tone={EXPIRY_TONE[state]}>{EXPIRY_LABEL[state]}</StatusChip>}</span> : <span className="text-ink-soft">—</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Panel>
        <div className="flex flex-col gap-6">
          <Panel title="Receive stock" description="From the supplier's bill: batch, expiry and quantity.">
            <ReceiveStockForm products={(products ?? []).filter((p) => p.active).map((p) => ({ id: p.id, label: productLabel(p) }))} />
          </Panel>
          <Panel title="Add a medicine"><ProductForm /></Panel>
        </div>
      </div>
    </div>
  );
}
