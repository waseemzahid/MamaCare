import { Sparkles } from "lucide-react";

/** Shown when the clinic's plan does not include a feature (the database refuses it too). */
export function UpgradeNotice({ feature }: { feature: string }) {
  return (
    <section className="flex flex-col items-center gap-3 rounded-2xl bg-paper px-6 py-14 text-center ring-1 ring-border">
      <span className="flex size-12 items-center justify-center rounded-full bg-blush text-terracotta"><Sparkles className="size-5" /></span>
      <h2 className="font-display text-2xl font-semibold text-plum">{feature} is part of the Pro plan</h2>
      <p className="max-w-md text-sm text-ink-soft">
        Your clinic is on the Basic plan. Ask the MamaCare team to move your clinic to Pro to use billing, the dispensary and reports.
      </p>
    </section>
  );
}
