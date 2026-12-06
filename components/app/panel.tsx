import { Tx } from "@/components/i18n/lang";
import { cn } from "cn";

/** Paper-coloured content surface used for lists, forms and detail sections. */
export function Panel({
  title,
  description,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cn("overflow-hidden rounded-2xl bg-paper shadow-[0_1px_3px_rgba(11,42,111,0.05)] ring-1 ring-border", className)}>
      {(title || actions) && (
        <header className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
          <div>
            {title && <h2 className="text-lg font-semibold text-plum"><Tx>{title}</Tx></h2>}
            {description && <p className="text-sm text-muted-foreground"><Tx>{description}</Tx></p>}
          </div>
          {actions}
        </header>
      )}
      <div className={cn("p-5", bodyClassName)}>{children}</div>
    </section>
  );
}

export function EmptyState({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
      <p className="font-display text-lg font-semibold text-plum"><Tx>{title}</Tx></p>
      {children && <div className="max-w-md text-sm text-muted-foreground">{children}</div>}
    </div>
  );
}
