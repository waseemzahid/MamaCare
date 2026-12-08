import Link from "next/link";
import { ListSkeleton } from "@/components/app/skeletons";
import { Suspense } from "react";
import { cn } from "cn";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, Panel } from "@/components/app/panel";
import { StatCard } from "@/components/app/stat-card";
import { StatusChip } from "@/components/app/status-chip";
import { UpgradeNotice } from "@/components/app/upgrade-notice";
import { buttonVariants } from "@/components/ui/button";
import { clinicHasPro, requireDispensary } from "@/lib/auth/guards";
import { formatRs, PAYMENT_METHOD_LABEL } from "@/lib/billing";
import { EXPIRY_LABEL, EXPIRY_TONE, NEAR_EXPIRY_DAYS, productLabel, units } from "@/lib/dispensary";
import { loadStockAlerts } from "@/lib/stock-alerts";
import { formatDate, formatDateTime } from "@/lib/labels";
import { pkToday } from "@/lib/pregnancy";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Dispensary" };

export default function DispensaryPage() {
  return (
    <>
      <PageHeader
        eyebrow="Dispensary"
        title="Sales and stock"
        description="Sell medicines with a printed receipt. Stock is tracked by batch and expiry date."
        actions={
          <>
            <Link href="/dashboard/dispensary/stock" className={buttonVariants({ variant: "outline", className: "h-11 rounded-full px-5" })}>Stock</Link>
            <Link href="/dashboard/dispensary/sale" className={buttonVariants({ className: "h-11 rounded-full px-5" })}>New sale</Link>
          </>
        }
      />
      <Suspense fallback={<ListSkeleton />}>
        <Dispensary />
      </Suspense>
    </>
  );
}

async function Dispensary() {
  await requireDispensary();
  if (!(await clinicHasPro())) return <UpgradeNotice feature="The dispensary" />;
  const today = pkToday();
  const supabase = await createClient();
  const [{ low, expiring, expired, near }, { data: sales }] = await Promise.all([
    loadStockAlerts(),
    supabase.from("sales").select("id, sale_no, sold_at, customer_name, total, method, status").order("sold_at", { ascending: false }).limit(30),
  ]);
  const todays = (sales ?? []).filter((s) => s.status === "completed" && new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date(s.sold_at)) === today);

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-4">
        <StatCard label="Sales today" value={formatRs(todays.reduce((s, x) => s + Number(x.total), 0))} hint={`${todays.length} receipts`} tone="teal" />
        <StatCard label="Low stock" value={low.length} hint="At or below the alert level" tone={low.length ? "amber" : "paper"} />
        <StatCard label="Near expiry" value={near.length} hint={`Batches expiring in ${NEAR_EXPIRY_DAYS} days`} tone={near.length ? "amber" : "paper"} />
        <StatCard label="Expired on shelf" value={expired.length} hint="Remove and correct the stock" tone={expired.length ? "blush" : "paper"} />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title={`Low stock (${low.length})`} description="Order these soon." bodyClassName="p-0">
          {low.length === 0 ? <p className="px-5 py-4 text-sm text-muted-foreground">Everything is above its alert level.</p> : (
            <ul className="divide-y divide-border">
              {low.slice(0, 15).map((p) => (
                <li key={p.id} className="flex items-center justify-between px-5 py-2.5 text-sm">
                  <Link href={`/dashboard/dispensary/products/${p.id}`} className="font-medium text-plum hover:underline">{productLabel(p)}</Link>
                  <span className={cn("font-semibold", p.stock === 0 ? "text-danger" : "text-amber-ink")}>{p.stock === 0 ? "Out of stock" : `${units(p.stock, p.unit)} left`}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title={`Expired and near expiry (${expiring.length})`} description="Sell first or remove from the shelf." bodyClassName="p-0">
          {expiring.length === 0 ? <p className="px-5 py-4 text-sm text-muted-foreground">No batch expires in the next {NEAR_EXPIRY_DAYS} days.</p> : (
            <ul className="divide-y divide-border">
              {expiring.slice(0, 15).map((b) => (
                <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-sm">
                  <div>
                    <Link href={`/dashboard/dispensary/products/${b.product_id}`} className="font-medium text-plum hover:underline">{b.name}</Link>
                    <p className="text-xs text-ink-soft">Batch {b.batch_no} · {b.qty_left} left</p>
                  </div>
                  <span className="flex items-center gap-2">
                    <span className="text-plum">{formatDate(b.expiry_on)}</span>
                    <StatusChip tone={EXPIRY_TONE[b.state]}>{EXPIRY_LABEL[b.state]}</StatusChip>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
      <Panel title="Recent sales" bodyClassName="p-0">
        {!sales?.length ? <EmptyState title="No sales yet"><Link href="/dashboard/dispensary/sale" className="underline">Make the first sale</Link> once stock is added.</EmptyState> : (
          <ul className="divide-y divide-border">
            {sales.map((s) => (
              <li key={s.id} className={cn("flex flex-wrap items-center justify-between gap-2 px-5 py-3", s.status === "voided" && "opacity-60")}>
                <div>
                  <Link href={`/dashboard/dispensary/sales/${s.id}`} className="font-medium text-plum hover:underline">Receipt S-{s.sale_no}</Link>
                  <p className="text-xs text-ink-soft">{formatDateTime(s.sold_at)} · {s.customer_name ?? "Walk-in"} · {PAYMENT_METHOD_LABEL[s.method]}</p>
                </div>
                <span className="flex items-center gap-2">
                  <span className={cn("font-semibold text-plum", s.status === "voided" && "line-through")}>{formatRs(s.total)}</span>
                  {s.status === "voided" && <StatusChip tone="neutral">Void</StatusChip>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
