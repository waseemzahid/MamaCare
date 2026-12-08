import { Suspense } from "react";
import { ListSkeleton } from "@/components/app/skeletons";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ClinicDetailsForm, OwnerInvite, StatusActions, SubscriptionForm, WhatsAppConnectionForm } from "@/components/admin/clinic-forms";
import { PageHeader } from "@/components/app/page-header";
import { Panel } from "@/components/app/panel";
import { StatCard } from "@/components/app/stat-card";
import { CLINIC_STATUS_TONE, StatusChip } from "@/components/app/status-chip";
import { requirePlatformAdmin } from "@/lib/auth/dal";
import { CLINIC_TYPE_LABEL, dateInputValue, formatDate, formatDateTime } from "@/lib/labels";
import { createAdminClient } from "@/lib/supabase/admin";
import { siteOrigin } from "@/lib/invites";
import { secretsKeySet, wasenderEnabled } from "@/lib/wa/connection";
import { createClient } from "@/lib/supabase/server";
import { formatPkPhone } from "@/lib/validation/pk";
import { monthRange, pkMonth, type Usage } from "@/lib/wa/usage";

export const metadata = { title: "Clinic" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function ClinicPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <ClinicDetail params={params} />
    </Suspense>
  );
}

type Counts = { clinic_id: string; staff_count: number; admins_active: number; admins_pending: number; patient_count: number };

async function ClinicDetail({ params }: { params: Promise<{ id: string }> }) {
  await requirePlatformAdmin();
  const { id } = await params;
  if (!UUID.test(id)) notFound();

  const supabase = await createClient();
  const { data: clinic } = await supabase
    .from("clinics")
    .select("id, name, city, type, phone, whatsapp_number, wa_phone_number_id, wa_provider, wa_connected, status, admin_name, admin_email, created_at, subscriptions(plan, status, pilot_ends_at, renews_at, message_bundle, message_extra_price_pkr)")
    .eq("id", id)
    .maybeSingle();
  if (!clinic) notFound();
  const sub = Array.isArray(clinic.subscriptions) ? clinic.subscriptions[0] : clinic.subscriptions;

  const { data: counts } = await createAdminClient().rpc("admin_clinic_counts");
  const n = (counts as Counts[] | null ?? []).find((c) => c.clinic_id === id);
  const { data: log } = await supabase
    .from("platform_audit_log")
    .select("id, action, created_at, admin_user_id")
    .eq("target", `clinic:${id}`)
    .order("created_at", { ascending: false })
    .limit(10);

  const ownerActive = n && Number(n.admins_active) > 0;
  // Only whether keys exist; the keys themselves never leave the server.
  const { count: secretRows } = await createAdminClient().from("clinic_wa_secrets")
    .select("clinic_id", { count: "exact", head: true }).eq("clinic_id", id).not("wasender_api_key_enc", "is", null);
  const webhookUrl = `${await siteOrigin()}/api/whatsapp/wasender/${id}`;
  // WhatsApp usage this month: counts only (no message content reaches the super admin).
  const { from, to } = monthRange(pkMonth());
  const { data: usageRows } = await supabase.rpc("platform_message_usage", { p_from: from, p_to: to });
  const usage = (usageRows as Usage[] | null ?? []).find((u) => u.clinic_id === id);
  const billable = Number(usage?.billable ?? 0);
  const bundle = Number(sub?.message_bundle ?? 0);

  return (
    <>
      <Link href="/admin" className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-ink-soft hover:text-plum">
        <ArrowLeft className="size-4" /> All clinics
      </Link>
      <PageHeader
        eyebrow={`${CLINIC_TYPE_LABEL[clinic.type]} · ${clinic.city}`}
        title={clinic.name}
        description={<>Onboarded {formatDate(clinic.created_at)} · <StatusChip tone={CLINIC_STATUS_TONE[clinic.status]} className="capitalize">{clinic.status}</StatusChip></>}
        actions={<StatusActions clinicId={clinic.id} current={clinic.status} />}
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Staff accounts" value={n?.staff_count ?? 0} hint="Count only" />
        <StatCard label="Patients" value={n?.patient_count ?? 0} hint="Count only" tone="teal" />
        <StatCard label="Plan" value={<span className="capitalize">{sub?.plan ?? "—"}</span>} hint={sub?.status === "pilot" ? `Pilot ends ${formatDate(sub.pilot_ends_at)}` : sub ? `Renews ${formatDate(sub.renews_at)}` : ""} tone="amber" />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="flex flex-col gap-6">
          <Panel title="Clinic details">
            <ClinicDetailsForm clinic={clinic} phone={formatPkPhone(clinic.phone)} whatsapp={formatPkPhone(clinic.whatsapp_number)} />
          </Panel>
          <Panel title="Plan and billing dates">
            <SubscriptionForm
              clinicId={clinic.id}
              plan={sub?.plan ?? "basic"}
              status={sub?.status ?? "pilot"}
              pilotEndsAt={dateInputValue(sub?.pilot_ends_at)}
              renewsAt={dateInputValue(sub?.renews_at)}
              bundle={bundle}
              extraPrice={Number(sub?.message_extra_price_pkr ?? 0)}
            />
          </Panel>
          <Panel title="WhatsApp" description={`${clinic.wa_connected ? "Connected" : "Not connected"} · ${clinic.wa_provider === "wasender" ? "WasenderAPI" : "Meta Cloud API"}. This month's usage (counts only).`}>
            <div className="flex flex-col gap-5">
              <div className="grid gap-3 sm:grid-cols-3">
                <StatCard label="Received" value={Number(usage?.inbound ?? 0)} hint="From patients" />
                <StatCard label="Sent" value={billable} hint={bundle ? `of ${bundle} in the bundle` : "No bundle set"} tone="teal" />
                <StatCard label="Extra" value={Math.max(0, billable - bundle)} hint="Above the bundle" tone="amber" />
              </div>
              <WhatsAppConnectionForm clinicId={clinic.id} provider={clinic.wa_provider === "wasender" ? "wasender" : "meta"}
                phoneNumberId={clinic.wa_phone_number_id ?? ""} wasenderSaved={Boolean(secretRows)}
                wasenderAllowed={wasenderEnabled() && secretsKeySet()} webhookUrl={webhookUrl} />
            </div>
          </Panel>
        </div>
        <div className="flex flex-col gap-6">
          <Panel title="Clinic Admin (owner)">
            <div className="flex flex-col gap-4">
              <div>
                <p className="font-medium text-plum">{clinic.admin_name ?? "—"}</p>
                <p className="text-sm text-muted-foreground">{clinic.admin_email ?? "No email on file"}</p>
              </div>
              {ownerActive ? (
                <StatusChip tone="success">Account active with password set</StatusChip>
              ) : (
                <>
                  <StatusChip tone="warning">Waiting for the owner to accept the invite</StatusChip>
                  <OwnerInvite clinicId={clinic.id} clinicName={clinic.name} />
                </>
              )}
            </div>
          </Panel>
          <Panel title="Recent activity" description="From the platform audit log." bodyClassName="p-0">
            <ul className="divide-y divide-border">
              {(log ?? []).map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                  <span className="font-mono text-xs text-plum">{l.action}</span>
                  <span className="text-xs text-muted-foreground">{formatDateTime(l.created_at)}</span>
                </li>
              ))}
              {!log?.length && <li className="px-5 py-6 text-sm text-muted-foreground">No activity yet.</li>}
            </ul>
          </Panel>
        </div>
      </div>
    </>
  );
}
