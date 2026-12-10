import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, Baby, BrainCircuit, MessageCircle, Milk } from "lucide-react";
import { ListSkeleton } from "@/components/app/skeletons";
import { Panel } from "@/components/app/panel";
import { StatusChip } from "@/components/app/status-chip";
import { T } from "@/components/i18n/lang";
import { MoodReviewForm, MoodScreeningForm, PostnatalVisitForm } from "@/components/postnatal/postnatal-forms";
import { requireClinicalAccess } from "@/lib/auth/guards";
import { DELIVERY_MODE_LABEL } from "@/lib/child";
import { formatDate } from "@/lib/labels";
import { ageFrom, patientNo } from "@/lib/patients";
import {
  BLEEDING_LABEL, BREASTFEEDING_TIPS, BREAST_LABEL, CONTACT_LABEL, FEEDING_LABEL, FP_LABEL, MOOD_ADVICE, MOOD_LABEL, MOOD_TONE, WOUND_LABEL,
  breastfeedingMessage, contactStatus, postnatalFlags, suggestContact, type MoodLevel, type PostnatalContact,
} from "@/lib/postnatal";
import { daysBetween, pkToday } from "@/lib/pregnancy";
import { createClient } from "@/lib/supabase/server";
import { formatPkPhone } from "@/lib/validation/pk";
import { whatsappUrl } from "@/lib/whatsapp";

export const metadata = { title: "Postnatal care" };

type Props = { params: Promise<{ id: string }> };

export default function PostnatalMotherPage(props: Props) {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <Record {...props} />
    </Suspense>
  );
}

const STATE_TONE = { done: "success", overdue: "danger", due: "warning", upcoming: "neutral" } as const;
const STATE_LABEL = { done: "Done", overdue: "Missed", due: "Due now", upcoming: "Upcoming" } as const;
const one = <X,>(v: X | X[] | null): X | null => (Array.isArray(v) ? v[0] ?? null : v);

async function Record({ params }: Props) {
  const ctx = await requireClinicalAccess();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const { data: p } = await supabase.from("pregnancies")
    .select("id, status, ended_on, person_id, persons(id, full_name, patient_no, phone, date_of_birth)").eq("id", id).maybeSingle();
  if (!p || p.status !== "delivered" || !p.ended_on) notFound();
  const mother = one(p.persons) as { id: string; full_name: string; patient_no: number; phone: string | null; date_of_birth: string | null } | null;
  if (!mother) notFound();

  const canMood = ["clinic_admin", "doctor", "nurse"].includes(ctx.staff.role);
  const canReview = ["clinic_admin", "doctor"].includes(ctx.staff.role);
  const [{ data: deliveries }, { data: visits }, { data: moods }] = await Promise.all([
    supabase.from("deliveries").select("id, mode, baby_id, birth_weight_g, persons(full_name, sex)").eq("pregnancy_id", id),
    supabase.from("postnatal_visits").select("*").eq("pregnancy_id", id).order("visit_date", { ascending: false }).order("created_at", { ascending: false }),
    canMood
      ? supabase.from("mood_screenings").select("id, screened_on, score, level, review_status, review_note, reviewed_at, notes")
          .eq("person_id", mother.id).order("created_at", { ascending: false })
      : Promise.resolve({ data: [] }),
  ]);
  const today = pkToday();
  const vlist = visits ?? [];
  const contacts = contactStatus(p.ended_on, vlist.map((v) => ({ contact: v.contact as PostnatalContact, visit_date: v.visit_date })), today);
  const suggested = suggestContact(p.ended_on, today, contacts.filter((c) => c.state === "done").map((c) => c.key));
  const cSection = (deliveries ?? []).some((d) => d.mode === "c_section");
  const day = daysBetween(p.ended_on, today);

  return (
    <div className="flex flex-col gap-6">
      <Link href="/dashboard/postnatal" className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-ink-soft hover:text-plum">
        <ArrowLeft className="size-4" /> <T>Postnatal care</T>
      </Link>

      <section className="flex flex-col gap-4 rounded-3xl bg-brand p-6 text-cream sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-sm text-peach"><T>Postnatal care</T> · <T vars={{ n: day }}>{"Day {n}"}</T></p>
          <h1 className="text-2xl font-semibold text-white sm:text-3xl">
            <Link href={`/dashboard/patients/${mother.id}`} className="hover:underline">{mother.full_name}</Link>
          </h1>
          <p className="text-sm text-cream/75">
            {patientNo(mother.patient_no)} · {ageFrom(mother.date_of_birth)}{mother.phone ? ` · ${formatPkPhone(mother.phone)}` : ""}
          </p>
          <p className="mt-1 text-sm text-cream/75">
            <T>Delivered</T> {formatDate(p.ended_on)}{deliveries?.[0] ? ` · ${DELIVERY_MODE_LABEL[deliveries[0].mode as keyof typeof DELIVERY_MODE_LABEL]}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {(deliveries ?? []).map((d) => {
            const b = one(d.persons) as { full_name: string; sex: string } | null;
            return (
              <Link key={d.id} href={`/dashboard/patients/${d.baby_id}`} className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3.5 py-1.5 text-sm text-white ring-1 ring-white/15 hover:bg-white/20">
                <Baby className="size-4" /> {b?.full_name}
              </Link>
            );
          })}
          <Link href={`/dashboard/pregnancies/${p.id}`} className="inline-flex items-center rounded-full bg-white/10 px-3.5 py-1.5 text-sm text-white ring-1 ring-white/15 hover:bg-white/20">
            <T>Pregnancy record</T>
          </Link>
        </div>
      </section>

      <Panel title="Check-ups" description="WHO postnatal contacts. Reminders go out the day before day 3, day 7 and six weeks.">
        <ol className="grid gap-3 sm:grid-cols-4">
          {contacts.map((c) => (
            <li key={c.key} className="rounded-xl bg-cream p-3.5 ring-1 ring-border">
              <p className="text-sm font-semibold text-plum"><T>{c.label}</T></p>
              <p className="text-xs text-ink-soft">{c.visitDate ? formatDate(c.visitDate) : formatDate(c.dueOn)}</p>
              <StatusChip tone={STATE_TONE[c.state]} className="mt-2">{STATE_LABEL[c.state]}</StatusChip>
            </li>
          ))}
        </ol>
      </Panel>

      <div className="grid items-start gap-6 xl:grid-cols-[1fr_380px]">
        <div className="flex flex-col gap-6">
          <Panel title="Record a postnatal visit" description="Mother's check after delivery. Record the baby's weight and vaccines on the baby's profile.">
            <PostnatalVisitForm pregnancyId={p.id} today={today} suggested={suggested} cSection={cSection} />
          </Panel>

          <Panel title={`Postnatal visits (${vlist.length})`}>
            {vlist.length === 0 ? (
              <p className="text-sm text-muted-foreground"><T>No postnatal visits yet.</T></p>
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {vlist.map((v) => {
                  const flags = postnatalFlags(v);
                  const facts = [
                    v.bp_systolic ? `BP ${v.bp_systolic}/${v.bp_diastolic}` : null,
                    v.pulse ? `Pulse ${v.pulse}` : null,
                    v.temperature_c != null ? `${v.temperature_c} °C` : null,
                    v.hb != null ? `Hb ${v.hb}` : null,
                    v.bleeding ? `Bleeding: ${BLEEDING_LABEL[v.bleeding]}` : null,
                    v.wound && v.wound !== "not_applicable" ? `Wound: ${WOUND_LABEL[v.wound]}` : null,
                    v.breastfeeding ? FEEDING_LABEL[v.breastfeeding] : null,
                    v.breast_problem && v.breast_problem !== "none" ? BREAST_LABEL[v.breast_problem] : null,
                    v.feeding_advice ? "Breastfeeding guidance given" : null,
                    v.fp_consent ? `Family planning: ${v.fp_method ? FP_LABEL[v.fp_method] : "discussed"}` : null,
                  ].filter(Boolean);
                  return (
                    <li key={v.id} className="flex flex-col gap-1.5 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium text-plum">{formatDate(v.visit_date)} · <T>{CONTACT_LABEL[v.contact as PostnatalContact]}</T></span>
                        <span className="flex flex-wrap gap-1.5">{flags.map((f) => <StatusChip key={f.text} tone={f.tone}>{f.text}</StatusChip>)}</span>
                      </div>
                      <p className="text-sm text-ink-soft">{facts.join(" · ") || "—"}</p>
                      {v.notes && <p className="text-sm text-muted-foreground">{v.notes}</p>}
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        </div>

        <div className="flex flex-col gap-6">
          <Panel title={<span className="flex items-center gap-2"><Milk className="size-5 text-terracotta" /> <T>Breastfeeding guidance</T></span>}
            description="Go through it with her, then send it to her phone.">
            <ol className="flex list-decimal flex-col gap-2 ps-5 text-sm text-plum">
              {BREASTFEEDING_TIPS.map((t) => <li key={t.en}>{t.en}<span className="ur mt-0.5 block text-ink-soft" dir="rtl" lang="ur">{t.ur}</span></li>)}
            </ol>
            <a href={whatsappUrl(mother.phone, breastfeedingMessage(ctx.clinic.name))} target="_blank" rel="noreferrer"
              className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-teal-soft px-4 py-2 text-sm font-medium text-teal hover:bg-teal hover:text-white">
              <MessageCircle className="size-4" /> <T>Send on WhatsApp</T>
            </a>
          </Panel>
        </div>
      </div>

      <section id="mood" className="scroll-mt-24">
        <Panel title={<span className="flex items-center gap-2"><BrainCircuit className="size-5 text-terracotta" /> <T>Mood screening (EPDS)</T></span>}
          description="Postpartum depression screen. Do it at the 2-week and 6-week check-ups. A high score is not a diagnosis: the doctor talks with her.">
          {!canMood ? (
            <p className="text-sm text-muted-foreground"><T>Only doctors, nurses and the Clinic Admin can see and record mood screenings.</T></p>
          ) : (
            <div className="flex flex-col gap-6">
              {(moods ?? []).length > 0 && (
                <ul className="flex flex-col gap-3">
                  {(moods ?? []).map((m) => (
                    <li key={m.id} className="rounded-xl bg-cream p-4 ring-1 ring-border">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium text-plum">{formatDate(m.screened_on)} · <T vars={{ n: m.score }}>{"Score {n} of 30"}</T></span>
                        <StatusChip tone={MOOD_TONE[m.level as MoodLevel]}>{MOOD_LABEL[m.level as MoodLevel]}</StatusChip>
                      </div>
                      {m.level !== "low" && <p className="mt-1.5 text-sm text-plum"><T>{MOOD_ADVICE[m.level as MoodLevel]}</T></p>}
                      {m.notes && <p className="mt-1 text-sm text-muted-foreground">{m.notes}</p>}
                      {m.review_status === "reviewed" && (
                        <p className="mt-2 text-sm text-teal"><T>Reviewed</T>{m.reviewed_at ? ` ${formatDate(m.reviewed_at.slice(0, 10))}` : ""}: {m.review_note}</p>
                      )}
                      {m.review_status === "open" && (
                        <div className="mt-3">
                          {canReview ? <MoodReviewForm screeningId={m.id} pregnancyId={p.id} /> : <p className="text-sm font-medium text-amber-ink"><T>{"Waiting for the doctor's review."}</T></p>}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <details className="group rounded-xl ring-1 ring-border" open={(moods ?? []).length === 0}>
                <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-plum"><T>New screening</T></summary>
                <div className="px-4 pb-4"><MoodScreeningForm personId={mother.id} pregnancyId={p.id} /></div>
              </details>
            </div>
          )}
        </Panel>
      </section>
    </div>
  );
}
