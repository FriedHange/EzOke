import type { ReactNode } from 'react';

export interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
  secondaryAction?: ReactNode;
  variant?: 'default' | 'error';
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  secondaryAction,
  variant = 'default',
  className = '',
}: EmptyStateProps) {
  const isError = variant === 'error';

  return (
    <div
      className={[
        'w-full max-w-full min-w-0 flex flex-col items-center justify-center text-center px-4 sm:px-6 py-8 sm:py-10 rounded-xl border',
        isError ? 'bg-crimson-tint/40 border-crimson/40' : 'bg-chrome/60 border-seam',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div
        className={[
          'flex h-12 w-12 items-center justify-center rounded-xl border mb-4',
          isError
            ? 'bg-crimson-tint border-crimson/30 text-crimson'
            : 'bg-deck border-seam text-muted',
        ].join(' ')}
        aria-hidden="true"
      >
        {icon}
      </div>
      <h3 className="text-base font-semibold text-ink max-w-md">{title}</h3>
      <p className="mt-1.5 text-sm text-muted max-w-md leading-relaxed">{description}</p>
      {(action || secondaryAction) && (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          {action}
          {secondaryAction}
        </div>
      )}
    </div>
  );
}
