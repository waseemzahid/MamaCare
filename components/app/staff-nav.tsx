"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Dialog } from "@base-ui/react/dialog";
import {
  BellRing, BookOpenCheck, HeartHandshake, Building2, CalendarDays, ChartColumn, ChartSpline, HeartPulse, LayoutDashboard, ShieldAlert, Mail, Menu, MessageCircle,
  Pill, Receipt, ScanEye, ScrollText, Settings, Siren, Syringe, UserCog, Users, WalletCards, X,
} from "lucide-react";
import { cn } from "cn";
import { useLang, useT } from "@/components/i18n/lang";
import { dirOf } from "@/lib/i18n";

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  Today: LayoutDashboard, Patients: Users, Pregnancies: HeartPulse, "High risk": ShieldAlert, Postnatal: HeartHandshake, Appointments: CalendarDays, Vaccines: Syringe, Reminders: BellRing,
  Billing: Receipt, Dispensary: Pill, Expenses: WalletCards, Reports: ChartColumn, Analytics: ChartSpline, Staff: UserCog, Settings,
  Ultrasound: ScanEye, WhatsApp: MessageCircle, Alerts: Siren, "AI assistant": BookOpenCheck,
  Clinics: Building2, "WhatsApp usage": MessageCircle, Email: Mail, "Audit log": ScrollText,
};

export type NavEntry = { label: string; href: string; group?: string };

function useActive() {
  const pathname = usePathname();
  return (href: string) => {
    if (href === "/admin") return pathname === "/admin" || pathname.startsWith("/admin/clinics");
    return href === "/dashboard" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
  };
}

/** Menu for dark surfaces (desktop sidebar and phone drawer), grouped by area. */
export function SideNav({ items, onNavigate }: { items: NavEntry[]; onNavigate?: () => void }) {
  const active = useActive();
  const t = useT();
  const list = useRef<HTMLElement>(null);
  const pathname = usePathname();
  // Keep the current screen visible in a long menu.
  useEffect(() => {
    const nav = list.current;
    const item = nav?.querySelector<HTMLElement>("[aria-current=page]");
    if (!nav || !item) return;
    const gap = item.getBoundingClientRect().bottom - nav.getBoundingClientRect().bottom;
    const above = item.getBoundingClientRect().top - nav.getBoundingClientRect().top;
    if (gap > 0) nav.scrollTop += gap + 48;
    else if (above < 0) nav.scrollTop += above - 48;
  }, [pathname]);
  const groups = [...new Set(items.map((i) => i.group ?? ""))];
  return (
    <nav ref={list} aria-label={t("Main menu")} className="scroll-slim -mx-2 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-2 py-1">
      {groups.map((g) => (
        <div key={g} className="flex flex-col gap-0.5">
          {g && <p className="px-3 pb-1.5 text-[11px] font-semibold tracking-[0.14em] text-sidebar-foreground/60 uppercase">{t(g)}</p>}
          {items.filter((i) => (i.group ?? "") === g).map((item) => {
            const Icon = ICONS[item.label] ?? LayoutDashboard;
            const on = active(item.href);
            return (
              <Link key={item.href} href={item.href} onClick={onNavigate} aria-current={on ? "page" : undefined}
                className={cn(
                  "group relative flex items-center gap-3 rounded-xl px-3 py-[0.42rem] text-sm font-medium transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-peach",
                  on ? "bg-white/12 text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)]" : "text-sidebar-foreground/80 hover:bg-white/7 hover:text-white",
                )}>
                {on && <span aria-hidden className="absolute inset-y-2 start-0 w-[3px] rounded-full bg-peach" />}
                <Icon className={cn("size-[1.1rem] shrink-0 transition-colors", on ? "text-peach" : "text-sidebar-foreground/60 group-hover:text-peach")} />
                <span className="truncate">{t(item.label)}</span>
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

/** Phone and tablet: four main screens at the thumb, everything else in the drawer. */
export function MobileNav({ items, header, footer }: { items: NavEntry[]; header: React.ReactNode; footer: React.ReactNode }) {
  const active = useActive();
  const t = useT();
  const dir = dirOf(useLang());
  const [open, setOpen] = useState(false);
  const order = ["Today", "Patients", "Appointments", "Billing", "Dispensary", "Alerts", "WhatsApp", "Ultrasound"];
  const main = items.length <= 5 ? items : order.map((l) => items.find((i) => i.label === l)).filter((i) => i !== undefined).slice(0, 4);
  const cell = "flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl py-1.5 text-[10px] font-semibold transition-colors";
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-paper/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_-16px_rgba(11,42,111,0.35)] backdrop-blur lg:hidden">
        <nav aria-label={t("Quick menu")} className="mx-auto flex max-w-xl px-2 py-1.5">
          {main.map((item) => {
            const Icon = ICONS[item.label] ?? LayoutDashboard;
            const on = active(item.href);
            return (
              <Link key={item.href} href={item.href} aria-current={on ? "page" : undefined} className={cn(cell, on ? "text-primary" : "text-ink-soft")}>
                <Icon className="size-5" /><span className="max-w-full truncate">{t(item.label)}</span>
              </Link>
            );
          })}
          <Dialog.Trigger className={cn(cell, "text-ink-soft")}><Menu className="size-5" /><span>{t("Menu")}</span></Dialog.Trigger>
        </nav>
      </div>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-[#061a47]/50 transition-opacity duration-200 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0" />
        <Dialog.Popup dir={dir} lang={dir === "rtl" ? "ur" : "en"}
          className="sidebar-surface fixed inset-y-0 start-0 z-50 flex w-[min(20rem,86vw)] flex-col gap-5 px-5 py-6 text-sidebar-foreground shadow-2xl transition-transform duration-200 ease-out outline-none data-[ending-style]:-translate-x-full data-[starting-style]:-translate-x-full rtl:data-[ending-style]:translate-x-full rtl:data-[starting-style]:translate-x-full">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">{header}</div>
            <Dialog.Close aria-label={t("Close menu")} className="rounded-lg p-2 text-sidebar-foreground/80 hover:bg-white/10 hover:text-white"><X className="size-5" /></Dialog.Close>
          </div>
          <Dialog.Title className="sr-only">{t("Main menu")}</Dialog.Title>
          <SideNav items={items} onNavigate={() => setOpen(false)} />
          {footer}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
