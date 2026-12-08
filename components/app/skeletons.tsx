import { cn } from "cn";

/** Grey placeholder with a soft shimmer. Sizes match the real content, so nothing jumps. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("skeleton rounded-xl", className)} />;
}

export function StatsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="surface flex h-[8.25rem] flex-col gap-3 p-5">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-9 w-28" />
          <Skeleton className="h-3 w-32" />
        </div>
      ))}
    </div>
  );
}

/** A card with rows: the shape of most lists, tables and forms in the app. */
export function ListSkeleton({ rows = 6, stats = false }: { rows?: number; stats?: boolean }) {
  return (
    <div role="status" aria-label="Loading" className="flex flex-col gap-6">
      {stats && <StatsSkeleton />}
      <div className="surface overflow-hidden">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-8 w-24 rounded-full" />
        </div>
        <div className="divide-y divide-border">
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} className="flex items-center gap-4 px-5 py-4">
              <Skeleton className="size-10 shrink-0 rounded-full" />
              <div className="flex flex-1 flex-col gap-2">
                <Skeleton className="h-4 w-2/5" />
                <Skeleton className="h-3 w-3/5" />
              </div>
              <Skeleton className="h-6 w-16 rounded-full" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ChartsSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="flex flex-col gap-6">
      <StatsSkeleton />
      <div className="grid gap-6 xl:grid-cols-3">
        {["xl:col-span-2", ""].map((c) => (
          <div key={c} className={cn("surface flex flex-col gap-4 p-5", c)}>
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-64 w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function PageHeaderSkeleton() {
  return (
    <div className="flex flex-col gap-2.5">
      <Skeleton className="h-3.5 w-28" />
      <Skeleton className="h-9 w-64 max-w-full" />
      <Skeleton className="h-4 w-96 max-w-full" />
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div className="flex flex-col gap-8">
      <PageHeaderSkeleton />
      <ListSkeleton />
    </div>
  );
}
