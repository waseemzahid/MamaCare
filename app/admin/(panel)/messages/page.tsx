import Link from "next/link";
import { ListSkeleton } from "@/components/app/skeletons";
import { Suspense } from "react";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, Panel } from "@/components/app/panel";
import { StatCard } from "@/components/app/stat-card";
import { StatusChip } from "@/components/app/status-chip";
import { requirePlatformAdmin } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { monthRange, overage, pkMonth, type Usage } from "@/lib/wa/usage";

export const metadata = { title: "WhatsApp usage" };

type Search = Promise<{ month?: string }>;

export default function MessageUsagePage({ searchParams }: { searchParams: Search }) {
  return (
    <>
      <PageHeader eyebrow="Billing" title="WhatsApp usage"
        description="Messages per clinic for the month against each plan's message bundle. Counts only: message content is never visible here." />
      <Suspense fallback={<ListSkeleton />}>
        <UsageTable searchParams={searchParams} />
      </Suspense>
    </>
  );
}

const pkr = (n: number) => `Rs ${n.toLocaleString("en-PK", { maximumFractionDigits: 2 })}`;

function shiftMonth(month: string, by: number) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}

async function UsageTable({ searchParams }: { searchParams: Search }) {
  await requirePlatformAdmin();
  const { month: q } = await searchParams;
  const month = q && /^\d{4}-(0[1-9]|1[0-2])$/.test(q) ? q : pkMonth();
  const { from, to } = monthRange(month);
  const supabase = await createClient(); // platform admin (aal2): clinics + subscriptions; usage is counts only
  const [{ data: clinics }, { data: usageRows, error }] = await Promise.all([
    supabase.from("clinics").select("id, name, city, status, wa_connected, wa_provider, subscriptions(plan, message_bundle, message_extra_price_pkr)").order("name"),
    supabase.rpc("platform_message_usage", { p_from: from, p_to: to }),
  ]);
  const usage = new Map((usageRows as Usage[] | null ?? []).map((u) => [u.clinic_id, u]));
  const rows = (clinics ?? []).map((c) => {
    const sub = Array.isArray(c.subscriptions) ? c.subscriptions[0] : c.subscriptions;
    const u = usage.get(c.id);
    const billable = Number(u?.billable ?? 0);
    const bundle = Number(sub?.message_bundle ?? 0);
    const price = Number(sub?.message_extra_price_pkr ?? 0);
    return { ...c, plan: sub?.plan ?? "—", inbound: Number(u?.inbound ?? 0), billable, bundle, price, ...overage(billable, bundle, price) };
  });
  const totals = rows.reduce((t, r) => ({ sent: t.sent + r.billable, received: t.received + r.inbound, charge: t.charge + r.charge }), { sent: 0, received: 0, charge: 0 });
  const label = new Date(`${month}-15T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric" });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-2">
        <Link href={`/admin/messages?month=${shiftMonth(month, -1)}`} className="rounded-full bg-paper px-3 py-1.5 text-sm text-plum ring-1 ring-border hover:bg-cream">← Previous</Link>
        <span className="px-2 font-semibold text-plum">{label}</span>
        {month < pkMonth() && <Link href={`/admin/messages?month=${shiftMonth(month, 1)}`} className="rounded-full bg-paper px-3 py-1.5 text-sm text-plum ring-1 ring-border hover:bg-cream">Next →</Link>}
      </div>
      {error && <p className="rounded-xl bg-danger-soft px-4 py-3 text-sm text-danger">Could not load usage.</p>}
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Messages sent" value={totals.sent} hint="Delivered by WhatsApp (billable)" tone="teal" />
        <StatCard label="Messages received" value={totals.received} hint="From patients (free)" />
        <StatCard label="Extra charges" value={pkr(totals.charge)} hint="Above the bundles" tone="amber" />
      </div>
      <Panel bodyClassName="p-0">
        {rows.length === 0 ? <EmptyState title="No clinics yet" /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-cream text-xs tracking-wide text-ink-soft uppercase">
                <tr>
                  <th className="px-5 py-3 font-semibold">Clinic</th>
                  <th className="px-5 py-3 font-semibold">WhatsApp</th>
                  <th className="px-5 py-3 text-right font-semibold">Received</th>
                  <th className="px-5 py-3 text-right font-semibold">Sent</th>
                  <th className="px-5 py-3 text-right font-semibold">Bundle</th>
                  <th className="px-5 py-3 text-right font-semibold">Extra</th>
                  <th className="px-5 py-3 text-right font-semibold">Extra charge</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-cream/60">
                    <td className="px-5 py-3">
                      <Link href={`/admin/clinics/${r.id}`} className="font-medium text-plum hover:underline">{r.name}</Link>
                      <p className="text-xs text-ink-soft capitalize">{r.city} · {r.plan}</p>
                    </td>
                    <td className="px-5 py-3">{r.wa_connected ? <StatusChip tone="success">{r.wa_provider === "wasender" ? "WasenderAPI" : "Meta"}</StatusChip> : <StatusChip tone="neutral">Not connected</StatusChip>}</td>
                    <td className="px-5 py-3 text-right tabular-nums">{r.inbound}</td>
                    <td className="px-5 py-3 text-right tabular-nums">{r.billable}</td>
                    <td className="px-5 py-3 text-right tabular-nums">{r.bundle || "—"}</td>
                    <td className={`px-5 py-3 text-right tabular-nums ${r.extra ? "font-semibold text-danger" : ""}`}>{r.extra}</td>
                    <td className="px-5 py-3 text-right tabular-nums">{r.charge ? pkr(r.charge) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <p className="text-xs text-ink-soft">Meta charges per message sent from the clinic numbers (about USD 0.015 for Pakistan). Set each clinic&apos;s bundle and extra price on its clinic page.</p>
    </div>
  );
}
