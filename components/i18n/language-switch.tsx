import { cn } from "cn";
import { PendingButton } from "@/components/app/pending-button";
import { setLanguage } from "@/lib/i18n/actions";
import type { Lang } from "@/lib/i18n";

/** English / اردو toggle. Stored per device. */
export function LanguageSwitch({ lang, tone = "dark", className }: { lang: Lang; tone?: "dark" | "light"; className?: string }) {
  const options: { value: Lang; label: string }[] = [
    { value: "en", label: "English" },
    { value: "ur", label: "اردو" },
  ];
  return (
    <form action={setLanguage} className={cn("flex rounded-full p-0.5", tone === "dark" ? "bg-sidebar-accent" : "bg-blush", className)} aria-label="Language / زبان">
      {options.map((o) => (
        <PendingButton
          key={o.value}
          name="lang"
          value={o.value}
          lang={o.value}
          aria-pressed={lang === o.value}
          className={cn(
            "flex min-w-14 flex-1 items-center justify-center rounded-full px-3 py-1 text-xs font-semibold transition-colors",
            lang === o.value
              ? tone === "dark" ? "bg-peach text-plum" : "bg-plum text-cream"
              : tone === "dark" ? "text-sidebar-foreground/75 hover:text-white" : "text-plum/70 hover:text-plum",
          )}
        >
          {o.label}
        </PendingButton>
      ))}
    </form>
  );
}
