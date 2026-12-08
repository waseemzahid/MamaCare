import Link from "next/link";
import { ListSkeleton } from "@/components/app/skeletons";
import { Suspense } from "react";
import { BookOpenCheck, Bot, Check, CheckCheck, Clock, FileText, Mic, Stethoscope, TriangleAlert } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, Panel } from "@/components/app/panel";
import { Tx } from "@/components/i18n/lang";
import { ReplyForm } from "@/components/messages/reply-form";
import { TakeOverForm } from "@/components/messages/takeover-form";
import type { LabValue } from "@/lib/ai/lab";
import { requireMessaging } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/labels";
import { createClient } from "@/lib/supabase/server";
import { formatPkPhone } from "@/lib/validation/pk";
import { nowIso } from "@/lib/ultrasound";
import { cn } from "cn";

export const metadata = { title: "WhatsApp" };

type Search = Promise<{ phone?: string; view?: string }>;

const SOURCE_LABEL: Record<string, string> = {
  danger_reply: "Automatic danger reply", auto_reply: "Automatic reply", reminder: "Reminder",
  staff_alert: "Staff alert", system: "Automatic", staff: "",
  ai_reply: "AI assistant", ai_report: "AI assistant: report explained, doctor to check", ai_handoff: "AI assistant: passed to the doctor",
};

export default function MessagesPage({ searchParams }: { searchParams: Search }) {
  return (
    <>
      <PageHeader eyebrow="WhatsApp" title="Patient messages"
        description="Messages patients send to the clinic's WhatsApp number. Danger signs are checked first and raise an alert. Questions the AI could not answer are marked Needs doctor." />
      <Suspense fallback={<ListSkeleton />}>
        <Inbox searchParams={searchParams} />
      </Suspense>
    </>
  );
}

type MediaRow = { id: string; kind: string; transcript: string | null; extracted: LabValue[] | null };
const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] : x) ?? null;

/** What the patient sent (or the doctor's recording we sent), with the AI's transcript or the values it read. */
function Attachment({ m }: { m: { kind: string; voice_clip_id: string | null; message_media: MediaRow | MediaRow[] | null } }) {
  const f = one(m.message_media);
  const src = f ? `/dashboard/messages/media/${f.id}` : m.voice_clip_id ? `/dashboard/knowledge/voice/${m.voice_clip_id}` : null;
  if (m.kind === "audio") {
    return (
      <div className="flex flex-col gap-1.5">
        <p className="flex items-center gap-1.5 text-ink-soft"><Mic className="size-4" /> <Tx>{m.voice_clip_id ? "Doctor's recording" : "Voice note"}</Tx></p>
        {src && <audio controls preload="none" src={src} className="h-9 w-64 max-w-full" />}
        {f?.transcript && <p dir="auto"><span className="block text-[11px] font-semibold text-ink-soft"><Tx>Written by AI, may contain mistakes:</Tx></span>{f.transcript}</p>}
      </div>
    );
  }
  if (!f || !src) return null;
  return (
    <div className="mb-1 flex flex-col gap-1.5">
      <a href={src} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 font-medium text-teal hover:underline"><FileText className="size-4" /> <Tx>{f.kind === "image" ? "Open photo" : "Open file"}</Tx></a>
      {f.extracted?.length ? (
        <details>
          <summary className="text-[11px] font-semibold text-ink-soft"><Tx>Values read by AI, may contain mistakes</Tx></summary>
          <ul className="text-xs" dir="ltr">{f.extracted.map((v, i) => <li key={i}>{v.test}: {v.value} {v.unit} {v.range && `(${v.range})`}</li>)}</ul>
        </details>
      ) : null}
    </div>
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
  const { phone: selected, view } = await searchParams;
  const doctorView = view === "doctor";
  const supabase = await createClient(); // RLS: own clinic, messaging roles
  const [{ data: clinic }, { data: recent }, { data: openAlerts }, { data: aiSettings }, { data: controls }] = await Promise.all([
    supabase.from("clinics").select("wa_connected, whatsapp_number").eq("id", ctx.clinic.id).single(),
    supabase.from("messages").select("phone, body, kind, direction, source, created_at, person_id, persons(full_name)")
      .order("created_at", { ascending: false }).limit(500),
    supabase.from("ai_alerts").select("phone, severity").eq("status", "open"),
    supabase.from("clinic_ai_settings").select("enabled").maybeSingle(),
    supabase.from("conversation_controls").select("phone, ai_paused").eq("ai_paused", true).limit(1000),
  ]);
  const aiOn = Boolean(aiSettings?.enabled);
  const pausedPhones = new Set((controls ?? []).map((c) => c.phone));

  // One row per phone number, newest first.
  // "Needs doctor": the newest message is the AI's hand-over (or a new question after it) and no staff reply since.
  const threads = new Map<string, { phone: string; name: string | null; last: string | null; kind: string; at: string; unansweredIn: boolean; needsDoctor: boolean }>();
  for (const m of recent ?? []) {
    if (threads.has(m.phone)) continue;
    const p = Array.isArray(m.persons) ? m.persons[0] : m.persons;
    const lastOut = (recent ?? []).find((x) => x.phone === m.phone && x.direction === "out");
    threads.set(m.phone, {
      phone: m.phone, name: p?.full_name ?? null, last: m.body, kind: m.kind, at: m.created_at, unansweredIn: m.direction === "in",
      needsDoctor: lastOut?.source === "ai_handoff" || lastOut?.source === "ai_report",
    });
  }
  for (const m of recent ?? []) {
    const t = threads.get(m.phone);
    const p = Array.isArray(m.persons) ? m.persons[0] : m.persons;
    if (t && !t.name && p?.full_name) t.name = p.full_name;
  }
  const alertBy = new Map((openAlerts ?? []).map((a) => [a.phone, a.severity]));
  const allThreads = [...threads.values()];
  const needCount = allThreads.filter((t) => t.needsDoctor).length;
  const list = doctorView ? allThreads.filter((t) => t.needsDoctor) : allThreads;
  const current = selected && /^\+[0-9]{8,15}$/.test(selected) ? selected : list[0]?.phone;

  const { data: convo } = current
    ? await supabase.from("messages").select("id, direction, kind, body, source, status, created_at, template_name, kb_entry_ids, voice_clip_id, message_media(id, kind, transcript, extracted)")
        .eq("phone", current).order("created_at", { ascending: true }).limit(300)
    : { data: [] as never[] };
  const lastIn = [...(convo ?? [])].reverse().find((m) => m.direction === "in");
  const windowOpen = Boolean(lastIn && Date.parse(nowIso()) - Date.parse(lastIn.created_at) < 24 * 3600_000);
  const currentThread = allThreads.find((t) => t.phone === current);
  const kbIds = [...new Set((convo ?? []).flatMap((m) => (m.kb_entry_ids as string[] | null) ?? []))];
  const { data: kbUsed } = kbIds.length
    ? await supabase.from("kb_entries").select("id, question").in("id", kbIds)
    : { data: [] as { id: string; question: string }[] };
  const kbQuestion = new Map((kbUsed ?? []).map((k) => [k.id, k.question]));
  const qs = (phone: string) => `/dashboard/messages?${doctorView ? "view=doctor&" : ""}phone=${encodeURIComponent(phone)}`;

  return (
    <div className="flex flex-col gap-4">
      {!clinic?.wa_connected && (
        <p className="flex items-start gap-2 rounded-2xl bg-amber-soft px-5 py-3 text-sm text-amber-ink">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          <Tx>{"This clinic's WhatsApp number is not connected yet, so no messages arrive here. Ask MamaCare to connect it. Until then, use the free \"Send on WhatsApp\" buttons."}</Tx>
        </p>
      )}
      {aiOn && (
        <nav className="flex flex-wrap gap-2">
          {[{ k: "all", l: "All conversations" }, { k: "doctor", l: "Needs doctor" }].map((t) => (
            <Link key={t.k} href={t.k === "doctor" ? "/dashboard/messages?view=doctor" : "/dashboard/messages"}
              className={cn("rounded-full px-4 py-1.5 text-sm font-medium ring-1", (doctorView ? "doctor" : "all") === t.k ? "bg-plum text-white ring-plum" : "bg-paper text-ink-soft ring-border hover:text-plum")}>
              <Tx>{t.l}</Tx>{t.k === "doctor" ? ` (${needCount})` : ""}
            </Link>
          ))}
        </nav>
      )}
      <div className="grid gap-4 lg:grid-cols-[20rem_1fr]">
        <Panel bodyClassName="p-0">
          {list.length === 0 ? (
            <EmptyState title="No messages yet"><Tx>{"When patients write to the clinic's WhatsApp number, their conversations appear here."}</Tx></EmptyState>
          ) : (
            <ul className="max-h-[70vh] divide-y divide-border overflow-y-auto">
              {list.map((t) => (
                <li key={t.phone}>
                  <Link href={qs(t.phone)}
                    className={cn("flex flex-col gap-0.5 px-4 py-3 hover:bg-cream", t.phone === current && "bg-blush")}>
                    <span className="flex items-center gap-2">
                      {alertBy.get(t.phone) && <span className={cn("size-2.5 rounded-full", alertBy.get(t.phone) === "red" ? "bg-danger" : "bg-amber-ink")} aria-label="Open alert" />}
                      <span className="flex-1 truncate font-semibold text-plum">{t.name ?? formatPkPhone(t.phone)}</span>
                      <span className="text-[11px] text-ink-soft">{formatDateTime(t.at)}</span>
                    </span>
                    <span className="truncate text-sm text-ink-soft" dir="auto">
                      {t.kind === "audio" ? "🎤 Voice note" : t.last ?? (t.kind === "image" ? "📷 Photo" : t.kind === "document" ? "📄 File" : "—")}
                    </span>
                    {t.needsDoctor
                      ? <span className="flex items-center gap-1 text-[11px] font-semibold text-amber-ink"><Stethoscope className="size-3" /> <Tx>Needs doctor</Tx></span>
                      : t.unansweredIn && <span className="text-[11px] font-semibold text-teal"><Tx>Waiting for reply</Tx></span>}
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
                    <Attachment m={m} />
                    {m.kind !== "audio" && (m.body || m.template_name || !one(m.message_media)) && <div className="flex flex-col gap-2">{(m.body ?? (m.template_name ? `[${m.template_name}]` : "—")).split(/\n{2,}/).map((para: string, i: number) => (
                        <p key={i} className="whitespace-pre-line" dir="auto">{para}</p>))}</div>}
                    {m.source === "ai_reply" && (m.kb_entry_ids as string[] | null)?.length ? (
                      <p className="mt-1.5 flex items-start gap-1 text-[11px] text-ink-soft">
                        <BookOpenCheck className="mt-0.5 size-3 shrink-0" />
                        <span><Tx>From approved answer:</Tx> {(m.kb_entry_ids as string[]).map((id) => kbQuestion.get(id) ?? "—").join(" · ")}</span>
                      </p>
                    ) : null}
                    <p className="mt-1 flex items-center justify-end gap-1 text-[11px] text-ink-soft">
                      {formatDateTime(m.created_at)} {m.direction === "out" && <Status s={m.status} />}
                    </p>
                  </div>
                ))}
              </div>
              {aiOn && <TakeOverForm phone={current} paused={pausedPhones.has(current)} />}
              <ReplyForm phone={current} open={windowOpen} />
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
