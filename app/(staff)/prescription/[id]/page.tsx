import { notFound } from "next/navigation";
import { Suspense } from "react";
import { LogoMark } from "@/components/brand/logo";
import { PrintButton } from "@/components/visits/print-button";
import { requireClinicalAccess } from "@/lib/auth/guards";
import { formatDate } from "@/lib/labels";
import { ageFrom, patientNo } from "@/lib/patients";
import { createClient } from "@/lib/supabase/server";
import { formatPkPhone } from "@/lib/validation/pk";
import { asRx } from "@/lib/visits";

export const metadata = { title: "Prescription" };

type Props = { params: Promise<{ id: string }> };

/** Clean A5/A4 prescription. "Print / Save as PDF" uses the browser's own PDF export (no extra service). */
export default function PrescriptionPage(props: Props) {
  return (
    <Suspense fallback={null}>
      <Prescription {...props} />
    </Suspense>
  );
}

async function Prescription({ params }: Props) {
  const ctx = await requireClinicalAccess();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const { data: v } = await supabase
    .from("visits")
    .select("visit_date, prescription, advice, next_visit_on, bp_systolic, bp_diastolic, weight_kg, prescribed_by, persons(full_name, patient_no, date_of_birth, phone)")
    .eq("id", id)
    .maybeSingle();
  if (!v) notFound();
  const [{ data: clinic }, { data: doctor }] = await Promise.all([
    supabase.from("clinics").select("name, city, phone").eq("id", ctx.clinic.id).maybeSingle(),
    v.prescribed_by ? supabase.from("staff").select("name").eq("user_id", v.prescribed_by).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const p = Array.isArray(v.persons) ? v.persons[0] : v.persons;
  const rx = asRx(v.prescription);

  return (
    <main className="min-h-screen bg-cream py-8 print:bg-white print:py-0">
      <div className="mx-auto mb-4 flex max-w-2xl justify-end gap-2 px-4 print:hidden">
        <PrintButton />
      </div>
      <article className="mx-auto max-w-2xl bg-white p-10 shadow-sm ring-1 ring-border print:max-w-none print:p-0 print:shadow-none print:ring-0">
        <header className="flex items-start justify-between border-b-2 border-plum pb-4">
          <div>
            <h1 className="font-display text-2xl font-semibold text-plum">{clinic?.name}</h1>
            <p className="text-sm text-ink-soft">{clinic?.city}{clinic?.phone ? ` · ${formatPkPhone(clinic.phone)}` : ""}</p>
          </div>
          <LogoMark className="size-10" />
        </header>
        <section className="grid grid-cols-2 gap-2 border-b border-border py-4 text-sm sm:grid-cols-4">
          <div><p className="text-xs text-ink-soft">Patient</p><p className="font-semibold text-plum">{p?.full_name}</p></div>
          <div><p className="text-xs text-ink-soft">No.</p><p className="font-mono text-plum">{p ? patientNo(p.patient_no) : ""}</p></div>
          <div><p className="text-xs text-ink-soft">Age</p><p className="text-plum">{ageFrom(p?.date_of_birth ?? null)}</p></div>
          <div><p className="text-xs text-ink-soft">Date</p><p className="text-plum">{formatDate(v.visit_date)}</p></div>
          {(v.bp_systolic || v.weight_kg) && (
            <div className="col-span-2 sm:col-span-4 text-xs text-ink-soft">
              {v.bp_systolic ? `BP ${v.bp_systolic}/${v.bp_diastolic} mmHg` : ""}{v.bp_systolic && v.weight_kg ? " · " : ""}{v.weight_kg ? `Weight ${v.weight_kg} kg` : ""}
            </div>
          )}
        </section>
        <section className="py-6">
          <p className="mb-4 font-display text-3xl font-semibold text-terracotta">℞</p>
          {rx.length === 0 ? <p className="text-sm text-ink-soft">No medicines.</p> : (
            <ol className="flex flex-col gap-4">
              {rx.map((r, i) => (
                <li key={i} className="flex gap-3">
                  <span className="font-semibold text-plum">{i + 1}.</span>
                  <div>
                    <p className="font-semibold text-plum">{r.medicine}</p>
                    <p className="text-sm text-plum">{[r.dose, r.frequency, r.duration].filter(Boolean).join(" — ")}</p>
                    {r.instructions && <p className="text-sm text-ink-soft">{r.instructions}</p>}
                  </div>
                </li>
              ))}
            </ol>
          )}
          {v.advice && <p className="mt-6 text-sm text-plum"><span className="font-semibold">Advice: </span>{v.advice}</p>}
          {v.next_visit_on && <p className="mt-2 text-sm text-plum"><span className="font-semibold">Next visit: </span>{formatDate(v.next_visit_on)}</p>}
        </section>
        <footer className="mt-10 flex items-end justify-between border-t border-border pt-4 text-sm">
          <p className="text-xs text-ink-soft">Prepared with MamaCare PK</p>
          <div className="text-right">
            <div className="mb-1 h-10 w-48 border-b border-plum/40" />
            <p className="font-semibold text-plum">{doctor?.name ?? "Doctor"}</p>
          </div>
        </footer>
      </article>
    </main>
  );
}
