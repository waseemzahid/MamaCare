import { Suspense } from "react";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireStaff } from "@/lib/auth/dal";
import { ROLE_LABELS, type StaffRole } from "@/lib/auth/roles";

const ROLE_FOCUS: Record<StaffRole, string[]> = {
  clinic_admin: ["Staff accounts and permissions", "Clinic settings and plan", "Reports and billing"],
  doctor: ["Today's patients", "High-risk list", "Visits and prescriptions"],
  receptionist: ["Today's queue and tokens", "Patient registration", "Appointments and payments"],
  nurse: ["Vitals for today's visits", "Vaccinations due", "Growth records"],
  dispenser: ["Medicine sales", "Low-stock alerts", "Near-expiry batches"],
};

export default function TodayPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
      <Today />
    </Suspense>
  );
}

async function Today() {
  const ctx = await requireStaff();
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Good day, {ctx.staff.name}</h1>
        <p className="text-muted-foreground">
          {ROLE_LABELS[ctx.staff.role]} · {ctx.clinic.name}, {ctx.clinic.city}
          {ctx.aal === "aal2" ? " · 2-step login active" : ""}
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {ROLE_FOCUS[ctx.staff.role].map((item) => (
          <Card key={item}>
            <CardHeader>
              <CardTitle className="text-base">{item}</CardTitle>
              <CardDescription>Coming in a later week.</CardDescription>
            </CardHeader>
          </Card>
        ))}
      </div>
      {ctx.aal !== "aal2" && (
        <p className="text-sm text-muted-foreground">
          Optional: <a className="underline" href="/mfa">turn on 2-step login</a> for your account.
        </p>
      )}
    </div>
  );
}
