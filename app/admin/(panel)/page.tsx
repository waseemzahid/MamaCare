import { Suspense } from "react";
import { Badge } from "@/components/ui/badge";
import { requirePlatformAdmin } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";

export default function AdminHomePage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
      <ClinicList />
    </Suspense>
  );
}

async function ClinicList() {
  await requirePlatformAdmin();
  const supabase = await createClient();
  // Runs as the super admin: RLS allows platform tables only.
  const { data: clinics, error } = await supabase
    .from("clinics")
    .select("id, name, city, type, status, subscriptions(plan, status)")
    .order("name");

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold">Clinics</h1>
        <p className="text-sm text-muted-foreground">
          Onboarding, plans and suspension controls arrive in Week 2.
        </p>
      </div>
      {error && <p className="text-sm text-destructive">Could not load clinics.</p>}
      <ul className="divide-y rounded-lg border">
        {(clinics ?? []).map((c) => {
          const sub = Array.isArray(c.subscriptions) ? c.subscriptions[0] : c.subscriptions;
          return (
            <li key={c.id} className="flex items-center justify-between gap-4 p-4">
              <div>
                <p className="font-medium">{c.name}</p>
                <p className="text-sm text-muted-foreground">
                  {c.city} · {c.type.replace("_", " ")} · {sub?.plan ?? "no"} plan
                </p>
              </div>
              <Badge variant={c.status === "active" ? "secondary" : "destructive"}>{c.status}</Badge>
            </li>
          );
        })}
        {clinics?.length === 0 && <li className="p-4 text-sm text-muted-foreground">No clinics yet.</li>}
      </ul>
    </div>
  );
}
