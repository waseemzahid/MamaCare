"use client";

import { useActionState, useState } from "react";
import { Copy, Lock, MessageCircle } from "lucide-react";
import { Field, SelectField } from "@/components/app/field";
import { Panel } from "@/components/app/panel";
import { useT } from "@/components/i18n/lang";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  addUltrasoundAddendum, createUltrasound, revokeUltrasoundShare, saveUltrasound, shareUltrasound,
} from "@/app/(staff)/dashboard/ultrasound/actions";
import { submitKeepingValues } from "@/lib/forms";
import { pkToday } from "@/lib/pregnancy";
import { PRESENTATION_OPTIONS, SHARE_DAYS, STUDY_OPTIONS } from "@/lib/ultrasound";
import { whatsappUrl } from "@/lib/whatsapp";

type Option = { id: string; label: string };
export type UltrasoundDefaults = Partial<Record<
  "id" | "study_type" | "scan_date" | "referring_doctor" | "indication" | "presentation" | "edd_by_scan" | "placenta" | "liquor" | "findings" | "impression",
  string | null
>> & Partial<Record<"fetus_count" | "fetal_heart_bpm" | "bpd_mm" | "hc_mm" | "ac_mm" | "fl_mm" | "efw_g" | "ga_weeks" | "ga_days", number | null>>;

function Msg({ state }: { state: { ok?: boolean; error?: string; message?: string } | undefined }) {
  const t = useT();
  if (state?.error) return <Alert variant="destructive"><AlertDescription>{t(state.error)}</AlertDescription></Alert>;
  if (state?.ok && state.message) return <p className="rounded-xl bg-teal-soft px-3 py-2 text-sm font-semibold text-teal">{t(state.message)}</p>;
  return null;
}

function TextArea({ label, name, defaultValue, rows = 3, max, error, placeholder }: {
  label: string; name: string; defaultValue?: string | null; rows?: number; max: number; error?: string; placeholder?: string;
}) {
  const t = useT();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={`f-${name}`} className="text-sm font-medium text-plum">{t(label)}</label>
      <textarea id={`f-${name}`} name={name} rows={rows} maxLength={max} defaultValue={defaultValue ?? ""} placeholder={placeholder ? t(placeholder) : undefined}
        aria-invalid={error ? true : undefined}
        className="rounded-lg border border-input bg-white px-3 py-2 text-base text-plum outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 aria-invalid:border-destructive" />
      {error && <p className="text-xs font-medium text-destructive">{t(error)}</p>}
    </div>
  );
}

const v = (x: number | null | undefined) => (x == null ? "" : String(x));

function ReportFields({ d, e }: { d: UltrasoundDefaults; e: Record<string, string> }) {
  const [study, setStudy] = useState(d.study_type ?? "obstetric");
  const today = pkToday();
  return (
    <>
      <Panel title="Scan">
        <div className="grid gap-4 sm:grid-cols-3">
          <SelectField label="Type of scan" name="study_type" options={STUDY_OPTIONS} value={study} onChange={(ev) => setStudy(ev.target.value)} />
          <Field label="Scan date" name="scan_date" type="date" max={today} defaultValue={d.scan_date ?? today} error={e.scan_date} />
          <Field label="Referred by" name="referring_doctor" maxLength={120} defaultValue={d.referring_doctor ?? ""} error={e.referring_doctor} placeholder="Dr. name (optional)" />
        </div>
        <div className="mt-4"><TextArea label="Reason for scan" name="indication" rows={2} max={500} defaultValue={d.indication} error={e.indication} /></div>
      </Panel>

      {study === "obstetric" && (
        <Panel title="Pregnancy measurements" description="Fill what was measured. Empty fields are left off the report.">
          <div className="grid gap-4 sm:grid-cols-4">
            <Field label="Number of fetuses" name="fetus_count" type="number" min={1} max={5} inputMode="numeric" defaultValue={v(d.fetus_count)} error={e.fetus_count} />
            <SelectField label="Presentation" name="presentation" options={PRESENTATION_OPTIONS} defaultValue={d.presentation ?? ""} />
            <Field label="Fetal heart rate (bpm)" name="fetal_heart_bpm" type="number" min={60} max={240} inputMode="numeric" defaultValue={v(d.fetal_heart_bpm)} error={e.fetal_heart_bpm} />
            <Field label="Estimated weight (g)" name="efw_g" type="number" min={50} max={6500} inputMode="numeric" defaultValue={v(d.efw_g)} error={e.efw_g} />
            <Field label="BPD (mm)" name="bpd_mm" type="number" step="0.1" min={5} max={120} inputMode="decimal" defaultValue={v(d.bpd_mm)} error={e.bpd_mm} />
            <Field label="HC (mm)" name="hc_mm" type="number" step="0.1" min={10} max={400} inputMode="decimal" defaultValue={v(d.hc_mm)} error={e.hc_mm} />
            <Field label="AC (mm)" name="ac_mm" type="number" step="0.1" min={10} max={450} inputMode="decimal" defaultValue={v(d.ac_mm)} error={e.ac_mm} />
            <Field label="FL (mm)" name="fl_mm" type="number" step="0.1" min={2} max={90} inputMode="decimal" defaultValue={v(d.fl_mm)} error={e.fl_mm} />
            <Field label="GA by scan: weeks" name="ga_weeks" type="number" min={4} max={44} inputMode="numeric" defaultValue={v(d.ga_weeks)} error={e.ga_weeks} />
            <Field label="GA by scan: days" name="ga_days" type="number" min={0} max={6} inputMode="numeric" defaultValue={v(d.ga_days)} error={e.ga_days} />
            <Field label="EDD by scan" name="edd_by_scan" type="date" defaultValue={d.edd_by_scan ?? ""} error={e.edd_by_scan} />
            <Field label="Placenta" name="placenta" maxLength={120} defaultValue={d.placenta ?? ""} placeholder="e.g. Posterior, upper segment" />
            <Field label="Liquor" name="liquor" maxLength={120} defaultValue={d.liquor ?? ""} placeholder="e.g. Adequate" className="sm:col-span-2" />
          </div>
        </Panel>
      )}

      <Panel title="Report">
        <div className="flex flex-col gap-4">
          <TextArea label="Findings" name="findings" rows={6} max={4000} defaultValue={d.findings} error={e.findings} />
          <TextArea label="Impression" name="impression" rows={3} max={2000} defaultValue={d.impression} error={e.impression} placeholder="Needed before the report can be finalized." />
        </div>
      </Panel>
    </>
  );
}

export function NewUltrasoundForm({ patients, personId }: { patients: Option[]; personId?: string }) {
  const [state, action, pending] = useActionState(createUltrasound, undefined);
  const e = state?.fieldErrors ?? {};
  return (
    <form onSubmit={submitKeepingValues(action)} className="flex flex-col gap-6">
      <Msg state={state} />
      <Panel title="Patient">
        {personId ? (
          <input type="hidden" name="person_id" value={personId} />
        ) : null}
        <datalist id="us-patients">{patients.map((p) => <option key={p.id} value={p.label} />)}</datalist>
        <Field label="Patient" name="patient" list="us-patients" placeholder="Type a name or P-0012" autoComplete="off" error={e.patient}
          defaultValue={personId ? patients.find((p) => p.id === personId)?.label : undefined} readOnly={Boolean(personId)} />
      </Panel>
      <ReportFields d={{}} e={e} />
      <div><Button type="submit" disabled={pending} className="h-11 rounded-full px-6">{pending ? "Saving…" : "Save draft"}</Button></div>
    </form>
  );
}

export function EditUltrasoundForm({ report, canFinalize }: { report: UltrasoundDefaults & { id: string }; canFinalize: boolean }) {
  const [state, action, pending] = useActionState(saveUltrasound, undefined);
  const t = useT();
  return (
    <form onSubmit={(ev) => {
      const intent = ((ev.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value;
      submitKeepingValues(action, intent === "finalize" ? t("Finalize this report? It will be locked. Later changes go into an addendum.") : undefined)(ev);
    }} className="flex flex-col gap-6">
      <input type="hidden" name="id" value={report.id} />
      <Msg state={state} />
      <ReportFields d={report} e={state?.fieldErrors ?? {}} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" name="intent" value="save" variant="outline" disabled={pending} className="h-11 rounded-full px-6">Save draft</Button>
        {canFinalize ? (
          <Button type="submit" name="intent" value="finalize" disabled={pending} className="h-11 rounded-full px-6"><Lock className="size-4" /> Finalize report</Button>
        ) : (
          <p className="text-sm text-ink-soft">{t("A doctor or sonographer will check and finalize this report.")}</p>
        )}
      </div>
    </form>
  );
}

export function AddendumForm({ reportId }: { reportId: string }) {
  const [state, action, pending] = useActionState(addUltrasoundAddendum, undefined);
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="report_id" value={reportId} />
      <TextArea label="Add an addendum" name="note" rows={2} max={2000} error={state?.fieldErrors?.note} />
      <Msg state={state} />
      <div><Button type="submit" variant="outline" disabled={pending} className="rounded-full">Add addendum</Button></div>
    </form>
  );
}

/** Creates a patient link and opens WhatsApp with it (wa.me, no API). */
export function SharePanel({ reportId, clinic, hasLink }: { reportId: string; clinic: string; hasLink: boolean }) {
  const [state, action, pending] = useActionState(shareUltrasound, undefined);
  const [revokeState, revoke, revoking] = useActionState(revokeUltrasoundShare, undefined);
  const [copied, setCopied] = useState(false);
  const t = useT();
  const message = state?.url
    ? `Assalam o Alaikum ${state.name ?? ""}, your ultrasound report from ${clinic} is ready. View or download it here (valid for ${SHARE_DAYS} days): ${state.url}`
    : "";
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-ink-soft">{t("Create a private link for the patient. It works for 7 days. A new link replaces the old one.")}</p>
      {state?.error && <p className="text-sm font-medium text-destructive">{t(state.error)}</p>}
      {state?.url ? (
        <div className="flex flex-col gap-3 rounded-xl bg-cream p-4 ring-1 ring-border">
          <p className="font-mono text-xs break-all text-plum">{state.url}</p>
          <div className="flex flex-wrap gap-2">
            <a href={whatsappUrl(state.phone, message)} target="_blank" rel="noopener noreferrer"
              className="inline-flex h-10 items-center gap-2 rounded-full bg-teal px-5 text-sm font-semibold text-white hover:bg-teal/90">
              <MessageCircle className="size-4" /> {t("Send on WhatsApp")}
            </a>
            <Button type="button" variant="outline" className="h-10 rounded-full" onClick={async () => { await navigator.clipboard.writeText(state.url!); setCopied(true); }}>
              <Copy className="size-4" /> {copied ? t("Copied") : t("Copy link")}
            </Button>
          </div>
          {!state.phone && <p className="text-xs text-ink-soft">{t("No phone number on file: WhatsApp will ask who to send it to.")}</p>}
        </div>
      ) : (
        <form action={action}>
          <input type="hidden" name="id" value={reportId} />
          <Button type="submit" disabled={pending} className="h-10 rounded-full px-5"><MessageCircle className="size-4" /> {hasLink ? t("Create a new link") : t("Share with patient")}</Button>
        </form>
      )}
      {hasLink && !state?.url && (
        <form action={revoke}>
          <input type="hidden" name="id" value={reportId} />
          <Button type="submit" variant="ghost" disabled={revoking} className="h-9 rounded-full px-3 text-sm text-terracotta">{t("Stop the current link")}</Button>
          {revokeState?.message && <span className="text-sm text-teal">{t(revokeState.message)}</span>}
        </form>
      )}
    </div>
  );
}
