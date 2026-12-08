import Link from "next/link";
import { ListSkeleton } from "@/components/app/skeletons";
import { Suspense } from "react";
import { MessageCircle, Phone } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, Panel } from "@/components/app/panel";
import { StatusChip } from "@/components/app/status-chip";
import { Tx } from "@/components/i18n/lang";
import { HandleAlertForm } from "@/components/messages/alert-forms";
import { requireMessaging } from "@/lib/auth/guards";
import { SIGN_LABELS, type DangerSign } from "@/lib/danger";
import { formatDateTime } from "@/lib/labels";
import { createClient } from "@/lib/supabase/server";
import { formatPkPhone } from "@/lib/validation/pk";
import { cn } from "cn";

export const metadata = { title: "Alerts" };

type Search = Promise<{ tab?: string }>;

export default function AlertsPage({ searchParams }: { searchParams: Search }) {
  return (
    <>
      <PageHeader
        eyebrow="Danger alerts"
        title="Alerts"
        description="Raised automatically when a patient's WhatsApp message mentions a danger sign. The patient was already told to go to hospital or call the clinic. Call her, then mark the alert handled."
      />
      <Suspense fallback={<ListSkeleton />}>
        <Alerts searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Alerts({ searchParams }: { searchParams: Search }) {
  await requireMessaging();
  const { tab } = await searchParams;
  const handled = tab === "handled";
  const supabase = await createClient(); // RLS: own clinic, messaging roles
  const { data: alerts } = await supabase.from("ai_alerts")
    .select("id, severity, signs, phone, status, created_at, handled_at, handled_note, handled_by, person_id, persons(full_name, patient_no), messages(body, message_media(id, kind, transcript))")
    .eq("status", handled ? "handled" : "open")
    .order(handled ? "handled_at" : "created_at", { ascending: false })
    .limit(200);
  const rows = (alerts ?? []).sort((a, b) => (handled ? 0 : a.severity === b.severity ? 0 : a.severity === "red" ? -1 : 1));
  const handlerIds = [...new Set(rows.map((r) => r.handled_by).filter(Boolean))] as string[];
  const { data: staff } = handlerIds.length
    ? await supabase.from("staff").select("user_id, name").in("user_id", handlerIds)
    : { data: [] as { user_id: string; name: string }[] };

  return (
    <div className="flex flex-col gap-6">
      <nav className="flex flex-wrap gap-2">
        {[{ k: "open", l: "Open" }, { k: "handled", l: "Handled" }].map((t) => (
          <Link key={t.k} href={`/dashboard/alerts${t.k === "open" ? "" : "?tab=handled"}`}
            className={cn("rounded-full px-4 py-1.5 text-sm font-medium ring-1", (handled ? "handled" : "open") === t.k ? "bg-plum text-white ring-plum" : "bg-paper text-ink-soft ring-border hover:text-plum")}>
            <Tx>{t.l}</Tx>
          </Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <Panel><EmptyState title={handled ? "No handled alerts yet" : "No open alerts"}>
          <Tx>{handled ? "Handled alerts appear here with what was done." : "When a patient writes about bleeding, fits, leaking water, the baby moving less or other danger signs, the alert appears here at once."}</Tx>
        </EmptyState></Panel>
      ) : (
        <div className="flex flex-col gap-4">
          {rows.map((a) => {
            const p = Array.isArray(a.persons) ? a.persons[0] : a.persons;
            const m = Array.isArray(a.messages) ? a.messages[0] : a.messages;
            const file = m && (Array.isArray(m.message_media) ? m.message_media[0] : m.message_media);
            const red = a.severity === "red";
            return (
              <section key={a.id} className={cn("rounded-2xl bg-paper p-5 ring-1", red && !handled ? "ring-2 ring-danger" : "ring-border")}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusChip tone={red ? "danger" : "warning"}>{red ? "RED: urgent" : "Check"}</StatusChip>
                      {a.signs.map((s: string) => <StatusChip key={s} tone="neutral">{SIGN_LABELS[s as DangerSign] ?? s}</StatusChip>)}
                    </div>
                    <p className="text-lg font-semibold text-plum">
                      {p ? <Link href={`/dashboard/patients/${a.person_id}`} className="hover:underline">{p.full_name}</Link> : <Tx>Unknown number</Tx>}
                      <span className="ml-2 text-sm font-normal text-ink-soft" dir="ltr">{formatPkPhone(a.phone)}</span>
                    </p>
                    <p className="text-xs text-ink-soft">{formatDateTime(a.created_at)}</p>
                  </div>
                  <div className="flex gap-2">
                    <a href={`tel:${a.phone}`} className="inline-flex h-10 items-center gap-2 rounded-full bg-teal px-4 text-sm font-semibold text-white hover:bg-teal/90"><Phone className="size-4" /> <Tx>Call</Tx></a>
                    <Link href={`/dashboard/messages?phone=${encodeURIComponent(a.phone)}`} className="inline-flex h-10 items-center gap-2 rounded-full bg-paper px-4 text-sm font-semibold text-plum ring-1 ring-border hover:bg-cream"><MessageCircle className="size-4" /> <Tx>Chat</Tx></Link>
                  </div>
                </div>
                {file && (
                  <div className="mt-3 flex flex-col gap-2 rounded-xl bg-cream px-4 py-3 text-plum">
                    {file.kind === "audio"
                      ? <audio controls preload="none" src={`/dashboard/messages/media/${file.id}`} className="h-9 w-72 max-w-full" />
                      : <a href={`/dashboard/messages/media/${file.id}`} target="_blank" rel="noopener noreferrer" className="font-medium text-teal hover:underline"><Tx>{file.kind === "image" ? "Open photo" : "Open file"}</Tx></a>}
                    {file.transcript && <p dir="auto"><span className="block text-xs font-semibold text-ink-soft"><Tx>Written by AI, may contain mistakes:</Tx></span>{file.transcript}</p>}
                  </div>
                )}
                {m?.body && <blockquote className="mt-3 rounded-xl bg-cream px-4 py-3 text-plum whitespace-pre-line" dir="auto">{m.body}</blockquote>}
                <div className="mt-4">
                  {handled ? (
                    <p className="text-sm text-ink-soft">
                      <Tx>Handled by</Tx> {staff?.find((s) => s.user_id === a.handled_by)?.name ?? "—"} · {a.handled_at ? formatDateTime(a.handled_at) : ""}
                      {a.handled_note && <span className="mt-1 block text-plum">{a.handled_note}</span>}
                    </p>
                  ) : (
                    <HandleAlertForm alertId={a.id} />
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
