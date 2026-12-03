import { cn } from "cn";

/** Brand mark: a mother-and-child crescent in a rounded tile, plus the wordmark. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" aria-hidden className={cn("size-9", className)}>
      <rect width="40" height="40" rx="11" fill="#b5452f" />
      <circle cx="20" cy="14.5" r="5" fill="#fffcf8" />
      <path d="M9.5 31c0-6.2 4.7-11 10.5-11s10.5 4.8 10.5 11" fill="none" stroke="#fffcf8" strokeWidth="3.2" strokeLinecap="round" />
      <circle cx="26.5" cy="24.5" r="3.4" fill="#efa48a" />
    </svg>
  );
}

export function Logo({ tone = "dark", className }: { tone?: "dark" | "light"; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className={cn("font-display text-xl font-semibold", tone === "light" ? "text-cream" : "text-plum")}>
        MamaCare <span className={tone === "light" ? "text-peach" : "text-terracotta"}>PK</span>
      </span>
    </span>
  );
}
