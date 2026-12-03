import { Suspense } from "react";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { requirePlatformAdmin } from "@/lib/auth/dal";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-muted-foreground">Loading…</p>}>
      <AdminShell>{children}</AdminShell>
    </Suspense>
  );
}

async function AdminShell({ children }: { children: React.ReactNode }) {
  const admin = await requirePlatformAdmin();
  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex items-center justify-between border-b px-6 py-3">
        <div>
          <p className="font-semibold">MamaCare Admin</p>
          <p className="text-xs text-muted-foreground">Platform view · counts only, no patient data</p>
        </div>
        <div className="flex items-center gap-3 text-sm">
          <span className="text-muted-foreground">{admin.email}</span>
          <SignOutButton portal="admin" />
        </div>
      </header>
      <main className="flex-1 p-6">{children}</main>
    </div>
  );
}
