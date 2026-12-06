/* eslint-disable @next/next/no-img-element -- animated GIF; the image optimizer would freeze it. */
import { cn } from "cn";

/** Animated MamaCare emblem shown while a screen loads. */
export function PageLoader({ className, label = "Loading…" }: { className?: string; label?: string }) {
  return (
    <div role="status" aria-live="polite" className={cn("flex flex-1 flex-col items-center justify-center gap-3 py-16", className)}>
      <span className="rounded-3xl bg-white p-3 shadow-[0_12px_40px_-20px_rgba(11,42,111,0.35)] ring-1 ring-border">
        <img src="/brand/loader.gif" alt="" aria-hidden width={437} height={388} className="h-20 w-auto select-none" />
      </span>
      <span className="text-sm font-medium text-ink-soft">{label}</span>
    </div>
  );
}
