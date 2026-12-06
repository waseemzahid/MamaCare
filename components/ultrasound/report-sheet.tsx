import { PrintField } from "@/components/app/print-sheet";
import { formatDate, formatDateTime } from "@/lib/labels";
import { ageFrom, patientNo } from "@/lib/patients";
import { obstetricRows, reportNo, STUDY_LABEL } from "@/lib/ultrasound";

export type ReportSheetData = Record<string, unknown> & {
  report_no: number; study_type: string; scan_date: string; status: string;
  referring_doctor: string | null; indication: string | null; findings: string | null; impression: string | null;
  finalized_at: string | null;
};

/** Body of a printed / shared ultrasound report (inside PrintSheet). */
export function UltrasoundReportBody({
  r, patient, finalizedBy, addenda,
}: {
  r: ReportSheetData;
  patient: { full_name: string; patient_no: number; date_of_birth: string | null } | null;
  finalizedBy: string | null;
  addenda: { note: string; created_at: string; by: string | null }[];
}) {
  const rows = r.study_type === "obstetric" ? obstetricRows(r) : [];
  return (
    <>
      <section className="grid grid-cols-2 gap-3 border-b border-border py-4 text-sm sm:grid-cols-4">
        <PrintField label="Patient"><span className="font-semibold">{patient?.full_name}</span></PrintField>
        <PrintField label="Patient no."><span className="font-mono">{patient ? patientNo(patient.patient_no) : ""}</span></PrintField>
        <PrintField label="Age">{ageFrom(patient?.date_of_birth ?? null)}</PrintField>
        <PrintField label="Report no."><span className="font-mono">{reportNo(r.report_no)}</span></PrintField>
        <PrintField label="Scan">{STUDY_LABEL[r.study_type]}</PrintField>
        <PrintField label="Scan date">{formatDate(r.scan_date)}</PrintField>
        <PrintField label="Referred by">{r.referring_doctor || "—"}</PrintField>
      </section>
      {r.status === "draft" && (
        <p className="mt-4 rounded-lg bg-amber-soft px-3 py-2 text-center text-sm font-semibold text-amber-ink">DRAFT: not yet checked by the doctor</p>
      )}
      {r.indication && (
        <section className="py-4">
          <h2 className="text-xs font-semibold tracking-wide text-ink-soft uppercase">Reason for scan</h2>
          <p className="whitespace-pre-line text-plum">{r.indication}</p>
        </section>
      )}
      {rows.length > 0 && (
        <section className="py-4">
          <h2 className="mb-2 text-xs font-semibold tracking-wide text-ink-soft uppercase">Measurements</h2>
          <table className="w-full text-sm">
            <tbody>
              {rows.map((x) => (
                <tr key={x.label} className="border-b border-border last:border-0">
                  <td className="py-1.5 text-ink-soft">{x.label}</td>
                  <td className="py-1.5 text-right font-medium text-plum">{x.label === "EDD by scan" ? formatDate(x.value) : x.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {r.findings && (
        <section className="py-4">
          <h2 className="text-xs font-semibold tracking-wide text-ink-soft uppercase">Findings</h2>
          <p className="whitespace-pre-line text-plum">{r.findings}</p>
        </section>
      )}
      <section className="rounded-xl bg-cream p-4 print:bg-white print:ring-1 print:ring-border">
        <h2 className="text-xs font-semibold tracking-wide text-ink-soft uppercase">Impression</h2>
        <p className="whitespace-pre-line font-medium text-plum">{r.impression || "—"}</p>
      </section>
      {addenda.length > 0 && (
        <section className="py-4">
          <h2 className="mb-2 text-xs font-semibold tracking-wide text-ink-soft uppercase">Addenda</h2>
          <ul className="flex flex-col gap-2 text-sm">
            {addenda.map((a, i) => (
              <li key={i} className="border-l-2 border-terracotta pl-3">
                <p className="whitespace-pre-line text-plum">{a.note}</p>
                <p className="text-xs text-ink-soft">{formatDateTime(a.created_at)}{a.by ? ` · ${a.by}` : ""}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
      {r.finalized_at && (
        <p className="mt-6 text-sm text-ink-soft">Reported by: <span className="font-semibold text-plum">{finalizedBy ?? "—"}</span> · {formatDateTime(r.finalized_at)}</p>
      )}
    </>
  );
}
