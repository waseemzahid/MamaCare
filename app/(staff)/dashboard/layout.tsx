import { Suspense } from "react";
import { LogOut } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { PageLoader } from "@/components/brand/page-loader";
import { StaffNav } from "@/components/app/staff-nav";
import { InstallAppButton } from "@/components/app/pwa";
import { LangProvider, T } from "@/components/i18n/lang";
import { LanguageSwitch } from "@/components/i18n/language-switch";
import { getLang } from "@/lib/i18n/server";
import { signOut } from "@/lib/auth/actions";
import { requireStaff } from "@/lib/auth/dal";
import { NAV_BY_ROLE, ROLE_LABELS } from "@/lib/auth/roles";
import { MESSAGE_ROLES } from "@/lib/auth/guards";
import { AlertBanner } from "@/components/messages/alert-forms";
import { createClient } from "@/lib/supabase/server";

export default function StaffLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <StaffShell>{children}</StaffShell>
    </Suspense>
  );
}

function initials(name: string) {
  return name
    .replace(/^Dr\.?\s+/i, "")
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

async function StaffShell({ children }: { children: React.ReactNode }) {
  const ctx = await requireStaff();
  const nav = NAV_BY_ROLE[ctx.staff.role];
  // Open danger alerts (RLS: own clinic, messaging roles only).
  const seesAlerts = MESSAGE_ROLES.includes(ctx.staff.role) && (ctx.staff.role !== "clinic_admin" || ctx.aal === "aal2");
  const { data: openAlerts } = seesAlerts
    ? await (await createClient()).from("ai_alerts").select("severity").eq("status", "open").limit(200)
    : { data: [] as { severity: string }[] };
  const red = (openAlerts ?? []).filter((a) => a.severity === "red").length;
  const lang = await getLang();

  return (
    <LangProvider lang={lang} className="flex min-h-screen flex-col bg-cream lg:flex-row">
      <aside className="flex flex-col gap-6 bg-sidebar bg-gradient-to-b from-sidebar to-[#0c3a86] px-4 py-5 text-sidebar-foreground lg:sticky lg:top-0 lg:h-screen lg:w-64 lg:shrink-0 lg:px-5 lg:py-7">
        <div className="flex items-center justify-between lg:block">
          <Logo tone="light" />
          <div className="flex items-center gap-2 lg:hidden">
          <InstallAppButton compact />
          <LanguageSwitch lang={lang} />
          <form action={signOut}>
            <button type="submit" className="rounded-lg p-2 text-sidebar-foreground/70 hover:bg-sidebar-accent" aria-label="Sign out">
              <LogOut className="size-4" />
            </button>
          </form>
          </div>
        </div>
        <div className="hidden rounded-2xl bg-sidebar-accent px-4 py-3 lg:block">
          <p className="text-[11px] font-semibold tracking-[0.14em] text-peach uppercase"><T>Clinic</T></p>
          <p className="truncate font-medium text-white">{ctx.clinic.name}</p>
          <p className="text-xs text-sidebar-foreground/60">{ctx.clinic.city}</p>
        </div>
        <StaffNav items={nav} />
        <div className="mt-auto hidden flex-col gap-3 border-t border-sidebar-border pt-5 lg:flex">
          <InstallAppButton />
          <LanguageSwitch lang={lang} />
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-full bg-peach font-semibold text-plum">
              {initials(ctx.staff.name)}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-white">{ctx.staff.name}</p>
              <p className="truncate text-xs text-sidebar-foreground/60"><T>{ROLE_LABELS[ctx.staff.role]}</T></p>
            </div>
          </div>
          <form action={signOut}>
            <button
              type="submit"
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm text-sidebar-foreground/75 transition-colors hover:bg-sidebar-accent hover:text-white"
            >
              <LogOut className="size-4" /> <T>Sign out</T>
            </button>
          </form>
        </div>
      </aside>
      <main className="flex-1 px-5 py-7 sm:px-8 lg:px-10 lg:py-10">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-8">
          {seesAlerts && <AlertBanner initialRed={red} initialOrange={(openAlerts?.length ?? 0) - red} />}
          {children}
        </div>
      </main>
    </LangProvider>
  );
}

function ShellSkeleton() {
  return (
    <div className="flex min-h-screen bg-cream">
      <div className="hidden w-64 bg-sidebar lg:block" />
      <PageLoader className="min-h-screen" />
    </div>
  );
}
