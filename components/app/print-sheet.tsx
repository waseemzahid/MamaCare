import { LogoMark } from "@/components/brand/logo";
import { PrintButton } from "@/components/visits/print-button";
import { formatPkPhone } from "@/lib/validation/pk";

/** Clean printable page with the clinic letterhead. Uses the browser's Print / Save as PDF. */
export function PrintSheet({
  clinic, title, children, footer, toolbar,
}: {
  clinic: { name: string; city: string | null; phone: string | null } | null;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  /** Extra controls above the sheet (e.g. thermal printing); hidden when printing. */
  toolbar?: React.ReactNode;
}) {
  return (
    <main className="min-h-screen bg-cream py-8 print:bg-white print:py-0">
      <div className="mx-auto mb-4 flex max-w-2xl flex-wrap items-center justify-end gap-2 px-4 print:hidden">{toolbar}<PrintButton /></div>
      <article className="mx-auto max-w-2xl bg-white p-10 shadow-sm ring-1 ring-border print:max-w-none print:p-0 print:shadow-none print:ring-0">
        <header className="flex items-start justify-between border-b-2 border-plum pb-4">
          <div>
            <h1 className="font-display text-2xl font-semibold text-plum">{clinic?.name}</h1>
            <p className="text-sm text-ink-soft">{clinic?.city}{clinic?.phone ? ` · ${formatPkPhone(clinic.phone)}` : ""}</p>
          </div>
          <div className="flex flex-col items-end gap-1">
            <LogoMark className="size-10" />
            <p className="text-xs font-semibold tracking-[0.14em] text-terracotta uppercase">{title}</p>
          </div>
        </header>
        {children}
        <footer className="mt-10 border-t border-border pt-3 text-center text-xs text-ink-soft">
          {footer ?? "Thank you. Please keep this for your records."}
        </footer>
      </article>
    </main>
  );
}

export function PrintField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs text-ink-soft">{label}</p>
      <div className="text-plum">{children}</div>
    </div>
  );
}
