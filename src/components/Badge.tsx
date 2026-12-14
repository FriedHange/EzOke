import type { HTMLAttributes, ReactNode } from 'react';

export type BadgeVariant = 'neutral' | 'accent' | 'emerald' | 'crimson' | 'sky';
export type BadgeSize = 'sm' | 'md';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  size?: BadgeSize;
  mono?: boolean;
  icon?: ReactNode;
}

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  neutral: 'bg-deck text-muted border-seam',
  accent: 'bg-amber-tint text-accent border-accent/30',
  emerald: 'bg-emerald-tint text-emerald border-emerald/30',
  crimson: 'bg-crimson-tint text-crimson border-crimson/30',
  sky: 'bg-sky-tint text-sky border-sky/30',
};

const SIZE_CLASSES: Record<BadgeSize, string> = {
  sm: 'px-2 py-0.5 text-xs gap-1',
  md: 'px-2.5 py-1 text-xs gap-1.5',
};

export function Badge({
  variant = 'neutral',
  size = 'sm',
  mono = false,
  icon,
  className = '',
  children,
  ...props
}: BadgeProps) {
  const classes = [
    'inline-flex items-center rounded-md border font-medium leading-none whitespace-nowrap',
    VARIANT_CLASSES[variant],
    SIZE_CLASSES[size],
    mono ? 'kf-tabular' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <span className={classes} {...props}>
      {icon && (
        <span className="shrink-0 flex items-center" aria-hidden="true">
          {icon}
        </span>
      )}
      <span>{children}</span>
    </span>
  );
}
