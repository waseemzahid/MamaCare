import { Suspense } from "react";
import Link from "next/link";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { Badge } from "@/components/ui/badge";
import { requireStaff } from "@/lib/auth/dal";
import { NAV_BY_ROLE, ROLE_LABELS } from "@/lib/auth/roles";

export default function StaffLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-muted-foreground">Loading…</p>}>
      <StaffShell>{children}</StaffShell>
    </Suspense>
  );
}

async function StaffShell({ children }: { children: React.ReactNode }) {
  const ctx = await requireStaff();
  const nav = NAV_BY_ROLE[ctx.staff.role];

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="flex flex-col gap-4 border-b bg-muted/40 p-4 md:w-60 md:border-r md:border-b-0">
        <div>
          <p className="font-semibold">MamaCare PK</p>
          <p className="text-sm text-muted-foreground">{ctx.clinic.name}</p>
        </div>
        <nav className="flex flex-wrap gap-1 md:flex-col">
          {nav.map((item) =>
            item.href ? (
              <Link key={item.label} href={item.href} className="rounded-md px-2 py-1 text-sm font-medium hover:bg-muted">
                {item.label}
              </Link>
            ) : (
              <span key={item.label} className="flex items-center justify-between gap-2 rounded-md px-2 py-1 text-sm text-muted-foreground">
                {item.label}
                <span className="text-xs">wk {item.week}</span>
              </span>
            ),
          )}
        </nav>
        <div className="mt-auto flex flex-col gap-2">
          <p className="text-sm">{ctx.staff.name}</p>
          <Badge variant="secondary">{ROLE_LABELS[ctx.staff.role]}</Badge>
          <SignOutButton />
        </div>
      </aside>
      <main className="flex-1 p-6">{children}</main>
    </div>
  );
}
