/* eslint-disable @next/next/no-img-element -- small static brand PNGs; plain <img> keeps them out of the image optimizer. */
import { cn } from "cn";

/** The MamaCare emblem (mother and child), transparent background. */
export function LogoMark({ className }: { className?: string }) {
  return <img src="/brand/mark.png" alt="" aria-hidden width={160} height={160} className={cn("size-9 object-contain", className)} />;
}

/**
 * Full logo. On light backgrounds: the official wordmark image.
 * On dark backgrounds: the emblem on a white tile with a white/aqua wordmark,
 * because the navy letters of the image would disappear.
 */
export function Logo({ tone = "dark", className }: { tone?: "dark" | "light"; className?: string }) {
  if (tone === "dark") {
    return <img src="/brand/logo.png" alt="MamaCare" width={720} height={181} className={cn("h-9 w-auto", className)} />;
  }
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <span className="flex size-10 items-center justify-center rounded-xl bg-white p-1 shadow-sm">
        <LogoMark className="size-8" />
      </span>
      <span className="font-display text-xl font-extrabold tracking-tight text-white">
        Mama<span className="text-peach">Care</span>
      </span>
    </span>
  );
}
