import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth/auth-card";
import { EmailCodeForm } from "@/components/auth/email-code-form";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { codePageState } from "@/lib/auth/code-page";
import { isPlatformAdmin, requireSignedIn, sessionVerified } from "@/lib/auth/dal";

type Props = { searchParams: Promise<{ e?: string }> };

export default function AdminCodePage(props: Props) {
  return (
    <AuthCard variant="admin" title="Check your email" description="Enter the login code we just emailed you.">
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <AdminCode {...props} />
      </Suspense>
    </AuthCard>
  );
}

async function AdminCode({ searchParams }: Props) {
  const claims = await requireSignedIn("admin");
  if (!(await isPlatformAdmin(claims.sub))) redirect("/auth/signout?reason=not_admin&portal=admin");
  if (await sessionVerified()) redirect("/admin");
  const s = await codePageState(claims.sub, claims.session_id, claims.email);
  const { e } = await searchParams;
  return (
    <div className="flex flex-col gap-4">
      <EmailCodeForm {...s} autoSend={s.autoSend && e !== "send"} sendFailed={e === "send"} />
      <SignOutButton portal="admin" full />
    </div>
  );
}
