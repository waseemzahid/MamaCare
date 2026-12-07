"use client";

import { useActionState, useState, useTransition } from "react";
import { ScanText, X } from "lucide-react";
import { postAi } from "@/components/ai/recorder";
import { useT } from "@/components/i18n/lang";
import { Button } from "@/components/ui/button";
import { saveReportValues } from "@/app/(staff)/dashboard/visits/actions";
import type { LabValue } from "@/lib/ai/lab";

const COLS = [["test", "Test"], ["value", "Result"], ["unit", "Unit"], ["range", "Lab's range"]] as const;

/** "Read values" on a report: the AI fills a table, the doctor checks it against the report, then saves. */
export function ReportScan({ reportId, saved, canScan }: { reportId: string; saved?: LabValue[]; canScan: boolean }) {
  const t = useT();
  const [rows, setRows] = useState<(LabValue & { key: number })[] | null>(null);
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const [state, action, saving] = useActionState(async (prev: Awaited<ReturnType<typeof saveReportValues>>, fd: FormData) => {
    const r = await saveReportValues(prev, fd);
    if (r?.ok) setRows(null);
    return r;
  }, undefined);

  const scan = () => start(async () => {
    const r = await postAi<{ values: LabValue[] }>("/api/ai/report-scan", { report_id: reportId });
    setError(r.error ?? null);
    setChecked(false);
    if (r.data) setRows(r.data.values.map((v, key) => ({ ...v, key })));
  });

  if (!rows && !saved?.length && !canScan) return null;
  return (
    <div className="flex flex-col gap-2 px-2 pb-2">
      {!rows && saved?.length ? (
        <ul className="grid gap-x-4 gap-y-0.5 rounded-lg bg-cream px-3 py-2 text-xs text-plum sm:grid-cols-2">
          {saved.map((v, i) => <li key={i} dir="ltr"><span className="text-ink-soft">{v.test}:</span> <span className="font-semibold">{v.value}</span> {v.unit} {v.range && <span className="text-ink-soft">({v.range})</span>}</li>)}
        </ul>
      ) : null}
      {!rows && canScan && (
        <Button type="button" size="sm" variant="outline" className="w-fit rounded-full" disabled={busy} onClick={scan}>
          <ScanText className="size-4" /> {busy ? t("Reading the report…") : t(saved?.length ? "Read values again" : "Read values (AI)")}
        </Button>
      )}
      {rows && (
        <form action={action} className="flex flex-col gap-2 rounded-xl bg-cream p-3 ring-1 ring-amber-ink/40">
          <p className="text-xs font-medium text-amber-ink">{t("Read by AI. Compare every value with the report and correct mistakes before saving.")}</p>
          <input type="hidden" name="report_id" value={reportId} />
          <input type="hidden" name="values" value={JSON.stringify(rows.map(({ test, value, unit, range }) => ({ test, value, unit, range })))} />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[26rem] text-sm" dir="ltr">
              <thead><tr className="text-left text-xs text-ink-soft">{COLS.map(([k, l]) => <th key={k} className="pb-1 font-medium">{t(l)}</th>)}<th /></tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.key}>
                    {COLS.map(([k, l]) => (
                      <td key={k} className="pr-1 pb-1">
                        <input aria-label={`${l} ${i + 1}`} value={r[k]} maxLength={80} onChange={(e) => { setChecked(false); setRows(rows.map((x) => (x.key === r.key ? { ...x, [k]: e.target.value } : x))); }}
                          className="h-8 w-full rounded-md border border-input bg-white px-2 text-plum outline-none" />
                      </td>
                    ))}
                    <td><button type="button" aria-label={`Remove row ${i + 1}`} onClick={() => setRows(rows.filter((x) => x.key !== r.key))} className="p-1 text-ink-soft hover:text-terracotta"><X className="size-4" /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <label className="flex items-center gap-2 text-sm text-plum">
            <input type="checkbox" name="checked" className="size-4" checked={checked} onChange={(e) => setChecked(e.target.checked)} /> {t("I compared every value with the report.")}
          </label>
          <div className="flex gap-2">
            <Button type="submit" size="sm" className="rounded-full" disabled={!checked || saving || !rows.length}>{saving ? t("Saving…") : t("Save checked values")}</Button>
            <Button type="button" size="sm" variant="outline" className="rounded-full" onClick={() => setRows(null)}>{t("Discard")}</Button>
          </div>
        </form>
      )}
      {(error || state?.error) && <p className="text-xs font-medium text-destructive">{t(error ?? state?.error ?? "")}</p>}
    </div>
  );
}
