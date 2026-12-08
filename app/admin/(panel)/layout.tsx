import { Suspense } from "react";
import { ShieldCheck } from "lucide-react";
import { AppShell, AppShellSkeleton } from "@/components/app/app-shell";
import type { NavEntry } from "@/components/app/staff-nav";
import { requirePlatformAdmin } from "@/lib/auth/dal";

const NAV: NavEntry[] = [
  { label: "Clinics", href: "/admin" },
  { label: "WhatsApp usage", href: "/admin/messages" },
  { label: "Email", href: "/admin/email" },
  { label: "Audit log", href: "/admin/audit" },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<AppShellSkeleton />}>
      <AdminShell>{children}</AdminShell>
    </Suspense>
  );
}

async function AdminShell({ children }: { children: React.ReactNode }) {
  const admin = await requirePlatformAdmin();
  return (
    <div className="flex min-h-screen bg-cream">
      <AppShell
        portal="admin"
        nav={NAV}
        place={{ label: "Platform", title: "Super admin", detail: "Clinics, plans and counts" }}
        user={{ name: "Super admin", detail: admin.email ?? "" }}
        tools={
          <p className="flex items-center gap-1.5 text-xs text-ink-soft">
            <ShieldCheck className="size-4 shrink-0 text-teal" /> <span>Counts only. Patient records are never visible here.</span>
          </p>
        }
      >
        {children}
      </AppShell>
    </div>
  );
}
