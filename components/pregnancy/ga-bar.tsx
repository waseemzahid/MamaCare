import type { GestationalAge } from "@/lib/pregnancy";

/** 40-week progress bar with trimester bands and a "today" marker. */
export function GaBar({ ga }: { ga: GestationalAge }) {
  const pct = Math.min(100, (ga.totalDays / 280) * 100);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="relative h-3 overflow-hidden rounded-full bg-blush">
        <div className="absolute inset-y-0 left-[35%] w-px bg-white" />
        <div className="absolute inset-y-0 left-[70%] w-px bg-white" />
        <div className="h-full rounded-full bg-gradient-to-r from-peach via-terracotta to-plum" style={{ width: `${pct}%` }} />
      </div>
      <div className="flex justify-between text-[11px] font-medium text-ink-soft">
        <span>1st trimester</span>
        <span className="pl-6">2nd</span>
        <span>3rd · 40w</span>
      </div>
    </div>
  );
}
