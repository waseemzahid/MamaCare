import Link from "next/link";
import { ListSkeleton } from "@/components/app/skeletons";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { SaleForm } from "@/components/dispensary/dispensary-forms";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, Panel } from "@/components/app/panel";
import { UpgradeNotice } from "@/components/app/upgrade-notice";
import { clinicHasPro, requireDispensary } from "@/lib/auth/guards";
import { productLabel, sellable, type Batch } from "@/lib/dispensary";
import { pkToday } from "@/lib/pregnancy";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "New sale" };

export default function SalePage() {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <Sale />
    </Suspense>
  );
}

async function Sale() {
  await requireDispensary();
  if (!(await clinicHasPro())) return <UpgradeNotice feature="The dispensary" />;
  const today = pkToday();
  const supabase = await createClient(); // RLS: dispensary staff of this clinic
  const [{ data: products }, { data: batches }] = await Promise.all([
    supabase.from("products").select("id, name, strength, unit, sale_price").eq("active", true).order("name").limit(2000),
    supabase.from("stock_batches").select("id, product_id, batch_no, expiry_on, qty_left, qty_received").gt("qty_left", 0).limit(10000),
  ]);
  const byProduct = new Map<string, Batch[]>();
  for (const b of (batches ?? []) as Batch[]) byProduct.set(b.product_id, [...(byProduct.get(b.product_id) ?? []), b]);
  const list = (products ?? [])
    .map((p) => ({ id: p.id, label: productLabel(p), price: Number(p.sale_price), unit: p.unit, stock: sellable(byProduct.get(p.id) ?? [], today).qty }))
    .filter((p) => p.stock > 0);

  return (
    <div className="flex flex-col gap-6">
      <Link href="/dashboard/dispensary" className="flex w-fit items-center gap-2 text-sm text-ink-soft hover:text-plum"><ArrowLeft className="size-4" /> Dispensary</Link>
      <PageHeader eyebrow="Dispensary" title="New sale" description="Type the medicine name, set the quantity and complete the sale to print a receipt." />
      <Panel>
        {list.length === 0
          ? <EmptyState title="No medicines in stock">Add medicines and receive stock on the <Link href="/dashboard/dispensary/stock" className="underline">Stock</Link> page first.</EmptyState>
          : <SaleForm products={list} />}
      </Panel>
    </div>
  );
}
