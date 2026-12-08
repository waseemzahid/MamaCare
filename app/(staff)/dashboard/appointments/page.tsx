import Link from "next/link";
import { ListSkeleton } from "@/components/app/skeletons";
import { Suspense } from "react";
import { ChevronLeft, ChevronRight, Stethoscope } from "lucide-react";
import { BookAppointmentForm, StatusButtons } from "@/components/appointments/appointment-forms";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, Panel } from "@/components/app/panel";
import { StatCard } from "@/components/app/stat-card";
import { StatusChip } from "@/components/app/status-chip";
import { APPT_STATUS_LABEL, APPT_STATUS_TONE, PURPOSE_LABEL, formatTime, weekStart } from "@/lib/appointments";
import { isClinical, requirePatientAccess } from "@/lib/auth/guards";
import { patientNo } from "@/lib/patients";
import { addDays, pkToday } from "@/lib/pregnancy";
import { createClient } from "@/lib/supabase/server";
import { cn } from "cn";

export const metadata = { title: "Appointments" };

type Search = Promise<{ view?: string; date?: string }>;

export default function AppointmentsPage({ searchParams }: { searchParams: Search }) {
  return (
    <>
      <PageHeader eyebrow="Appointments" title="Queue and calendar" description="Check patients in to give them a token. Tokens follow arrival order." />
      <Suspense fallback={<ListSkeleton />}>
        <Appointments searchParams={searchParams} />
      </Suspense>
    </>
  );
}

type Row = {
  id: string; person_id: string; scheduled_on: string; scheduled_time: string | null; purpose: string; status: string;
  token_no: number | null; notes: string | null; doctor_id: string | null;
  persons: { full_name: string; patient_no: number } | { full_name: string; patient_no: number }[] | null;
};

const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v);

async function Appointments({ searchParams }: { searchParams: Search }) {
  const ctx = await requirePatientAccess();
  const clinical = isClinical(ctx);
  const sp = await searchParams;
  const today = pkToday();
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : today;
  const view = sp.view === "week" ? "week" : "queue";
  const supabase = await createClient();

  const [{ data: patients }, { data: doctors }] = await Promise.all([
    supabase.from("persons").select("id, full_name, patient_no").order("patient_no", { ascending: false }).limit(2000),
    supabase.from("staff").select("id, name").in("role", ["doctor", "clinic_admin"]).order("name"),
  ]);
  const patientOptions = (patients ?? []).map((p) => ({ id: p.id, label: `${patientNo(p.patient_no)} · ${p.full_name}` }));
  const doctorName = Object.fromEntries((doctors ?? []).map((d) => [d.id, d.name]));

  const tabs = (
    <nav className="flex flex-wrap items-center gap-2">
      {[{ k: "queue", l: "Daily queue" }, { k: "week", l: "Week calendar" }].map((t) => (
        <Link key={t.k} href={`/dashboard/appointments?view=${t.k}&date=${date}`}
          className={cn("rounded-full px-4 py-1.5 text-sm font-medium ring-1", view === t.k ? "bg-plum text-white ring-plum" : "bg-paper text-ink-soft ring-border hover:text-plum")}>
          {t.l}
        </Link>
      ))}
    </nav>
  );

  if (view === "week") {
    const start = weekStart(date);
    const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
    const { data } = await supabase
      .from("appointments")
      .select("id, person_id, scheduled_on, scheduled_time, purpose, status, token_no, notes, doctor_id, persons(full_name, patient_no)")
      .gte("scheduled_on", days[0]).lte("scheduled_on", days[6])
      .order("scheduled_time", { nullsFirst: false });
    const rows = (data ?? []) as Row[];
    const fmt = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-PK", { ...o, timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
    return (
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {tabs}
          <div className="flex items-center gap-2">
            <Link aria-label="Previous week" href={`/dashboard/appointments?view=week&date=${addDays(start, -7)}`} className="rounded-full p-2 ring-1 ring-border hover:bg-blush"><ChevronLeft className="size-4" /></Link>
            <span className="min-w-44 text-center text-sm font-semibold text-plum">{fmt(days[0], { day: "numeric", month: "short" })} – {fmt(days[6], { day: "numeric", month: "short", year: "numeric" })}</span>
            <Link aria-label="Next week" href={`/dashboard/appointments?view=week&date=${addDays(start, 7)}`} className="rounded-full p-2 ring-1 ring-border hover:bg-blush"><ChevronRight className="size-4" /></Link>
            <Link href={`/dashboard/appointments?view=week&date=${today}`} className="rounded-full px-3 py-1.5 text-sm font-medium text-teal hover:underline">This week</Link>
          </div>
        </div>
        <div className="grid gap-3 md:grid-cols-7">
          {days.map((d) => {
            const list = rows.filter((r) => r.scheduled_on === d && r.status !== "cancelled");
            return (
              <div key={d} className={cn("flex min-h-40 flex-col gap-2 rounded-2xl bg-paper p-3 ring-1", d === today ? "ring-2 ring-terracotta" : "ring-border")}>
                <Link href={`/dashboard/appointments?view=queue&date=${d}`} className="flex items-baseline justify-between hover:underline">
                  <span className="text-xs font-semibold tracking-wide text-ink-soft uppercase">{fmt(d, { weekday: "short" })}</span>
                  <span className="font-display text-lg font-semibold text-plum">{fmt(d, { day: "numeric" })}</span>
                </Link>
                {list.length === 0 ? <p className="text-xs text-muted-foreground">Free</p> : list.map((r) => {
                  const p = one(r.persons);
                  return (
                    <Link key={r.id} href={`/dashboard/patients/${r.person_id}`} className="rounded-lg bg-cream px-2 py-1.5 text-xs ring-1 ring-border hover:bg-blush">
                      <p className="font-semibold text-plum">{r.scheduled_time ? formatTime(r.scheduled_time) : "Any time"}</p>
                      <p className="truncate text-plum">{p?.full_name}</p>
                      <p className="truncate text-ink-soft">{PURPOSE_LABEL[r.purpose]}</p>
                    </Link>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  const { data } = await supabase
    .from("appointments")
    .select("id, person_id, scheduled_on, scheduled_time, purpose, status, token_no, notes, doctor_id, persons(full_name, patient_no)")
    .eq("scheduled_on", date)
    .order("token_no", { nullsFirst: false })
    .order("scheduled_time", { nullsFirst: false });
  const rows = (data ?? []) as Row[];
  const waiting = rows.filter((r) => r.status === "checked_in");
  const withDoctor = rows.filter((r) => r.status === "in_consultation");
  const notArrived = rows.filter((r) => r.status === "scheduled");
  const done = rows.filter((r) => ["completed", "cancelled", "no_show"].includes(r.status));
  const label = new Intl.DateTimeFormat("en-PK", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

  const item = (r: Row) => {
    const p = one(r.persons);
    return (
      <li key={r.id} className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <span className={cn("flex size-12 shrink-0 flex-col items-center justify-center rounded-2xl font-display leading-none",
            r.token_no ? "bg-terracotta text-white" : "bg-blush text-ink-soft")}>
            <span className="text-[9px] font-sans font-semibold tracking-wider uppercase opacity-80">Token</span>
            <span className="text-lg font-semibold">{r.token_no ?? "–"}</span>
          </span>
          <div className="min-w-0">
            <Link href={`/dashboard/patients/${r.person_id}`} className="font-medium text-plum hover:underline">{p?.full_name}</Link>
            <p className="text-sm text-ink-soft">
              {p ? patientNo(p.patient_no) : ""} · {PURPOSE_LABEL[r.purpose]}
              {r.scheduled_time ? ` · ${formatTime(r.scheduled_time)}` : ""}
              {r.doctor_id && doctorName[r.doctor_id] ? ` · ${doctorName[r.doctor_id]}` : ""}
            </p>
            {r.notes && <p className="text-xs text-muted-foreground">{r.notes}</p>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusChip tone={APPT_STATUS_TONE[r.status as keyof typeof APPT_STATUS_TONE]}>{APPT_STATUS_LABEL[r.status]}</StatusChip>
          {clinical && (r.status === "checked_in" || r.status === "in_consultation") && (
            <Link href={`/dashboard/visits/new?person=${r.person_id}&appointment=${r.id}`} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-plum px-3 text-sm font-medium text-white hover:bg-plum-700">
              <Stethoscope className="size-4" /> Start visit
            </Link>
          )}
          {date === today && <StatusButtons id={r.id} status={r.status} />}
        </div>
      </li>
    );
  };

  const section = (title: string, list: Row[], empty: string) => (
    <Panel title={`${title} (${list.length})`} bodyClassName="p-0">
      {list.length === 0 ? <p className="px-5 py-4 text-sm text-muted-foreground">{empty}</p> : (
        <ul className="divide-y divide-border">{list.map((r) => item(r))}</ul>
      )}
    </Panel>
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {tabs}
        <div className="flex items-center gap-2">
          <Link aria-label="Previous day" href={`/dashboard/appointments?date=${addDays(date, -1)}`} className="rounded-full p-2 ring-1 ring-border hover:bg-blush"><ChevronLeft className="size-4" /></Link>
          <span className="min-w-48 text-center text-sm font-semibold text-plum">{date === today ? `Today · ${label}` : label}</span>
          <Link aria-label="Next day" href={`/dashboard/appointments?date=${addDays(date, 1)}`} className="rounded-full p-2 ring-1 ring-border hover:bg-blush"><ChevronRight className="size-4" /></Link>
          {date !== today && <Link href="/dashboard/appointments" className="text-sm font-medium text-teal hover:underline">Today</Link>}
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-4">
        <StatCard label="Waiting" value={waiting.length} hint="Checked in" tone="amber" />
        <StatCard label="With doctor" value={withDoctor.length} hint="In consultation" tone="teal" />
        <StatCard label="Not arrived" value={notArrived.length} hint="Booked for this day" tone="paper" />
        <StatCard label="Done" value={rows.filter((r) => r.status === "completed").length} hint={`${rows.length} booked in total`} tone="blush" />
      </div>
      <div className="grid items-start gap-6 xl:grid-cols-[1fr_340px]">
        <div className="flex flex-col gap-6">
          {rows.length === 0 ? (
            <Panel><EmptyState title="No appointments on this day">Book one on the right, or check in a walk-in patient.</EmptyState></Panel>
          ) : (
            <>
              {section("With doctor", withDoctor, "Nobody is with the doctor.")}
              {section("Waiting", waiting, "Nobody is waiting.")}
              {section("Not arrived yet", notArrived, "Everyone booked has arrived.")}
              {done.length > 0 && section("Finished", done, "")}
            </>
          )}
        </div>
        <Panel title="Book or check in" description="Walk-ins get the next token straight away.">
          <BookAppointmentForm patients={patientOptions} doctors={doctors ?? []} defaultDate={date >= today ? date : today} />
        </Panel>
      </div>
    </div>
  );
}
