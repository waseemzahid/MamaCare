import { Tx } from "@/components/i18n/lang";
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex flex-col gap-1.5">
        {eyebrow && (
          <p className="text-xs font-semibold tracking-[0.14em] text-terracotta uppercase"><Tx>{eyebrow}</Tx></p>
        )}
        <h1 className="text-[1.75rem] leading-tight font-bold text-plum sm:text-[2.1rem]"><Tx>{title}</Tx></h1>
        {description && <p className="max-w-2xl text-muted-foreground"><Tx>{description}</Tx></p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
