import { Suspense } from "react";
import { connection } from "next/server";
import { AppShell, AppShellSkeleton } from "@/components/app/app-shell";
import { HeaderSearch } from "@/components/app/header-search";
import { LangProvider } from "@/components/i18n/lang";
import { LanguageSwitch } from "@/components/i18n/language-switch";
import { AlertBanner } from "@/components/messages/alert-forms";
import { requireStaff } from "@/lib/auth/dal";
import { MESSAGE_ROLES, PATIENT_ROLES } from "@/lib/auth/guards";
import { NAV_BY_ROLE, ROLE_LABELS } from "@/lib/auth/roles";
import { getLang } from "@/lib/i18n/server";
import { createClient } from "@/lib/supabase/server";

export default function StaffLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<AppShellSkeleton />}>
      <StaffShell>{children}</StaffShell>
    </Suspense>
  );
}

async function openAlerts(): Promise<{ severity: string }[]> {
  const { data } = await (await createClient()).from("ai_alerts").select("severity").eq("status", "open").limit(200);
  return data ?? [];
}

async function StaffShell({ children }: { children: React.ReactNode }) {
  await connection(); // per request, never prerendered
  // Asked at the same time as the sign-in check: RLS returns alerts only to messaging roles of this clinic.
  const [ctx, alerts, lang] = await Promise.all([requireStaff(), openAlerts(), getLang()]);
  const seesAlerts = MESSAGE_ROLES.includes(ctx.staff.role) && (ctx.staff.role !== "clinic_admin" || ctx.aal === "aal2");
  const red = alerts.filter((a) => a.severity === "red").length;

  return (
    <LangProvider lang={lang} className="flex min-h-screen bg-cream">
      <AppShell
        portal="staff"
        nav={NAV_BY_ROLE[ctx.staff.role]}
        place={{ label: "Clinic", title: ctx.clinic.name, detail: ctx.clinic.city }}
        user={{ name: ctx.staff.name, detail: ROLE_LABELS[ctx.staff.role] }}
        search={PATIENT_ROLES.includes(ctx.staff.role) ? <HeaderSearch /> : null}
        tools={<LanguageSwitch lang={lang} tone="light" />}
      >
        {seesAlerts && <AlertBanner initialRed={red} initialOrange={alerts.length - red} />}
        {children}
      </AppShell>
    </LangProvider>
  );
}
