import { ShieldCheck, Lock, Building2 } from "lucide-react";
import { Suspense } from "react";
import { Logo } from "@/components/brand/logo";
import { LangProvider, T } from "@/components/i18n/lang";
import { LanguageSwitch } from "@/components/i18n/language-switch";
import { getLang } from "@/lib/i18n/server";

/** Split sign-in layout: brand panel (desktop) + form on cream. */
export function AuthCard({
  title,
  description,
  children,
  variant = "staff",
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
  variant?: "staff" | "admin";
}) {
  return (
    <main className="grid min-h-screen flex-1 lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-brand p-12 text-cream lg:flex lg:flex-col">
        <div aria-hidden className="absolute -right-40 top-1/2 size-[560px] -translate-y-1/2 rounded-full bg-white/5" />
        <div aria-hidden className="absolute -bottom-24 -left-24 size-72 rounded-full bg-aqua/25 blur-3xl" />
        {/* eslint-disable-next-line @next/next/no-img-element -- static brand art */}
        <img src="/brand/mark.png" alt="" aria-hidden className="pointer-events-none absolute -right-16 top-24 size-[420px] opacity-[0.07] brightness-0 invert" />
        <div className="relative">
          <Logo tone="light" />
        </div>
        <div className="relative mt-auto flex max-w-md flex-col gap-6">
          <p className="text-xs font-semibold tracking-[0.18em] text-peach uppercase">
            {variant === "admin" ? "Platform administration" : "For maternity and child clinics"}
          </p>
          <h1 className="text-5xl leading-[1.05] font-semibold text-cream">
            {variant === "admin" ? (
              <>Many clinics, one platform, <span className="text-peach">no shared data.</span></>
            ) : (
              <>Every mother, from pregnancy to her child&apos;s <span className="text-peach">fifth birthday.</span></>
            )}
          </h1>
          <ul className="flex flex-col gap-3 text-sm text-cream/80">
            <li className="flex items-center gap-3"><Building2 className="size-4 text-peach" /> Each clinic&apos;s records stay inside that clinic</li>
            <li className="flex items-center gap-3"><ShieldCheck className="size-4 text-peach" /> Every sign-in confirmed with an authenticator code</li>
            <li className="flex items-center gap-3"><Lock className="size-4 text-peach" /> Every sensitive action is written to an audit log</li>
          </ul>
        </div>
        <p className="relative mt-10 text-xs text-cream/50">Testing build · fake data only</p>
      </aside>

      <section className="flex flex-col items-center justify-center gap-8 bg-cream px-6 py-12">
        <div className="lg:hidden">
          <Logo />
        </div>
        {variant === "admin" ? (
          <Card title={title} description={description}>{children}</Card>
        ) : (
          <Suspense fallback={<div className="h-80 w-full max-w-sm animate-pulse rounded-3xl bg-paper ring-1 ring-border" />}>
            <StaffCard title={title} description={description}>{children}</StaffCard>
          </Suspense>
        )}
      </section>
    </main>
  );
}

function Card({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <div className="w-full max-w-sm rounded-3xl bg-paper p-8 shadow-[0_24px_60px_-32px_rgba(11,42,111,0.35)] ring-1 ring-border">
      <div className="mb-6 flex flex-col gap-1.5">
        <h2 className="text-2xl font-semibold text-plum"><T>{title}</T></h2>
        {description && <p className="text-sm text-muted-foreground"><T>{description}</T></p>}
      </div>
      {children}
    </div>
  );
}

/** Staff screens follow the device's language (Urdu or English); the admin panel stays English. */
async function StaffCard(props: { title: string; description?: string; children: React.ReactNode }) {
  const lang = await getLang();
  return (
    <LangProvider lang={lang} className="flex w-full max-w-sm flex-col items-center gap-4">
      <LanguageSwitch lang={lang} tone="light" />
      <Card {...props} />
    </LangProvider>
  );
}
