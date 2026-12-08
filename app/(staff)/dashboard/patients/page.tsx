import Link from "next/link";
import { ListSkeleton } from "@/components/app/skeletons";
import { Suspense } from "react";
import Form from "next/form";
import { Search, UserPlus } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, Panel } from "@/components/app/panel";
import { StatusChip } from "@/components/app/status-chip";
import { buttonVariants } from "@/components/ui/button";
import { requirePatientAccess } from "@/lib/auth/guards";
import { ageFrom, patientNo } from "@/lib/patients";
import { createClient } from "@/lib/supabase/server";
import { formatCnic, formatPkPhone, normalizeCnic, normalizePkMobile } from "@/lib/validation/pk";

export const metadata = { title: "Patients" };

type Search = Promise<{ q?: string }>;

export default function PatientsPage({ searchParams }: { searchParams: Search }) {
  return (
    <>
      <PageHeader
        eyebrow="Patients"
        title="Patient register"
        description="Search by name, mobile number, CNIC or patient number."
        actions={
          <Link href="/dashboard/patients/new" className={buttonVariants({ className: "h-11 rounded-full px-5 text-base" })}>
            <UserPlus className="size-4" /> Register patient
          </Link>
        }
      />
      <Suspense fallback={<ListSkeleton />}>
        <PatientList searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function PatientList({ searchParams }: { searchParams: Search }) {
  await requirePatientAccess();
  const { q: raw = "" } = await searchParams;
  const q = raw.trim().slice(0, 80);
  const supabase = await createClient(); // RLS limits rows to the caller's clinic

  let query = supabase
    .from("persons")
    .select("id, patient_no, full_name, sex, date_of_birth, dob_is_estimated, phone, cnic, families(family_name)", { count: "exact" })
    .order("patient_no", { ascending: false })
    .limit(50);

  if (q) {
    const pno = q.match(/^p-?0*(\d{1,7})$/i) ?? q.match(/^0*(\d{1,5})$/);
    const phone = normalizePkMobile(q);
    const cnic = normalizeCnic(q);
    if (pno) query = query.eq("patient_no", Number(pno[1]));
    else if (phone) query = query.eq("phone", phone);
    else if (cnic) query = query.eq("cnic", cnic);
    else if (/^[\d\s+-]+$/.test(q)) query = query.like("phone", `%${q.replace(/\D/g, "")}%`);
    else query = query.ilike("full_name", `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
  }

  const { data: rows, count, error } = await query;

  return (
    <div className="flex flex-col gap-4">
      <Form action="/dashboard/patients" key={q} data-nav="" className="relative" role="search">
        <Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-ink-soft" />
        <input
          name="q"
          defaultValue={q}
          placeholder="Ayesha, 0300 1234567, 35202-…, P-0012"
          className="h-12 w-full rounded-full border border-input bg-white pr-28 pl-12 text-base text-plum outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"
        />
        <button className={buttonVariants({ className: "absolute top-1/2 right-1.5 h-9 -translate-y-1/2 rounded-full px-4" })}>Search</button>
      </Form>

      <Panel
        title={q ? `Results for “${q}”` : "Recently registered"}
        description={q ? `${count ?? 0} found` : `${count ?? 0} patients in your clinic`}
        actions={q ? <Link href="/dashboard/patients" className="text-sm font-medium text-teal hover:underline">Clear</Link> : null}
        bodyClassName="p-0"
      >
        {error ? (
          <EmptyState title="Could not load patients">Please refresh the page.</EmptyState>
        ) : !rows?.length ? (
          <EmptyState title={q ? "No patient matches" : "No patients yet"}>
            {q ? "Check the spelling or search by mobile number." : "Register your first patient to start their record."}
          </EmptyState>
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((p) => {
              const fam = Array.isArray(p.families) ? p.families[0] : p.families;
              return (
                <li key={p.id}>
                  <Link href={`/dashboard/patients/${p.id}`} className="flex items-center gap-4 px-5 py-3.5 transition-colors hover:bg-blush/50">
                    <span className="w-16 shrink-0 font-mono text-sm font-semibold text-terracotta">{patientNo(p.patient_no)}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-plum">{p.full_name}</p>
                      <p className="truncate text-sm text-muted-foreground">
                        {fam?.family_name ?? "—"}
                        {p.phone && ` · ${formatPkPhone(p.phone)}`}
                        {p.cnic && ` · ${formatCnic(p.cnic)}`}
                      </p>
                    </div>
                    <div className="hidden shrink-0 items-center gap-2 sm:flex">
                      <StatusChip tone={p.sex === "female" ? "plum" : "neutral"}>{p.sex === "female" ? "F" : p.sex === "male" ? "M" : "–"}</StatusChip>
                      <span className="w-16 text-right text-sm text-ink-soft">{p.dob_is_estimated ? "~" : ""}{ageFrom(p.date_of_birth)}</span>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}
