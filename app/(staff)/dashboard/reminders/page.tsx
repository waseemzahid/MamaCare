import Link from "next/link";
import { ListSkeleton } from "@/components/app/skeletons";
import { Suspense } from "react";
import { Baby, CalendarCheck, HeartHandshake, Syringe } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, Panel } from "@/components/app/panel";
import { StatCard } from "@/components/app/stat-card";
import { StatusChip } from "@/components/app/status-chip";
import { GenerateButton, ReminderActions } from "@/components/reminders/reminder-actions";
import { requirePatientAccess } from "@/lib/auth/guards";
import { formatDate, formatDateTime } from "@/lib/labels";
import { pkToday } from "@/lib/pregnancy";
import { createClient } from "@/lib/supabase/server";
import { formatPkPhone } from "@/lib/validation/pk";
import { whatsappUrl } from "@/lib/whatsapp";
import { cn } from "cn";

export const metadata = { title: "Reminders" };

type Search = Promise<{ tab?: string }>;

const KIND = {
  checkup: { label: "Check-up", icon: CalendarCheck, tone: "plum" },
  vaccine: { label: "Vaccine", icon: Syringe, tone: "success" },
  due_date: { label: "Due date", icon: Baby, tone: "warning" },
  payment: { label: "Payment", icon: CalendarCheck, tone: "neutral" },
  postnatal: { label: "Postnatal check-up", icon: HeartHandshake, tone: "plum" },
} as const;

export default function RemindersPage({ searchParams }: { searchParams: Search }) {
  return (
    <>
      <PageHeader
        eyebrow="Reminders"
        title="Today's reminders"
        description="Made every morning at 8:00 AM: 1 day before a check-up, 2 days before a vaccine, 14 days before the due date. Send them free from the clinic's WhatsApp."
        actions={<GenerateButton />}
      />
      <Suspense fallback={<ListSkeleton />}>
        <Reminders searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Reminders({ searchParams }: { searchParams: Search }) {
  await requirePatientAccess();
  const { tab = "pending" } = await searchParams;
  const status = ["pending", "sent", "skipped"].includes(tab) ? tab : "pending";
  const today = pkToday();
  const supabase = await createClient(); // RLS: own clinic
  const [{ data }, { count: pendingCount }, { count: sentToday }] = await Promise.all([
    supabase.from("reminders")
      .select("id, person_id, kind, event_on, remind_on, recipient_name, recipient_phone, message, status, sent_at, persons(full_name)")
      .eq("status", status)
      .order(status === "pending" ? "event_on" : "updated_at", { ascending: status === "pending" })
      .limit(300),
    supabase.from("reminders").select("id", { count: "exact", head: true }).eq("status", "pending"),
    supabase.from("reminders").select("id", { count: "exact", head: true }).eq("status", "sent").gte("sent_at", `${today}T00:00:00+05:00`),
  ]);
  const rows = (data ?? []).filter((r) => status !== "pending" || r.event_on >= today);
  const missed = (data ?? []).filter((r) => status === "pending" && r.event_on < today).length;
  const noPhone = rows.filter((r) => !r.recipient_phone).length;

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-4">
        <StatCard label="To send" value={pendingCount ?? 0} hint="Pending reminders" tone="teal" />
        <StatCard label="Sent today" value={sentToday ?? 0} hint="From this clinic" tone="blush" />
        <StatCard label="No mobile number" value={noPhone} hint="Copy and send another way" tone="amber" />
        <StatCard label="Event passed" value={missed} hint="Pending, but the date is gone" tone="paper" />
      </div>
      <nav className="flex flex-wrap gap-2">
        {[{ k: "pending", l: "To send" }, { k: "sent", l: "Sent" }, { k: "skipped", l: "Skipped" }].map((t) => (
          <Link key={t.k} href={`/dashboard/reminders${t.k === "pending" ? "" : `?tab=${t.k}`}`}
            className={cn("rounded-full px-4 py-1.5 text-sm font-medium ring-1", status === t.k ? "bg-plum text-white ring-plum" : "bg-paper text-ink-soft ring-border hover:text-plum")}>
            {t.l}
          </Link>
        ))}
      </nav>
      <Panel bodyClassName="p-0">
        {rows.length === 0 ? (
          <EmptyState title={status === "pending" ? "Nothing to send right now" : `No ${status} reminders`}>
            {status === "pending" ? "New reminders appear every morning. Press “Check for new reminders” after booking appointments for tomorrow." : ""}
          </EmptyState>
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((r) => {
              const k = KIND[r.kind as keyof typeof KIND];
              const Icon = k.icon;
              const person = Array.isArray(r.persons) ? r.persons[0] : r.persons;
              return (
                <li key={r.id} className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="flex gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-blush text-terracotta"><Icon className="size-4" /></span>
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2">
                        <Link href={`/dashboard/patients/${r.person_id}`} className="font-medium text-plum hover:underline">{person?.full_name}</Link>
                        <StatusChip tone={k.tone}>{k.label}</StatusChip>
                        <span className="text-sm text-ink-soft">{formatDate(r.event_on)}</span>
                      </p>
                      <p className="text-sm text-ink-soft">
                        To: {r.recipient_name ?? "—"} {r.recipient_phone ? `· ${formatPkPhone(r.recipient_phone)}` : "· no mobile number on file"}
                        {r.sent_at ? ` · sent ${formatDateTime(r.sent_at)}` : ""}
                      </p>
                      <p className="mt-1.5 max-w-2xl rounded-xl bg-cream px-3 py-2 text-sm text-plum ring-1 ring-border">{r.message}</p>
                    </div>
                  </div>
                  <ReminderActions id={r.id} status={r.status} message={r.message} waUrl={r.recipient_phone ? whatsappUrl(r.recipient_phone, r.message) : null} />
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}
