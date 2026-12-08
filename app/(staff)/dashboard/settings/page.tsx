import { Suspense } from "react";
import { ListSkeleton } from "@/components/app/skeletons";
import { PageHeader } from "@/components/app/page-header";
import { Panel } from "@/components/app/panel";
import { StatusChip, SUBSCRIPTION_STATUS_TONE } from "@/components/app/status-chip";
import { ClinicContactForm } from "@/components/staff/clinic-contact-form";
import { AddTemplateForm, TemplateToggle } from "@/components/child/child-forms";
import { offsetLabel } from "@/lib/child";
import { requireClinicAdmin } from "@/lib/auth/guards";
import { CLINIC_TYPE_LABEL, SUB_STATUS_LABEL, formatDate } from "@/lib/labels";
import { createClient } from "@/lib/supabase/server";
import { formatPkPhone } from "@/lib/validation/pk";

export const metadata = { title: "Settings" };

const PLAN_FEATURES: Record<string, string[]> = {
  basic: ["Family profiles", "Pregnancy and child records", "Reminders with Send buttons"],
  pro: ["Everything in Basic", "Billing and savings plan", "Dispensary POS", "Reports dashboard"],
  premium: ["Everything in Pro", "AI WhatsApp assistant", "Doctor AI tools", "WhatsApp message bundle"],
};

export default function SettingsPage() {
  return (
    <>
      <PageHeader eyebrow="Clinic" title="Settings" description="Your clinic's contact details and plan." />
      <Suspense fallback={<ListSkeleton />}>
        <Settings />
      </Suspense>
    </>
  );
}

async function Settings() {
  await requireClinicAdmin();
  const supabase = await createClient();
  const [{ data: clinic }, { data: sub }, { data: templates }] = await Promise.all([
    supabase.from("clinics").select("name, city, type, phone, whatsapp_number").maybeSingle(),
    supabase.from("subscriptions").select("plan, status, pilot_ends_at, renews_at").maybeSingle(),
    supabase.from("vaccine_schedule_templates").select("id, vaccine_name, dose_label, offset_days, is_optional, is_active").order("offset_days").order("sort_order"),
  ]);
  return (
    <div className="flex flex-col gap-6">
    <div className="grid items-start gap-6 lg:grid-cols-[1.4fr_1fr]">
      <Panel title="Clinic contact">
        <div className="mb-5 grid gap-1 rounded-xl bg-cream p-4 ring-1 ring-border">
          <p className="font-display text-lg font-semibold text-plum">{clinic?.name}</p>
          <p className="text-sm text-muted-foreground">{clinic?.city} · {clinic ? CLINIC_TYPE_LABEL[clinic.type] : ""}</p>
          <p className="text-xs text-muted-foreground">To change the name or city, contact MamaCare PK.</p>
        </div>
        <ClinicContactForm phone={formatPkPhone(clinic?.phone ?? null)} whatsapp={formatPkPhone(clinic?.whatsapp_number ?? null)} />
      </Panel>
      <section className="overflow-hidden rounded-2xl bg-brand p-6 text-cream">
        <p className="text-xs font-semibold tracking-[0.14em] text-peach uppercase">Your plan</p>
        <p className="mt-1 font-display text-4xl font-semibold capitalize">{sub?.plan ?? "—"}</p>
        {sub && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-cream/80">
            <StatusChip tone={SUBSCRIPTION_STATUS_TONE[sub.status]}>{SUB_STATUS_LABEL[sub.status]}</StatusChip>
            {sub.status === "pilot" ? `Free until ${formatDate(sub.pilot_ends_at)}` : `Renews ${formatDate(sub.renews_at)}`}
          </div>
        )}
        <ul className="mt-6 flex flex-col gap-2 text-sm">
          {(PLAN_FEATURES[sub?.plan ?? "basic"] ?? []).map((f) => (
            <li key={f} className="flex items-center gap-2"><span className="size-1.5 rounded-full bg-peach" /> {f}</li>
          ))}
        </ul>
        <p className="mt-6 text-xs text-cream/60">Plan changes are handled by MamaCare PK.</p>
      </section>
    </div>
      <Panel title="Vaccine schedule" description="Used to schedule each baby's vaccines when a delivery is saved.">
        <p className="mb-4 rounded-xl bg-amber-soft px-4 py-3 text-sm text-amber-ink">
          This is the default Pakistan EPI schedule. Confirm it with a child specialist or against the current EPI card before using it with real patients.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead className="border-b border-border text-left text-xs text-ink-soft">
              <tr><th className="py-2 font-medium">Age</th><th className="py-2 font-medium">Vaccine</th><th className="py-2 font-medium">Type</th><th className="py-2 font-medium" /></tr>
            </thead>
            <tbody className="divide-y divide-border">
              {(templates ?? []).map((t) => (
                <tr key={t.id} className={t.is_active ? "" : "opacity-50"}>
                  <td className="py-2 text-ink-soft">{offsetLabel(t.offset_days)}</td>
                  <td className="py-2 font-medium text-plum">{t.vaccine_name}{t.dose_label ? ` ${t.dose_label}` : ""}</td>
                  <td className="py-2">{t.is_optional ? <StatusChip tone="plum">Optional</StatusChip> : <StatusChip tone="success">EPI</StatusChip>}</td>
                  <td className="py-2 text-right"><TemplateToggle id={t.id} active={t.is_active} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-5"><AddTemplateForm /></div>
      </Panel>
    </div>
  );
}
