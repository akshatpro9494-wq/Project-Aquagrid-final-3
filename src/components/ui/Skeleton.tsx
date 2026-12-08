interface SkeletonProps {
  className?: string;
}

/** Single calm, GPU-composited shimmer block. */
export function Skeleton({ className = '' }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={`aq-skeleton rounded-[var(--radius-sm)] ${className}`}
    />
  );
}

/** Zero-CLS page skeleton matching header + 4 KPI strip + 2-column content layout. */
export function PageSkeleton({ variant = 'default' }: { variant?: 'default' | 'map' | 'analytics' }) {
  if (variant === 'map') {
    return (
      <div
        role="status"
        aria-busy="true"
        className="relative h-dvh w-full overflow-hidden bg-surface"
      >
        <div className="aq-skeleton absolute inset-0 rounded-none" />
        <div className="absolute left-4 top-4 md:left-[288px] flex flex-col gap-2 w-72">
          <Skeleton className="h-10 w-full rounded-full" />
          <div className="flex gap-2">
            <Skeleton className="h-8 w-32 rounded-full" />
            <Skeleton className="h-8 w-28 rounded-full" />
          </div>
        </div>
        <div className="absolute right-4 top-4 flex flex-col gap-2">
          <Skeleton className="h-28 w-11 rounded-2xl" />
          <Skeleton className="h-36 w-11 rounded-2xl" />
        </div>
      </div>
    );
  }

  return (
    <div role="status" aria-busy="true" className="space-y-8">
      <div className="space-y-3">
        <Skeleton className="h-9 w-72 max-w-full rounded-[var(--radius-md)]" />
        <Skeleton className="h-4 w-[520px] max-w-full" />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="rounded-[var(--radius-lg)] border border-hairline bg-surface p-4 sm:p-5 space-y-3"
          >
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-8 w-20" />
            <Skeleton className="h-4 w-24 rounded-md" />
          </div>
        ))}
      </div>

      {variant === 'analytics' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="rounded-[var(--radius-lg)] border border-hairline bg-surface p-4 space-y-3"
            >
              <div className="flex justify-between gap-2">
                <Skeleton className="h-4 w-36" />
                <Skeleton className="h-4 w-16 rounded-full" />
              </div>
              <Skeleton className="h-2 w-full rounded-full" />
              <div className="flex justify-between gap-2">
                <Skeleton className="h-3 w-20" />
                <Skeleton className="h-3 w-24" />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 rounded-[var(--radius-xl)] border border-hairline bg-surface p-6 space-y-4">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
          <div className="lg:col-span-7 rounded-[var(--radius-xl)] border border-hairline bg-surface p-6 space-y-4">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-48 w-full rounded-[var(--radius-lg)]" />
            <Skeleton className="h-24 w-full" />
          </div>
        </div>
      )}
    </div>
  );
}
