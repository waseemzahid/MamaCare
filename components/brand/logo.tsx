/* eslint-disable @next/next/no-img-element -- small static brand PNGs; plain <img> keeps them out of the image optimizer. */
import { cn } from "cn";

/** The MamaCare emblem (mother and child), transparent background. */
export function LogoMark({ className }: { className?: string }) {
  return <img src="/brand/mark.png" alt="" aria-hidden width={160} height={160} className={cn("size-9 object-contain", className)} />;
}

/**
 * The official logo image, exactly as supplied. On dark backgrounds it sits on
 * a white card so the navy lettering stays visible.
 */
export function Logo({ tone = "dark", className }: { tone?: "dark" | "light"; className?: string }) {
  const img = <img src="/brand/logo.png" alt="MamaCare" width={720} height={181} className={cn("w-auto", tone === "light" ? "h-10" : "h-11")} />;
  if (tone === "dark") return <span className={cn("inline-flex", className)}>{img}</span>;
  return <span className={cn("inline-flex rounded-2xl bg-white px-3.5 py-2.5 shadow-sm", className)}>{img}</span>;
}
