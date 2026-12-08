import { LogOut } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { PendingButton } from "@/components/app/pending-button";
import { InstallAppButton } from "@/components/app/pwa";
import { ListSkeleton, PageHeaderSkeleton, Skeleton } from "@/components/app/skeletons";
import { MobileNav, SideNav, type NavEntry } from "@/components/app/staff-nav";
import { T } from "@/components/i18n/lang";
import { signOut } from "@/lib/auth/actions";

const ASIDE = "sidebar-surface sticky top-0 hidden h-dvh w-[17rem] shrink-0 flex-col gap-5 px-5 py-6 text-sidebar-foreground lg:flex";
const HEADER = "sticky top-0 z-20 flex h-16 shrink-0 items-center gap-3 border-b border-border/80 bg-paper/85 px-4 backdrop-blur-md sm:px-8 lg:px-10";
const CONTENT = "mx-auto flex w-full max-w-7xl flex-col gap-8";
const MAIN = "flex-1 px-4 pt-6 pb-28 sm:px-8 lg:px-10 lg:pt-9 lg:pb-12";

export function initials(name: string) {
  return name.replace(/^Dr\.?\s+/i, "").split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? "").join("");
}

/** The frame around every signed-in screen (staff and Super Admin). */
export function AppShell({ portal, nav, place, user, search, tools, children }: {
  portal: "staff" | "admin";
  nav: NavEntry[];
  place: { label: string; title: string; detail: string };
  user: { name: string; detail: string };
  search?: React.ReactNode;
  tools?: React.ReactNode;
  children: React.ReactNode;
}) {
  const card = (
    <div className="rounded-2xl bg-white/7 px-4 py-3 ring-1 ring-white/10">
      <p className="text-[11px] font-semibold tracking-[0.14em] text-peach uppercase"><T>{place.label}</T></p>
      <p className="truncate font-medium text-white">{place.title}</p>
      <p className="truncate text-xs text-sidebar-foreground/70">{place.detail}</p>
    </div>
  );
  const account = (
    <div className="flex shrink-0 items-center gap-3 border-t border-white/10 pt-4">
      <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-peach to-[#2fb8c6] text-sm font-bold text-plum">{initials(user.name)}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-white">{user.name}</p>
        <p className="truncate text-xs text-sidebar-foreground/70"><T>{user.detail}</T></p>
      </div>
      <form action={signOut}>
        <input type="hidden" name="portal" value={portal} />
        <PendingButton aria-label="Sign out" title="Sign out" icon={<LogOut className="size-[1.1rem]" />}
          className="flex size-10 items-center justify-center rounded-xl text-sidebar-foreground/80 transition-colors hover:bg-white/10 hover:text-white" />
      </form>
    </div>
  );
  return (
    <>
      <a href="#content" className="sr-only z-50 rounded-lg bg-primary px-4 py-2 text-white focus:not-sr-only focus:fixed focus:start-4 focus:top-3"><T>Skip to content</T></a>
      <aside className={ASIDE}>
        <Logo tone="light" className="h-11 self-start" />
        {card}
        <SideNav items={nav} />
        {account}
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className={HEADER}>
          <Logo className="h-8 lg:hidden" />
          <div className="hidden flex-1 md:block">{search}</div>
          <div className="ms-auto flex items-center gap-2"><InstallAppButton />{tools}</div>
        </header>
        <main id="content" className={MAIN}><div className={CONTENT}>{children}</div></main>
      </div>
      <MobileNav items={nav} header={card} footer={account} />
    </>
  );
}

/** Same frame with placeholders: when the real one arrives, nothing moves. */
export function AppShellSkeleton() {
  return (
    <div className="flex min-h-screen bg-cream">
      <div className={ASIDE} aria-hidden>
        <Logo tone="light" className="h-11 self-start" />
        <div className="h-[5.25rem] rounded-2xl bg-white/7 ring-1 ring-white/10" />
        <div className="flex flex-1 flex-col gap-3 overflow-hidden pt-2">
          {[60, 45, 70, 55, 40, 65, 50, 60].map((w, i) => (
            <div key={i} className="flex items-center gap-3 px-3 py-1.5">
              <span className="size-4 rounded bg-white/10" /><span className="h-3 rounded bg-white/10" style={{ width: `${w}%` }} />
            </div>
          ))}
        </div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className={HEADER}><Logo className="h-8 lg:hidden" /><Skeleton className="hidden h-10 w-full max-w-sm rounded-full md:block" /></div>
        <div className={MAIN}><div className={CONTENT}><PageHeaderSkeleton /><ListSkeleton /></div></div>
      </div>
    </div>
  );
}
