import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PrintField, PrintSheet } from "@/components/app/print-sheet";
import { requirePatientAccess } from "@/lib/auth/guards";
import { patientNo } from "@/lib/patients";
import { createClient } from "@/lib/supabase/server";
import { formatPkPhone } from "@/lib/validation/pk";

export const metadata = { title: "Consent form" };

// Design Document Section 12: "An Urdu consent form for every patient."
// DRAFT wording: must be checked by a Pakistani lawyer before real patients sign it.
const CONSENT_VERSION = "Draft v0.1 · pending legal review";

type Props = { params: Promise<{ id: string }> };

export default function ConsentPrintPage(props: Props) {
  return <Suspense fallback={null}><ConsentPrint {...props} /></Suspense>;
}

const POINTS: { ur: string; en: string }[] = [
  {
    ur: "میں اجازت دیتی/دیتا ہوں کہ یہ کلینک میرا اور میرے بچے کا طبی ریکارڈ (معائنے، رپورٹس، ٹیکے، ڈیلیوری اور بل) MamaCare کے کمپیوٹر نظام میں محفوظ کرے۔",
    en: "I allow this clinic to keep my and my child's medical record (check-ups, reports, vaccines, delivery and bills) in the MamaCare computer system.",
  },
  {
    ur: "یہ ریکارڈ صرف اسی کلینک کا عملہ اپنے کام کے مطابق دیکھ سکتا ہے۔ کوئی دوسرا کلینک یا MamaCare چلانے والی کمپنی اسے نہیں دیکھ سکتی۔ ریکارڈ کا مالک یہ کلینک ہے۔",
    en: "Only this clinic's staff can see the record, as their role requires. No other clinic, and not the company that runs MamaCare, can see it. The clinic owns the record.",
  },
  {
    ur: "کلینک مجھے معائنے، ٹیکوں اور ادائیگی کی یاد دہانی واٹس ایپ یا فون پر بھیج سکتا ہے، صرف اس نمبر پر جو میں نیچے دوں۔",
    en: "The clinic may send me reminders for check-ups, vaccines and payments on WhatsApp or by phone, only to the number I give below.",
  },
  {
    ur: "خاندان کا کوئی فرد میری معلومات صرف اسی حد تک جان سکے گا جس کی میں نیچے اجازت دوں۔ میں یہ اجازت کسی بھی وقت بدل سکتی/سکتا ہوں۔",
    en: "A family member will know my information only as far as I allow below. I can change this permission at any time.",
  },
  {
    ur: "میں اپنا ریکارڈ دیکھنے، اس میں غلطی درست کروانے یا یہ اجازت واپس لینے کا حق رکھتی/رکھتا ہوں۔ اجازت واپس لینے سے میرے علاج پر کوئی اثر نہیں پڑے گا۔",
    en: "I have the right to see my record, have mistakes corrected, or withdraw this consent. Withdrawing will not affect my treatment.",
  },
];

const SHARE_ROWS: { ur: string; en: string }[] = [
  { ur: "اپائنٹمنٹ کی یاد دہانی", en: "Appointment reminders" },
  { ur: "حمل کی معلومات", en: "Pregnancy updates" },
  { ur: "رپورٹس", en: "Reports" },
  { ur: "ڈیلیوری کی خبر", en: "Delivery updates" },
];

async function ConsentPrint({ params }: Props) {
  const ctx = await requirePatientAccess();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient(); // RLS: this clinic only
  const [{ data: p }, { data: clinic }] = await Promise.all([
    supabase.from("persons").select("full_name, patient_no, phone").eq("id", id).maybeSingle(),
    supabase.from("clinics").select("name, city, phone").eq("id", ctx.clinic.id).maybeSingle(),
  ]);
  if (!p) notFound();

  const line = "inline-block min-w-48 border-b border-plum/60";
  return (
    <PrintSheet clinic={clinic} title="Consent form · اجازت نامہ" footer={`${CONSENT_VERSION} · One copy for the patient, one for the clinic file.`}>
      <section className="grid grid-cols-3 gap-3 border-b border-border py-4 text-sm">
        <PrintField label="Patient · مریض"><span className="font-semibold">{p.full_name}</span></PrintField>
        <PrintField label="Patient no. · مریض نمبر"><span className="font-mono">{patientNo(p.patient_no)}</span></PrintField>
        <PrintField label="Mobile · موبائل"><span dir="ltr">{formatPkPhone(p.phone) || "________________"}</span></PrintField>
      </section>

      <ol className="flex flex-col gap-4 py-5">
        {POINTS.map((pt, i) => (
          <li key={i} className="flex flex-col gap-1">
            <p lang="ur" dir="rtl" className="text-[1.05rem] text-plum">{i + 1}۔ {pt.ur}</p>
            <p lang="en" className="text-xs text-ink-soft">{i + 1}. {pt.en}</p>
          </li>
        ))}
      </ol>

      <section className="border-t border-border py-4">
        <p lang="ur" dir="rtl" className="text-plum">خاندان کے فرد کو اجازت (✓ لگائیں)</p>
        <p className="mb-3 text-xs text-ink-soft">Family member allowed to receive (tick)</p>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-ink-soft">
              <th className="py-1 font-medium">Name and relation · نام اور رشتہ</th>
              {SHARE_ROWS.map((r) => <th key={r.en} className="py-1 text-center font-medium"><span lang="ur" className="block">{r.ur}</span>{r.en}</th>)}
            </tr>
          </thead>
          <tbody>
            {[0, 1].map((n) => (
              <tr key={n} className="border-t border-border">
                <td className="h-10" />
                {SHARE_ROWS.map((r) => <td key={r.en} className="text-center">☐</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="grid grid-cols-2 gap-6 border-t border-border pt-6 text-sm">
        <div className="flex flex-col gap-6">
          <p>Signature or thumbprint · <span lang="ur">دستخط یا انگوٹھا</span><br /><span className={line}>&nbsp;</span></p>
          <p>Date · <span lang="ur">تاریخ</span><br /><span className={line}>&nbsp;</span></p>
        </div>
        <div className="flex flex-col gap-6">
          <p>Witness (clinic staff) · <span lang="ur">گواہ (کلینک عملہ)</span><br /><span className={line}>&nbsp;</span></p>
          <p>If signed by a guardian, name and relation · <span lang="ur">سرپرست کا نام اور رشتہ</span><br /><span className={line}>&nbsp;</span></p>
        </div>
      </section>
    </PrintSheet>
  );
}
