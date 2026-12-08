/* eslint-disable @next/next/no-img-element -- small static brand PNGs; plain <img> keeps them out of the image optimizer. */
import { cn } from "cn";

type Tone = "dark" | "light";

/** The MamaCare emblem, transparent. tone="light" is the white and aqua version for dark backgrounds. */
export function LogoMark({ className, tone = "dark" }: { className?: string; tone?: Tone }) {
  return <img src={tone === "light" ? "/brand/mark-light.png" : "/brand/mark.png"} alt="" aria-hidden width={160} height={160} className={cn("size-9 object-contain", className)} />;
}

/** The full logo, always transparent: brand colours on light backgrounds, white and aqua on dark ones. */
export function Logo({ tone = "dark", className }: { tone?: Tone; className?: string }) {
  return <img src={tone === "light" ? "/brand/logo-light.png" : "/brand/logo.png"} alt="MamaCare" width={720} height={181} className={cn("h-10 w-auto object-contain", className)} />;
}
