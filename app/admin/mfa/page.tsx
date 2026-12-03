import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth/auth-card";
import { MfaForm } from "@/components/auth/mfa-form";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { isPlatformAdmin, requireSignedIn } from "@/lib/auth/dal";

export default function AdminMfaPage() {
  return (
    <AuthCard variant="admin" title="2-step login" description="Enter the 6-digit code from your authenticator app.">
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <AdminMfa />
      </Suspense>
    </AuthCard>
  );
}

async function AdminMfa() {
  const claims = await requireSignedIn("admin");
  if (!(await isPlatformAdmin(claims.sub))) redirect("/auth/signout?reason=not_admin&portal=admin");
  if (claims.aal === "aal2") redirect("/admin");
  return (
    <div className="flex flex-col gap-4">
      <MfaForm redirectTo="/admin" />
      <SignOutButton portal="admin" full />
    </div>
  );
}
