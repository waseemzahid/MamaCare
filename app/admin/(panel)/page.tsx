import { Suspense } from "react";
import Form from "next/form";
import { ListSkeleton } from "@/components/app/skeletons";
import Link from "next/link";
import { Building2, ChevronRight, Plus, Search } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, Panel } from "@/components/app/panel";
import { StatCard } from "@/components/app/stat-card";
import { CLINIC_STATUS_TONE, StatusChip, SUBSCRIPTION_STATUS_TONE } from "@/components/app/status-chip";
import { buttonVariants } from "@/components/ui/button";
import { requirePlatformAdmin } from "@/lib/auth/dal";
import { CLINIC_TYPE_LABEL, SUB_STATUS_LABEL } from "@/lib/labels";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Clinics" };

type Search = Promise<{ q?: string; status?: string }>;

export default function AdminHomePage({ searchParams }: { searchParams: Search }) {
  return (
    <>
      <PageHeader
        eyebrow="Super admin"
        title="Clinics"
        description="Onboard clinics, manage plans and pause access. You see counts only, never patient records."
        actions={
          <Link href="/admin/clinics/new" className={buttonVariants({ size: "lg", className: "h-11 rounded-full px-5" })}>
            <Plus className="size-4" /> Onboard clinic
          </Link>
        }
      />
      <Suspense fallback={<ListSkeleton />}>
        <ClinicList searchParams={searchParams} />
      </Suspense>
    </>
  );
}

type Counts = { clinic_id: string; staff_count: number; admins_active: number; admins_pending: number; patient_count: number };

async function ClinicList({ searchParams }: { searchParams: Search }) {
  await requirePlatformAdmin();
  const { q = "", status = "" } = await searchParams;
  const supabase = await createClient();
  const { data: clinics } = await supabase
    .from("clinics")
    .select("id, name, city, type, status, created_at, subscriptions(plan, status)")
    .order("created_at", { ascending: false });
  // Counts only, via a secret-key function that never returns names or records.
  const { data: counts } = await createAdminClient().rpc("admin_clinic_counts");
  const countMap = new Map((counts as Counts[] | null ?? []).map((c) => [c.clinic_id, c]));

  const all = (clinics ?? []).map((c) => ({ ...c, sub: Array.isArray(c.subscriptions) ? c.subscriptions[0] : c.subscriptions }));
  const term = q.trim().toLowerCase();
  const rows = all.filter(
    (c) => (!term || c.name.toLowerCase().includes(term) || c.city.toLowerCase().includes(term)) && (!status || c.status === status),
  );
  const activeCount = all.filter((c) => c.status === "active").length;
  const pilotCount = all.filter((c) => c.sub?.status === "pilot").length;
  const pausedCount = all.filter((c) => c.status !== "active").length;
  const patients = [...countMap.values()].reduce((n, c) => n + Number(c.patient_count), 0);

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Active clinics" value={activeCount} hint={`${all.length} onboarded in total`} icon={<Building2 className="size-4" />} />
        <StatCard label="On free pilot" value={pilotCount} hint="Convert before pilot ends" tone="amber" />
        <StatCard label="Suspended or closed" value={pausedCount} hint="Staff cannot sign in" tone="paper" />
        <StatCard label="Patients on platform" value={patients} hint="Count only" tone="teal" />
      </div>

      <Panel
        bodyClassName="p-0"
        title="All clinics"
        actions={
          <Form className="flex flex-wrap gap-2" action="/admin" key={`${q}|${status}`} data-nav="">
            <label className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <input name="q" defaultValue={q} placeholder="Search name or city" className="h-9 w-48 rounded-full border border-input bg-white pr-3 pl-9 text-sm outline-none focus:border-ring sm:w-60" />
            </label>
            <select name="status" defaultValue={status} className="h-9 rounded-full border border-input bg-white px-3 text-sm">
              <option value="">All statuses</option>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
              <option value="offboarded">Offboarded</option>
            </select>
            <button type="submit" className="h-9 rounded-full bg-plum px-4 text-sm font-medium text-white">Filter</button>
          </Form>
        }
      >
        {rows.length === 0 ? (
          <EmptyState title={all.length ? "No clinics match" : "No clinics yet"}>
            {all.length ? "Try a different search." : "Onboard the first pilot clinic to get started."}
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-cream text-xs tracking-wide text-ink-soft uppercase">
                <tr>
                  <th className="px-5 py-3 font-semibold">Clinic</th>
                  <th className="px-5 py-3 font-semibold">Plan</th>
                  <th className="px-5 py-3 font-semibold">Owner</th>
                  <th className="px-5 py-3 text-right font-semibold">Staff</th>
                  <th className="px-5 py-3 text-right font-semibold">Patients</th>
                  <th className="px-5 py-3 font-semibold">Status</th>
                  <th className="px-5 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((c) => {
                  const n = countMap.get(c.id);
                  return (
                    <tr key={c.id} className="group transition-colors hover:bg-cream/60">
                      <td className="px-5 py-4">
                        <Link href={`/admin/clinics/${c.id}`} className="font-semibold text-plum hover:underline">{c.name}</Link>
                        <p className="text-xs text-muted-foreground">{c.city} · {CLINIC_TYPE_LABEL[c.type] ?? c.type}</p>
                      </td>
                      <td className="px-5 py-4">
                        <span className="font-medium capitalize text-plum">{c.sub?.plan ?? "—"}</span>
                        {c.sub && <StatusChip tone={SUBSCRIPTION_STATUS_TONE[c.sub.status]} className="ml-2">{SUB_STATUS_LABEL[c.sub.status]}</StatusChip>}
                      </td>
                      <td className="px-5 py-4">
                        {n && Number(n.admins_active) > 0 ? <StatusChip tone="success">Active</StatusChip>
                          : n && Number(n.admins_pending) > 0 ? <StatusChip tone="warning">Invite pending</StatusChip>
                          : <StatusChip tone="danger">No owner</StatusChip>}
                      </td>
                      <td className="px-5 py-4 text-right tabular-nums">{n?.staff_count ?? 0}</td>
                      <td className="px-5 py-4 text-right tabular-nums">{n?.patient_count ?? 0}</td>
                      <td className="px-5 py-4"><StatusChip tone={CLINIC_STATUS_TONE[c.status]} className="capitalize">{c.status}</StatusChip></td>
                      <td className="px-5 py-4 text-right">
                        <Link href={`/admin/clinics/${c.id}`} aria-label={`Open ${c.name}`} className="inline-flex text-muted-foreground group-hover:text-plum">
                          <ChevronRight className="size-4" />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
}
