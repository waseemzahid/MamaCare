import { cn } from "cn";
import { LogoMark } from "@/components/brand/logo";

/** Full-screen loader before the app frame is known (first visit, sign-in). */
export function PageLoader({ className, label = "Loading…" }: { className?: string; label?: string }) {
  return (
    <div role="status" aria-live="polite" className={cn("flex flex-1 flex-col items-center justify-center gap-4 py-16", className)}>
      <span className="relative flex size-20 items-center justify-center">
        <span aria-hidden className="absolute inset-0 rounded-full border-2 border-border border-t-teal motion-safe:animate-spin" />
        <LogoMark className="size-10" />
      </span>
      <span className="sr-only">{label}</span>
    </div>
  );
}
