export type SkeletonVariant = 'line' | 'row' | 'card' | 'circle';

export interface SkeletonProps {
  variant?: SkeletonVariant;
  count?: number;
  className?: string;
}

const VARIANT_CLASSES: Record<SkeletonVariant, string> = {
  line: 'h-4 w-full rounded-md',
  row: 'h-14 w-full rounded-lg',
  card: 'h-28 w-full rounded-xl',
  circle: 'h-10 w-10 rounded-full',
};

export function Skeleton({ variant = 'line', count = 1, className = '' }: SkeletonProps) {
  const items = Array.from({ length: Math.max(1, count) }, (_, idx) => idx);

  return (
    <div className="flex flex-col gap-2.5" aria-hidden="true">
      {items.map((item) => (
        <div
          key={item}
          className={[
            'animate-pulse bg-deck border border-seam/60',
            VARIANT_CLASSES[variant],
            className,
          ]
            .filter(Boolean)
            .join(' ')}
        />
      ))}
    </div>
  );
}
