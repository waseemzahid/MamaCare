import Link from "next/link";
import { Suspense } from "react";
import { Bot, Check, CheckCheck, Clock, Mic, TriangleAlert } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, Panel } from "@/components/app/panel";
import { Tx } from "@/components/i18n/lang";
import { ReplyForm } from "@/components/messages/reply-form";
import { requireMessaging } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/labels";
import { createClient } from "@/lib/supabase/server";
import { formatPkPhone } from "@/lib/validation/pk";
import { nowIso } from "@/lib/ultrasound";
import { cn } from "cn";

export const metadata = { title: "WhatsApp" };

type Search = Promise<{ phone?: string }>;

const SOURCE_LABEL: Record<string, string> = {
  danger_reply: "Automatic danger reply", auto_reply: "Automatic reply", reminder: "Reminder",
  staff_alert: "Staff alert", system: "Automatic", staff: "",
};

export default function MessagesPage({ searchParams }: { searchParams: Search }) {
  return (
    <>
      <PageHeader eyebrow="WhatsApp" title="Patient messages"
        description="Messages patients send to the clinic's WhatsApp number. Danger signs are checked first and raise an alert." />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-2xl bg-blush" />}>
        <Inbox searchParams={searchParams} />
      </Suspense>
    </>
  );
}

function Status({ s }: { s: string }) {
  if (s === "read") return <CheckCheck className="size-3.5 text-teal" aria-label="Read" />;
  if (s === "delivered") return <CheckCheck className="size-3.5" aria-label="Delivered" />;
  if (s === "sent") return <Check className="size-3.5" aria-label="Sent" />;
  if (s === "queued") return <Clock className="size-3.5" aria-label="Sending" />;
  return <span className="text-[11px] font-semibold text-danger"><Tx>{s === "not_configured" ? "Not sent (not connected)" : s === "blocked" ? "Not sent (test mode)" : "Failed"}</Tx></span>;
}

async function Inbox({ searchParams }: { searchParams: Search }) {
  const ctx = await requireMessaging();
  const { phone: selected } = await searchParams;
  const supabase = await createClient(); // RLS: own clinic, messaging roles
  const [{ data: clinic }, { data: recent }, { data: openAlerts }] = await Promise.all([
    supabase.from("clinics").select("wa_phone_number_id, whatsapp_number").eq("id", ctx.clinic.id).single(),
    supabase.from("messages").select("phone, body, kind, direction, created_at, person_id, persons(full_name)")
      .order("created_at", { ascending: false }).limit(500),
    supabase.from("ai_alerts").select("phone, severity").eq("status", "open"),
  ]);

  // One row per phone number, newest first.
  const threads = new Map<string, { phone: string; name: string | null; last: string | null; kind: string; at: string; unansweredIn: boolean }>();
  for (const m of recent ?? []) {
    if (threads.has(m.phone)) continue;
    const p = Array.isArray(m.persons) ? m.persons[0] : m.persons;
    threads.set(m.phone, { phone: m.phone, name: p?.full_name ?? null, last: m.body, kind: m.kind, at: m.created_at, unansweredIn: m.direction === "in" });
  }
  for (const m of recent ?? []) {
    const t = threads.get(m.phone);
    const p = Array.isArray(m.persons) ? m.persons[0] : m.persons;
    if (t && !t.name && p?.full_name) t.name = p.full_name;
  }
  const alertBy = new Map((openAlerts ?? []).map((a) => [a.phone, a.severity]));
  const list = [...threads.values()];
  const current = selected && /^\+[0-9]{8,15}$/.test(selected) ? selected : list[0]?.phone;

  const { data: convo } = current
    ? await supabase.from("messages").select("id, direction, kind, body, source, status, created_at, template_name")
        .eq("phone", current).order("created_at", { ascending: true }).limit(300)
    : { data: [] as never[] };
  const lastIn = [...(convo ?? [])].reverse().find((m) => m.direction === "in");
  const windowOpen = Boolean(lastIn && Date.parse(nowIso()) - Date.parse(lastIn.created_at) < 24 * 3600_000);
  const currentThread = list.find((t) => t.phone === current);

  return (
    <div className="flex flex-col gap-4">
      {!clinic?.wa_phone_number_id && (
        <p className="flex items-start gap-2 rounded-2xl bg-amber-soft px-5 py-3 text-sm text-amber-ink">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          <Tx>{"This clinic's WhatsApp Business number is not connected yet, so no messages arrive here. Ask MamaCare to connect it. Until then, use the free \"Send on WhatsApp\" buttons."}</Tx>
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-[20rem_1fr]">
        <Panel bodyClassName="p-0">
          {list.length === 0 ? (
            <EmptyState title="No messages yet"><Tx>{"When patients write to the clinic's WhatsApp number, their conversations appear here."}</Tx></EmptyState>
          ) : (
            <ul className="max-h-[70vh] divide-y divide-border overflow-y-auto">
              {list.map((t) => (
                <li key={t.phone}>
                  <Link href={`/dashboard/messages?phone=${encodeURIComponent(t.phone)}`}
                    className={cn("flex flex-col gap-0.5 px-4 py-3 hover:bg-cream", t.phone === current && "bg-blush")}>
                    <span className="flex items-center gap-2">
                      {alertBy.get(t.phone) && <span className={cn("size-2.5 rounded-full", alertBy.get(t.phone) === "red" ? "bg-danger" : "bg-amber-ink")} aria-label="Open alert" />}
                      <span className="flex-1 truncate font-semibold text-plum">{t.name ?? formatPkPhone(t.phone)}</span>
                      <span className="text-[11px] text-ink-soft">{formatDateTime(t.at)}</span>
                    </span>
                    <span className="truncate text-sm text-ink-soft" dir="auto">
                      {t.kind === "audio" ? "🎤 Voice note" : t.last ?? "—"}
                    </span>
                    {t.unansweredIn && <span className="text-[11px] font-semibold text-teal"><Tx>Waiting for reply</Tx></span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title={currentThread ? (currentThread.name ?? formatPkPhone(currentThread.phone)) : "Conversation"}
          description={currentThread?.name ? formatPkPhone(currentThread.phone) : undefined}>
          {!current ? (
            <p className="text-sm text-ink-soft"><Tx>Choose a conversation.</Tx></p>
          ) : (
            <div className="flex flex-col gap-4">
              {/* Newest at the bottom; column-reverse keeps the scroll there on load. */}
              <div className="flex max-h-[55vh] flex-col-reverse gap-2 overflow-y-auto rounded-xl bg-cream p-3">
                {[...(convo ?? [])].reverse().map((m) => (
                  <div key={m.id} className={cn("max-w-[85%] rounded-2xl px-3.5 py-2 text-sm shadow-sm", m.direction === "in" ? "self-start bg-white text-plum" : "self-end bg-teal-soft text-plum")}>
                    {m.source !== "patient" && SOURCE_LABEL[m.source] && (
                      <p className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-ink-soft"><Bot className="size-3" /> <Tx>{SOURCE_LABEL[m.source]}</Tx></p>
                    )}
                    {m.kind === "audio" ? <p className="flex items-center gap-1.5 text-ink-soft"><Mic className="size-4" /> <Tx>Voice note</Tx></p>
                      : <div className="flex flex-col gap-2">{(m.body ?? (m.template_name ? `[${m.template_name}]` : "—")).split(/\n{2,}/).map((para: string, i: number) => (
                        <p key={i} className="whitespace-pre-line" dir="auto">{para}</p>))}</div>}
                    <p className="mt-1 flex items-center justify-end gap-1 text-[11px] text-ink-soft">
                      {formatDateTime(m.created_at)} {m.direction === "out" && <Status s={m.status} />}
                    </p>
                  </div>
                ))}
              </div>
              <ReplyForm phone={current} open={windowOpen} />
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
