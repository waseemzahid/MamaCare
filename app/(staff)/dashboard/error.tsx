"use client";

import { RotateCw } from "lucide-react";
import { useT } from "@/components/i18n/lang";
import { Button } from "@/components/ui/button";

export default function DashboardError() {
  const t = useT();
  return (
    <section role="alert" className="surface flex flex-col items-center gap-3 px-6 py-14 text-center">
      <h1 className="text-2xl font-bold text-plum">{t("This screen could not load")}</h1>
      <p className="max-w-md text-sm text-ink-soft">{t("Your records are safe. Check the internet connection and try again.")}</p>
      <Button onClick={() => window.location.reload()} className="h-11 rounded-full px-5"><RotateCw className="size-4" /> {t("Try again")}</Button>
    </section>
  );
}
