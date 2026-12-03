import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth/auth-card";
import { MfaForm } from "@/components/auth/mfa-form";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { isPlatformAdmin, requireSignedIn } from "@/lib/auth/dal";

export default function StaffMfaPage() {
  return (
    <AuthCard title="2-step login" description="Protects patient records even if a password leaks.">
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <StaffMfa />
      </Suspense>
    </AuthCard>
  );
}

async function StaffMfa() {
  const claims = await requireSignedIn("staff");
  if (await isPlatformAdmin(claims.sub)) redirect("/admin/mfa");
  if (claims.aal === "aal2") redirect("/dashboard");
  return (
    <div className="flex flex-col gap-4">
      <MfaForm redirectTo="/dashboard" />
      <SignOutButton full />
    </div>
  );
}
