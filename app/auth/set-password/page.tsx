import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth/auth-card";
import { SetPasswordForm } from "@/components/auth/set-password-form";
import { getClaims } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Set your password" };

export default function SetPasswordPage() {
  return (
    <AuthCard title="Set your password" description="Only you will know it. MamaCare staff can never see it.">
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <Gate />
      </Suspense>
    </AuthCard>
  );
}

async function Gate() {
  const claims = await getClaims();
  if (!claims) redirect("/login?error=invite_invalid");
  // If 2-step login is already set up, it must be used before changing the password.
  const supabase = await createClient();
  const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (data?.nextLevel === "aal2" && data.currentLevel !== "aal2") redirect("/mfa");
  return (
    <div className="flex flex-col gap-4">
      {claims.email && (
        <p className="rounded-xl bg-cream px-3 py-2 text-sm text-ink-soft ring-1 ring-border">
          Signing in as <span className="font-medium text-plum">{claims.email}</span>
        </p>
      )}
      <SetPasswordForm />
    </div>
  );
}
