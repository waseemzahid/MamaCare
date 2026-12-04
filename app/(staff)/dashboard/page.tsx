import { Suspense } from "react";
import Link from "next/link";
import { ArrowRight, Baby, ShieldCheck, ShieldAlert, Users } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Panel } from "@/components/app/panel";
import { StatCard } from "@/components/app/stat-card";
import { StatusChip } from "@/components/app/status-chip";
import { requireStaff } from "@/lib/auth/dal";
import { isClinical } from "@/lib/auth/guards";
import { formatDate } from "@/lib/labels";
import { RISK_TONE, formatGa, gestationalAge, workingEdd } from "@/lib/pregnancy";
import { ROLE_LABELS, type StaffRole } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Today" };

const ROLE_FOCUS: Record<StaffRole, { title: string; text: string; week: number }[]> = {
  clinic_admin: [
    { title: "Team and permissions", text: "Invite doctors, receptionists, nurses and dispensers.", week: 2 },
    { title: "Family tree", text: "Link husband, children and in-laws, with consent.", week: 3 },
    { title: "Pregnancy dashboard", text: "EDD from LMP, gestational week and who is due soon.", week: 4 },
  ],
  doctor: [
    { title: "Pregnancy dashboard", text: "EDD from LMP, gestational week and risk flags.", week: 4 },
    { title: "Visits and prescriptions", text: "Vitals, BP charts and prescriptions as PDF.", week: 5 },
    { title: "Family and medical history", text: "Conditions, allergies, thalassemia and family links.", week: 3 },
  ],
  receptionist: [
    { title: "Families and consent", text: "Add relatives and record who may receive updates.", week: 3 },
    { title: "Queue and tokens", text: "Today's appointments with token numbers.", week: 6 },
    { title: "Reminders", text: "One-tap “Send on WhatsApp” reminders.", week: 8 },
  ],
  nurse: [
    { title: "Vitals", text: "Record BP, weight and Hb for each visit.", week: 5 },
    { title: "Pregnancy dashboard", text: "Gestational week and due dates at a glance.", week: 4 },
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
  const clinical = isClinical(ctx);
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
            : <StatCard label="Today’s queue" value="–" hint="Appointments arrive in week 6" tone="paper" />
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
              <StatusChip tone={item.week <= 4 ? "success" : "neutral"}>
                {item.week <= 4 ? "Live now" : `Week ${item.week}`}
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
