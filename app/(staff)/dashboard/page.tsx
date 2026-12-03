import { Suspense } from "react";
import Link from "next/link";
import { ArrowRight, ShieldCheck, ShieldAlert, Users } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Panel } from "@/components/app/panel";
import { StatCard } from "@/components/app/stat-card";
import { StatusChip } from "@/components/app/status-chip";
import { requireStaff } from "@/lib/auth/dal";
import { ROLE_LABELS, type StaffRole } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Today" };

const ROLE_FOCUS: Record<StaffRole, { title: string; text: string; week: number }[]> = {
  clinic_admin: [
    { title: "Team and permissions", text: "Invite doctors, receptionists, nurses and dispensers.", week: 2 },
    { title: "Patients and families", text: "Register mothers and link the whole family.", week: 3 },
    { title: "Reports and billing", text: "Daily income, missed check-ups and high-risk lists.", week: 11 },
  ],
  doctor: [
    { title: "Pregnancy dashboard", text: "EDD from LMP, gestational week and risk flags.", week: 4 },
    { title: "Visits and prescriptions", text: "Vitals, BP charts and prescriptions as PDF.", week: 5 },
    { title: "High-risk list", text: "Every morning, the patients to review first.", week: 11 },
  ],
  receptionist: [
    { title: "Patient registration", text: "Register new mothers and find old records fast.", week: 2 },
    { title: "Queue and tokens", text: "Today's appointments with token numbers.", week: 6 },
    { title: "Reminders", text: "One-tap “Send on WhatsApp” reminders.", week: 8 },
  ],
  nurse: [
    { title: "Vitals", text: "Record BP, weight and Hb for each visit.", week: 5 },
    { title: "Vaccinations due", text: "EPI schedule for every child.", week: 7 },
    { title: "Growth records", text: "Weight, height and head circumference.", week: 7 },
  ],
  dispenser: [
    { title: "Medicine sales", text: "Receipts and sales from the dispensary.", week: 10 },
    { title: "Stock alerts", text: "Low-stock and near-expiry batches.", week: 10 },
    { title: "Batches", text: "Track every batch and its expiry date.", week: 10 },
  ],
};

export default function TodayPage() {
  return (
    <Suspense fallback={<div className="h-40 animate-pulse rounded-2xl bg-blush" />}>
      <Today />
    </Suspense>
  );
}

async function Today() {
  const ctx = await requireStaff();
  const supabase = await createClient();
  const { count: teamCount } = await supabase.from("staff").select("id", { count: "exact", head: true });
  const canSeePatients = ctx.staff.role !== "dispenser";
  const { count: patientCount } = canSeePatients
    ? await supabase.from("persons").select("id", { count: "exact", head: true })
    : { count: null };
  const { data: sub } =
    ctx.staff.role === "clinic_admin"
      ? await supabase.from("subscriptions").select("plan, status, pilot_ends_at").maybeSingle()
      : { data: null };

  const today = new Intl.DateTimeFormat("en-PK", { weekday: "long", day: "numeric", month: "long" }).format(new Date());
  const firstName = ctx.staff.name.replace(/^Dr\.?\s+/i, "Dr. ").split(" ").slice(0, 2).join(" ");

  return (
    <>
      <PageHeader
        eyebrow={today}
        title={`Good day, ${firstName}`}
        description={`${ROLE_LABELS[ctx.staff.role]} at ${ctx.clinic.name}, ${ctx.clinic.city}.`}
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Team members" value={teamCount ?? "–"} hint="Active in your clinic" icon={<Users className="size-4" />} />
        <StatCard label="Patients registered" value={patientCount ?? "–"} hint={canSeePatients ? "In your clinic register" : "Name lookup arrives in week 10"} tone="paper" />
        {sub ? (
          <StatCard
            label="Your plan"
            value={<span className="capitalize">{sub.plan}</span>}
            hint={sub.status === "pilot" && sub.pilot_ends_at ? `Free pilot until ${new Date(sub.pilot_ends_at).toLocaleDateString("en-PK")}` : `Status: ${sub.status}`}
            tone="teal"
          />
        ) : (
          <StatCard label="Today’s queue" value="–" hint="Appointments arrive in week 6" tone="paper" />
        )}
        <StatCard
          label="2-step login"
          value={ctx.aal === "aal2" ? "On" : "Off"}
          hint={ctx.aal === "aal2" ? "Your account is protected" : "Recommended for every account"}
          tone={ctx.aal === "aal2" ? "teal" : "amber"}
          icon={ctx.aal === "aal2" ? <ShieldCheck className="size-4" /> : <ShieldAlert className="size-4" />}
        />
      </div>

      {ctx.aal !== "aal2" && (
        <div className="flex flex-col gap-3 rounded-2xl bg-amber-soft px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-amber-ink">
            <span className="font-semibold">Protect patient records.</span> Turn on 2-step login with any authenticator app. It takes a minute.
          </p>
          <Link href="/mfa" className="inline-flex items-center gap-1.5 text-sm font-semibold text-amber-ink hover:underline">
            Turn it on <ArrowRight className="size-4" />
          </Link>
        </div>
      )}

      <Panel title="Coming to your workspace" description="MamaCare is being built in stages. Here is what lands next for your role.">
        <div className="grid gap-4 md:grid-cols-3">
          {ROLE_FOCUS[ctx.staff.role].map((item) => (
            <div key={item.title} className="flex flex-col gap-2 rounded-xl bg-cream p-4 ring-1 ring-border">
              <StatusChip tone={item.week <= 2 ? "success" : "neutral"}>
                {item.week <= 2 ? "This week" : `Week ${item.week}`}
              </StatusChip>
              <p className="font-display text-lg font-semibold text-plum">{item.title}</p>
              <p className="text-sm text-muted-foreground">{item.text}</p>
            </div>
          ))}
        </div>
      </Panel>
    </>
  );
}
