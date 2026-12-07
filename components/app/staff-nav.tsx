"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Baby,
  CalendarDays,
  ChartColumn,
  HeartPulse,
  LayoutDashboard,
  Pill,
  Receipt,
  Settings,
  Syringe,
  BellRing,
  ScanEye,
  MessageCircle,
  Siren,
  BookOpenCheck,
  UserCog,
  Users,
} from "lucide-react";
import { cn } from "cn";
import { useT } from "@/components/i18n/lang";

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  Today: LayoutDashboard,
  Patients: Users,
  Pregnancies: HeartPulse,
  Appointments: CalendarDays,
  Vaccines: Syringe,
  Reminders: BellRing,
  Children: Baby,
  Billing: Receipt,
  Dispensary: Pill,
  Reports: ChartColumn,
  Staff: UserCog,
  Settings: Settings,
  Ultrasound: ScanEye,
  WhatsApp: MessageCircle,
  Alerts: Siren,
  "AI assistant": BookOpenCheck,
};

export type NavEntry = { label: string; href?: string; week: number };

export function StaffNav({ items }: { items: NavEntry[] }) {
  const pathname = usePathname();
  const t = useT();
  return (
    <nav className="flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible">
      {items.map((item) => {
        const Icon = ICONS[item.label] ?? LayoutDashboard;
        const active =
          item.href &&
          (item.href === "/dashboard" ? pathname === "/dashboard" : pathname.startsWith(item.href));
        if (!item.href) {
          return (
            <span
              key={item.label}
              title={`Arrives in week ${item.week}`}
              className="flex shrink-0 items-center gap-3 rounded-xl px-3 py-2 text-sm text-sidebar-foreground/45"
            >
              <Icon className="size-4" />
              <span className="flex-1">{t(item.label)}</span>
              <span className="hidden rounded-full bg-sidebar-accent px-2 py-0.5 text-[10px] font-semibold tracking-wide text-sidebar-foreground/60 lg:inline">
                WK {item.week}
              </span>
            </span>
          );
        }
        return (
          <Link
            key={item.label}
            href={item.href}
            className={cn(
              "flex shrink-0 items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors",
              active
                ? "bg-sidebar-primary text-sidebar-primary-foreground"
                : "text-sidebar-foreground/85 hover:bg-sidebar-accent hover:text-white",
            )}
          >
            <Icon className="size-4" />
            {t(item.label)}
          </Link>
        );
      })}
    </nav>
  );
}
