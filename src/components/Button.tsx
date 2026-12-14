import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  error?: boolean;
  fullWidth?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-accent-ink border border-transparent kf-hover-accent',
  secondary: 'bg-deck text-ink border border-seam kf-hover-deck',
  ghost: 'bg-transparent text-muted border border-transparent kf-hover-surface',
  danger: 'bg-crimson-tint text-crimson border border-crimson/40 kf-hover-deck',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-10 px-3 py-1.5 text-sm gap-1.5 rounded-lg',
  md: 'min-h-12 lg:min-h-10 px-4 py-2 text-sm gap-2 rounded-lg',
  lg: 'min-h-12 px-5 py-2.5 text-base gap-2.5 rounded-lg',
  icon: 'min-h-12 min-w-12 lg:min-h-10 lg:min-w-10 p-2 rounded-lg',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  error = false,
  fullWidth = false,
  disabled = false,
  leftIcon,
  rightIcon,
  className = '',
  type = 'button',
  children,
  ...props
}: ButtonProps) {
  const isDisabled = disabled || loading;

  const classes = [
    'inline-flex items-center justify-center font-medium kf-control kf-pressable',
    'disabled:opacity-45 disabled:cursor-not-allowed',
    VARIANT_CLASSES[variant],
    SIZE_CLASSES[size],
    error ? 'border-crimson text-crimson ring-1 ring-crimson/40' : '',
    fullWidth ? 'w-full' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      aria-invalid={error || undefined}
      className={classes}
      {...props}
    >
      {loading ? (
        <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
      ) : (
        leftIcon && <span className="shrink-0 flex items-center">{leftIcon}</span>
      )}
      {children && <span className="truncate">{children}</span>}
      {!loading && rightIcon && <span className="shrink-0 flex items-center">{rightIcon}</span>}
    </button>
  );
}
