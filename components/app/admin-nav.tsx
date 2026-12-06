"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "cn";

const ITEMS = [
  { label: "Clinics", href: "/admin", match: (p: string) => p === "/admin" || p.startsWith("/admin/clinics") },
  { label: "WhatsApp usage", href: "/admin/messages", match: (p: string) => p.startsWith("/admin/messages") },
  { label: "Audit log", href: "/admin/audit", match: (p: string) => p.startsWith("/admin/audit") },
];

export function AdminNav() {
  const pathname = usePathname();
  return (
    <nav className="flex gap-1">
      {ITEMS.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          className={cn(
            "border-b-2 px-3 pt-1 pb-3 text-sm font-medium transition-colors",
            item.match(pathname) ? "border-peach text-white" : "border-transparent text-cream/60 hover:text-white",
          )}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}
