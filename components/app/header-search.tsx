"use client";

import Form from "next/form";
import { usePathname } from "next/navigation";
import { Search } from "lucide-react";
import { useT } from "@/components/i18n/lang";

/** Find a patient from any screen (the Patients page has its own, larger box). */
export function HeaderSearch() {
  const t = useT();
  if (usePathname() === "/dashboard/patients") return null;
  return (
    <Form action="/dashboard/patients" data-nav="" role="search" className="relative w-full max-w-sm">
      <Search className="pointer-events-none absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-soft" aria-hidden />
      <input type="search" name="q" required aria-label={t("Find a patient")} placeholder={t("Find a patient by name, phone or number")}
        className="h-10 w-full rounded-full border border-transparent bg-blush/70 ps-10 pe-4 text-sm text-plum transition outline-none placeholder:text-ink-soft hover:bg-blush focus-visible:border-ring focus-visible:bg-white focus-visible:ring-3 focus-visible:ring-ring/25" />
    </Form>
  );
}
