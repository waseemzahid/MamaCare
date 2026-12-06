import { Suspense } from "react";
import { PageLoader } from "@/components/brand/page-loader";
import Link from "next/link";
import { LogOut, ShieldCheck } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { AdminNav } from "@/components/app/admin-nav";
import { signOut } from "@/lib/auth/actions";
import { requirePlatformAdmin } from "@/lib/auth/dal";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<div className="flex min-h-screen flex-col bg-cream"><div className="h-16 bg-brand" /><PageLoader /></div>}>
      <AdminShell>{children}</AdminShell>
    </Suspense>
  );
}

async function AdminShell({ children }: { children: React.ReactNode }) {
  const admin = await requirePlatformAdmin();
  return (
    <div className="flex min-h-screen flex-col bg-cream">
      <header className="bg-brand text-cream">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <div className="flex items-center gap-4">
            <Link href="/admin"><Logo tone="light" /></Link>
            <span className="hidden rounded-full bg-white/10 px-3 py-1 text-xs font-semibold tracking-wide text-peach sm:inline">
              ADMIN
            </span>
          </div>
          <div className="flex items-center gap-3 text-sm">
            <span className="hidden items-center gap-1.5 text-cream/70 sm:flex">
              <ShieldCheck className="size-4 text-peach" /> {admin.email}
            </span>
            <form action={signOut}>
              <input type="hidden" name="portal" value="admin" />
              <button type="submit" className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-cream/80 hover:bg-white/10 hover:text-white">
                <LogOut className="size-4" /> Sign out
              </button>
            </form>
          </div>
        </div>
        <div className="mx-auto w-full max-w-6xl px-5 sm:px-8">
          <AdminNav />
        </div>
      </header>
      <div className="border-b border-border bg-blush/60">
        <p className="mx-auto w-full max-w-6xl px-5 py-2 text-xs text-ink-soft sm:px-8">
          Platform view · clinics, plans and counts only. Patient records are never visible here.
        </p>
      </div>
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-8 px-5 py-8 sm:px-8 lg:py-10">{children}</main>
    </div>
  );
}
