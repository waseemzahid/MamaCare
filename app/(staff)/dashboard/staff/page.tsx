import { Suspense } from "react";
import { ListSkeleton } from "@/components/app/skeletons";
import { PageHeader } from "@/components/app/page-header";
import { Panel } from "@/components/app/panel";
import { StatusChip } from "@/components/app/status-chip";
import { AlertNumberForm, InviteStaffForm, RoleForm, RowActions } from "@/components/staff/staff-forms";
import { MESSAGE_ROLES, requireClinicAdmin } from "@/lib/auth/guards";
import { ROLE_LABELS, isStaffRole } from "@/lib/auth/roles";
import { formatDate } from "@/lib/labels";
import { createClient } from "@/lib/supabase/server";
import { formatPkPhone } from "@/lib/validation/pk";

export const metadata = { title: "Staff" };

export default function StaffPage() {
  return (
    <>
      <PageHeader eyebrow="Team" title="Staff and permissions" description="Invite your team. Each person sets their own password; you never see it." />
      <Suspense fallback={<ListSkeleton />}>
        <StaffManager />
      </Suspense>
    </>
  );
}

async function StaffManager() {
  const ctx = await requireClinicAdmin();
  const supabase = await createClient();
  const { data: staff } = await supabase
    .from("staff")
    .select("id, user_id, name, email, role, activated_at, created_at, alert_whatsapp")
    .order("created_at");

  return (
    <div className="grid items-start gap-6 xl:grid-cols-[1fr_340px]">
      <Panel title={`Team (${staff?.length ?? 0})`} bodyClassName="p-0">
        <ul className="divide-y divide-border">
          {(staff ?? []).map((m) => {
            const me = m.user_id === ctx.userId;
            const invited = !m.activated_at;
            return (
              <li key={m.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-blush font-semibold text-terracotta">
                    {m.name.replace(/^Dr\.?\s+/i, "").split(" ").slice(0, 2).map((p: string) => p[0]).join("").toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 font-medium text-plum">
                      {m.name}
                      {me && <StatusChip tone="plum">You</StatusChip>}
                      {invited ? <StatusChip tone="warning">Invite pending</StatusChip> : <StatusChip tone="success">Active</StatusChip>}
                    </p>
                    <p className="truncate text-sm text-muted-foreground">{m.email ?? "—"} · added {formatDate(m.created_at)}</p>
                  </div>
                </div>
                <div className="flex flex-col items-start gap-2 sm:items-end">
                  {me ? (
                    <span className="text-sm text-ink-soft">{isStaffRole(m.role) ? ROLE_LABELS[m.role] : m.role}</span>
                  ) : (
                    <>
                      <RoleForm staffId={m.id} role={m.role} />
                      <RowActions staffId={m.id} name={m.name} pending={invited} clinicName={ctx.clinic.name} />
                    </>
                  )}
                  {MESSAGE_ROLES.includes(m.role) && <AlertNumberForm staffId={m.id} value={formatPkPhone(m.alert_whatsapp)} />}
                </div>
              </li>
            );
          })}
        </ul>
      </Panel>
      <Panel title="Invite a team member" description="You get a one-time link to send on WhatsApp.">
        <InviteStaffForm clinicName={ctx.clinic.name} />
      </Panel>
    </div>
  );
}
