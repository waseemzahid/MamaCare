import { Suspense } from "react";
import { PageHeader } from "@/components/app/page-header";
import { Panel } from "@/components/app/panel";
import { StatusChip, SUBSCRIPTION_STATUS_TONE } from "@/components/app/status-chip";
import { ClinicContactForm } from "@/components/staff/clinic-contact-form";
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
      <Suspense fallback={<div className="h-64 animate-pulse rounded-2xl bg-blush" />}>
        <Settings />
      </Suspense>
    </>
  );
}

async function Settings() {
  await requireClinicAdmin();
  const supabase = await createClient();
  const [{ data: clinic }, { data: sub }] = await Promise.all([
    supabase.from("clinics").select("name, city, type, phone, whatsapp_number").maybeSingle(),
    supabase.from("subscriptions").select("plan, status, pilot_ends_at, renews_at").maybeSingle(),
  ]);
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[1.4fr_1fr]">
      <Panel title="Clinic contact">
        <div className="mb-5 grid gap-1 rounded-xl bg-cream p-4 ring-1 ring-border">
          <p className="font-display text-lg font-semibold text-plum">{clinic?.name}</p>
          <p className="text-sm text-muted-foreground">{clinic?.city} · {clinic ? CLINIC_TYPE_LABEL[clinic.type] : ""}</p>
          <p className="text-xs text-muted-foreground">To change the name or city, contact MamaCare PK.</p>
        </div>
        <ClinicContactForm phone={formatPkPhone(clinic?.phone ?? null)} whatsapp={formatPkPhone(clinic?.whatsapp_number ?? null)} />
      </Panel>
      <section className="overflow-hidden rounded-2xl bg-plum p-6 text-cream">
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
  );
}
