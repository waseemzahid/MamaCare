import { Suspense } from "react";
import Link from "next/link";
import { ArrowRight, Baby, BellRing, CalendarDays, ShieldCheck, ShieldAlert, Syringe, Users } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Panel } from "@/components/app/panel";
import { StatCard } from "@/components/app/stat-card";
import { StatusChip } from "@/components/app/status-chip";
import { requireStaff } from "@/lib/auth/dal";
import { isClinical } from "@/lib/auth/guards";
import { formatDate } from "@/lib/labels";
import { RISK_TONE, addDays, formatGa, gestationalAge, pkToday, workingEdd } from "@/lib/pregnancy";
import { ROLE_LABELS, type StaffRole } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Today" };

const ROLE_FOCUS: Record<StaffRole, { title: string; text: string; week: number }[]> = {
  clinic_admin: [
    { title: "Visits and prescriptions", text: "Vitals, BP charts, reports and printable prescriptions.", week: 5 },
    { title: "Delivery and vaccines", text: "Baby profile and EPI schedule created automatically.", week: 7 },
    { title: "Billing and packages", text: "Delivery packages, advances, invoices and savings plans.", week: 9 },
  ],
  doctor: [
    { title: "Visits and prescriptions", text: "Vitals, BP and weight charts, prescription PDF.", week: 5 },
    { title: "Delivery record", text: "Saving a delivery creates the baby and the vaccine schedule.", week: 7 },
    { title: "High-risk list", text: "Every morning, the patients to review first.", week: 11 },
  ],
  receptionist: [
    { title: "Queue and tokens", text: "Check patients in; tokens follow arrival order.", week: 6 },
    { title: "Reminders", text: "One-tap “Send on WhatsApp” from the clinic phone.", week: 8 },
    { title: "Billing", text: "Advances, invoices and instalments.", week: 9 },
  ],
  nurse: [
    { title: "Vitals", text: "Record BP, weight, Hb and fetal heart rate.", week: 5 },
    { title: "Vaccinations due", text: "EPI schedule for every child, mark given in one tap.", week: 7 },
    { title: "Growth records", text: "Weight, height and head circumference charts.", week: 7 },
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
  const clinical = isClinical(ctx);
  const todayIso = pkToday();
  const [{ count: waitingCount }, { count: bookedToday }, { count: remindersPending }, { count: vaccinesWeek }] = canSeePatients
    ? await Promise.all([
        supabase.from("appointments").select("id", { count: "exact", head: true }).eq("scheduled_on", todayIso).eq("status", "checked_in"),
        supabase.from("appointments").select("id", { count: "exact", head: true }).eq("scheduled_on", todayIso).not("status", "in", "(cancelled,no_show)"),
        supabase.from("reminders").select("id", { count: "exact", head: true }).eq("status", "pending").gte("event_on", todayIso),
        supabase.from("vaccinations").select("id", { count: "exact", head: true }).is("given_on", null).lte("due_on", addDays(todayIso, 7)),
      ])
    : [{ count: null }, { count: null }, { count: null }, { count: null }];
  const { data: pregs } = clinical
    ? await supabase.from("pregnancies").select("id, edd_by_lmp, ultrasound_edd, risk_level, persons(full_name)").eq("status", "active").limit(1000)
    : { data: null };
  const dueSoon = (pregs ?? [])
    .map((p) => { const { edd } = workingEdd(p); const person = Array.isArray(p.persons) ? p.persons[0] : p.persons; return { ...p, edd, person, ga: edd ? gestationalAge(edd) : null }; })
    .filter((p) => p.ga && p.ga.daysToEdd <= 30)
    .sort((a, b) => (a.edd ?? "").localeCompare(b.edd ?? ""))
    .slice(0, 6);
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
          clinical
            ? <StatCard label="Active pregnancies" value={pregs?.length ?? 0} hint={`${dueSoon.length} due in the next 30 days`} tone="teal" icon={<Baby className="size-4" />} />
            : <StatCard label="Today’s queue" value={bookedToday ?? "–"} hint={`${waitingCount ?? 0} waiting now`} tone="teal" icon={<CalendarDays className="size-4" />} />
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

      {canSeePatients && (
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            { href: "/dashboard/appointments", icon: CalendarDays, label: "Queue today", value: `${bookedToday ?? 0} booked · ${waitingCount ?? 0} waiting` },
            { href: "/dashboard/reminders", icon: BellRing, label: "Reminders to send", value: `${remindersPending ?? 0} pending` },
            { href: "/dashboard/vaccines", icon: Syringe, label: "Vaccines", value: `${vaccinesWeek ?? 0} due or overdue this week` },
          ].map((q) => (
            <Link key={q.href} href={q.href} className="flex items-center gap-3 rounded-2xl bg-paper px-4 py-3 ring-1 ring-border transition hover:-translate-y-0.5 hover:shadow-md">
              <span className="flex size-10 items-center justify-center rounded-full bg-blush text-terracotta"><q.icon className="size-4" /></span>
              <span><span className="block text-sm font-semibold text-plum">{q.label}</span><span className="block text-xs text-ink-soft">{q.value}</span></span>
              <ArrowRight className="ml-auto size-4 text-ink-soft" />
            </Link>
          ))}
        </div>
      )}

      {clinical && (
        <Panel
          title="Due in the next 30 days"
          description="Plan delivery, packages and blood donors early."
          actions={<Link href="/dashboard/pregnancies?view=due" className="inline-flex items-center gap-1 text-sm font-medium text-teal hover:underline">All <ArrowRight className="size-4" /></Link>}
          bodyClassName={dueSoon.length ? "p-0" : undefined}
        >
          {dueSoon.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nobody is due in the next 30 days.</p>
          ) : (
            <ul className="divide-y divide-border">
              {dueSoon.map((p) => (
                <li key={p.id}>
                  <Link href={`/dashboard/pregnancies/${p.id}`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-blush/50">
                    <span className="font-medium text-plum">{p.person?.full_name}</span>
                    <span className="flex items-center gap-3 text-sm">
                      <span className="text-ink-soft">{p.ga ? formatGa(p.ga) : ""}</span>
                      <span className="font-medium text-plum">{formatDate(p.edd)}</span>
                      <StatusChip tone={RISK_TONE[p.risk_level as keyof typeof RISK_TONE]}>{p.risk_level}</StatusChip>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}

      <Panel title="Coming to your workspace" description="MamaCare is being built in stages. Here is what is live and what lands next for your role.">
        <div className="grid gap-4 md:grid-cols-3">
          {ROLE_FOCUS[ctx.staff.role].map((item) => (
            <div key={item.title} className="flex flex-col gap-2 rounded-xl bg-cream p-4 ring-1 ring-border">
              <StatusChip tone={item.week <= 8 ? "success" : "neutral"}>
                {item.week <= 8 ? "Live now" : `Week ${item.week}`}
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
