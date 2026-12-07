import Link from "next/link";
import { Suspense } from "react";
import { Bot, CircleCheck, TriangleAlert } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, Panel } from "@/components/app/panel";
import { StatCard } from "@/components/app/stat-card";
import { StatusChip } from "@/components/app/status-chip";
import { Tx } from "@/components/i18n/lang";
import { VoiceClip } from "@/components/ai/voice-clip";
import { AiToggle, DoctorToolsToggle, KbEntryForm, KbStatusButton, StarterButton } from "@/components/knowledge/kb-forms";
import { KB_TOPICS } from "@/lib/ai/kb-topics";
import { aiConfigured } from "@/lib/ai/gemini";
import { requireKbEditor } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/labels";
import { createClient } from "@/lib/supabase/server";
import { cn } from "cn";

export const metadata = { title: "AI assistant" };

type Search = Promise<{ tab?: string }>;
const TABS = [
  { k: "approved", l: "Approved" },
  { k: "draft", l: "Waiting for a doctor" },
  { k: "retired", l: "Retired" },
] as const;
const topicLabel = (v: string) => KB_TOPICS.find((t) => t.value === v)?.label ?? v;

export default function KnowledgePage({ searchParams }: { searchParams: Search }) {
  return (
    <>
      <PageHeader eyebrow="AI assistant" title="Knowledge base"
        description="The WhatsApp assistant answers patients ONLY from answers a doctor of this clinic has approved. Danger signs are always checked first. When the answer is not here, the patient is told the doctor is being informed." />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-2xl bg-blush" />}>
        <Knowledge searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Knowledge({ searchParams }: { searchParams: Search }) {
  const ctx = await requireKbEditor();
  const { tab: rawTab } = await searchParams;
  const tab = TABS.some((t) => t.k === rawTab) ? rawTab! : "approved";
  const supabase = await createClient(); // RLS: own clinic
  const [{ data: entries }, { data: settings }, { data: clips }] = await Promise.all([
    supabase.from("kb_entries").select("id, topic, question, answer_ur, answer_en, status, approved_by, approved_at, updated_at").order("topic").order("question").limit(500),
    supabase.from("clinic_ai_settings").select("enabled, doctor_tools").maybeSingle(),
    supabase.from("voice_clips").select("id, purpose, kb_entry_id").eq("active", true).limit(600),
  ]);
  const all = entries ?? [];
  const count = (s: string) => all.filter((e) => e.status === s).length;
  const shown = all.filter((e) => e.status === tab);
  const approverIds = [...new Set(shown.map((e) => e.approved_by).filter(Boolean))] as string[];
  const { data: staff } = approverIds.length
    ? await supabase.from("staff").select("user_id, name").in("user_id", approverIds)
    : { data: [] as { user_id: string; name: string }[] };
  const clipFor = (purpose: string, entryId: string | null = null) => clips?.find((c) => c.purpose === purpose && c.kb_entry_id === entryId)?.id;
  const isDoctor = ctx.staff.role === "doctor";
  const enabled = Boolean(settings?.enabled);
  const serverReady = aiConfigured();

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <Panel title="Assistant status">
          <div className="flex flex-col gap-4">
            <p className="flex items-center gap-2 text-sm font-medium text-plum">
              {enabled && serverReady
                ? <><CircleCheck className="size-4 text-teal" /> <Tx>On: answering patients on WhatsApp from approved answers.</Tx></>
                : <><Bot className="size-4 text-ink-soft" /> <Tx>Off: patients get the automatic acknowledgement and staff reply themselves.</Tx></>}
            </p>
            {!serverReady && (
              <p className="flex items-start gap-2 rounded-xl bg-amber-soft px-3 py-2 text-sm text-amber-ink">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                <Tx>{"The AI service is not connected on this server yet (MamaCare setting). You can still prepare and approve answers now."}</Tx>
              </p>
            )}
            <AiToggle enabled={enabled} canChange={ctx.staff.role === "clinic_admin"} />
          </div>
        </Panel>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-1">
          <StatCard label="Approved answers" value={count("approved")} hint="Used by the AI" tone="teal" />
          <StatCard label="Waiting for a doctor" value={count("draft")} hint="Not used yet" tone="amber" />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Voice replies" description="When a patient sends a voice note, she gets the text reply and then your recording. Only a doctor's own voice is used, never computer speech.">
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <p className="text-sm font-medium text-plum"><Tx>Danger sign: go to hospital now, or call the clinic</Tx></p>
              <VoiceClip purpose="danger" clipId={clipFor("danger")} isDoctor={isDoctor} />
            </div>
            <div className="flex flex-col gap-1.5">
              <p className="text-sm font-medium text-plum"><Tx>No answer found: the doctor is being informed</Tx></p>
              <VoiceClip purpose="handoff" clipId={clipFor("handoff")} isDoctor={isDoctor} />
            </div>
          </div>
        </Panel>
        <Panel title="AI tools for doctors" description="Speak a visit, read values from a report, and summarise earlier visits. The AI only prepares a draft; the doctor checks and saves it.">
          <div className="flex flex-col gap-3">
            <p className="text-sm font-medium text-plum"><Tx>{settings?.doctor_tools ? "On for doctors and the Clinic Admin." : "Off."}</Tx></p>
            <DoctorToolsToggle enabled={Boolean(settings?.doctor_tools)} canChange={ctx.staff.role === "clinic_admin"} />
          </div>
        </Panel>
      </div>

      <Panel title="Add an answer" description={isDoctor ? "You can approve it straight away." : "A doctor must approve it before the AI uses it."}>
        <div className="flex flex-col gap-4">
          <KbEntryForm isDoctor={isDoctor} />
          {all.length < 5 && <StarterButton />}
        </div>
      </Panel>

      <nav className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <Link key={t.k} href={`/dashboard/knowledge${t.k === "approved" ? "" : `?tab=${t.k}`}`}
            className={cn("rounded-full px-4 py-1.5 text-sm font-medium ring-1", tab === t.k ? "bg-plum text-white ring-plum" : "bg-paper text-ink-soft ring-border hover:text-plum")}>
            <Tx>{t.l}</Tx> ({count(t.k)})
          </Link>
        ))}
      </nav>

      {shown.length === 0 ? (
        <Panel><EmptyState title={tab === "approved" ? "No approved answers yet" : "Nothing here"}>
          <Tx>{tab === "approved" ? "Add answers above, or add the starter answers, then a doctor approves them." : "Entries appear here when their status changes."}</Tx>
        </EmptyState></Panel>
      ) : (
        <div className="flex flex-col gap-3">
          {shown.map((e) => (
            <section key={e.id} className="rounded-2xl bg-paper p-5 ring-1 ring-border">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <StatusChip tone={e.status === "approved" ? "success" : e.status === "draft" ? "warning" : "neutral"}>{topicLabel(e.topic)}</StatusChip>
                    {e.status === "approved" && e.approved_at && (
                      <span className="text-xs text-ink-soft">
                        <Tx>Approved by</Tx> {staff?.find((s) => s.user_id === e.approved_by)?.name ?? "—"} · {formatDateTime(e.approved_at)}
                      </span>
                    )}
                  </span>
                  <h3 className="font-semibold text-plum" dir="auto">{e.question}</h3>
                </div>
                <div className="flex flex-wrap gap-2">
                  {e.status === "draft" && isDoctor && <KbStatusButton id={e.id} status="approved" label="Approve" variant="default" />}
                  {e.status !== "retired" && <KbStatusButton id={e.id} status="retired" label="Retire" />}
                  {e.status === "retired" && <KbStatusButton id={e.id} status="draft" label="Restore as draft" />}
                </div>
              </div>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                {e.answer_ur && <p className="whitespace-pre-line rounded-xl bg-cream p-3 text-sm text-plum" dir="rtl" lang="ur">{e.answer_ur}</p>}
                {e.answer_en && <p className="whitespace-pre-line rounded-xl bg-cream p-3 text-sm text-plum">{e.answer_en}</p>}
              </div>
              {e.status === "approved" && (
                <div className="mt-3"><VoiceClip purpose="kb" entryId={e.id} clipId={clipFor("kb", e.id)} isDoctor={isDoctor} /></div>
              )}
              {e.status !== "retired" && (
                <details className="mt-3">
                  <summary className="text-sm font-medium text-teal"><Tx>Edit</Tx></summary>
                  <div className="mt-3">
                    {e.status === "approved" && !isDoctor && (
                      <p className="mb-2 text-xs text-amber-ink"><Tx>Saving a change sends this answer back to a doctor for approval.</Tx></p>
                    )}
                    <KbEntryForm entry={e} isDoctor={isDoctor} />
                  </div>
                </details>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
