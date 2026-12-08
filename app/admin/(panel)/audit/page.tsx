import { Suspense } from "react";
import { ListSkeleton } from "@/components/app/skeletons";
import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, Panel } from "@/components/app/panel";
import { StatusChip } from "@/components/app/status-chip";
import { requirePlatformAdmin } from "@/lib/auth/dal";
import { formatDateTime } from "@/lib/labels";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Audit log" };

export default function AuditPage() {
  return (
    <>
      <PageHeader eyebrow="Accountability" title="Platform audit log" description="Every change made in the admin panel. Entries cannot be edited or deleted, not even by you." />
      <Suspense fallback={<ListSkeleton />}>
        <AuditTable />
      </Suspense>
    </>
  );
}

async function AuditTable() {
  const me = await requirePlatformAdmin();
  const supabase = await createClient();
  const [{ data: log }, { data: clinics }] = await Promise.all([
    supabase.from("platform_audit_log").select("id, admin_user_id, action, target, created_at").order("created_at", { ascending: false }).limit(200),
    supabase.from("clinics").select("id, name"),
  ]);
  const names = new Map((clinics ?? []).map((c) => [`clinic:${c.id}`, { id: c.id, name: c.name }]));

  return (
    <Panel bodyClassName="p-0" title="Latest 200 entries">
      {!log?.length ? (
        <EmptyState title="Nothing logged yet" />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="bg-cream text-xs tracking-wide text-ink-soft uppercase">
              <tr>
                <th className="px-5 py-3 font-semibold">When</th>
                <th className="px-5 py-3 font-semibold">Action</th>
                <th className="px-5 py-3 font-semibold">Clinic</th>
                <th className="px-5 py-3 font-semibold">By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {log.map((l) => {
                const clinic = l.target ? names.get(l.target) : undefined;
                return (
                  <tr key={l.id} className="hover:bg-cream/60">
                    <td className="px-5 py-3 whitespace-nowrap text-muted-foreground">{formatDateTime(l.created_at)}</td>
                    <td className="px-5 py-3 font-mono text-xs text-plum">{l.action}</td>
                    <td className="px-5 py-3">
                      {clinic ? <Link href={`/admin/clinics/${clinic.id}`} className="font-medium text-plum hover:underline">{clinic.name}</Link> : <span className="text-muted-foreground">{l.target ?? "—"}</span>}
                    </td>
                    <td className="px-5 py-3">
                      {l.admin_user_id === me.userId ? <StatusChip tone="plum">You</StatusChip>
                        : l.admin_user_id ? <StatusChip tone="neutral">Clinic user</StatusChip>
                        : <StatusChip tone="neutral">System</StatusChip>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
