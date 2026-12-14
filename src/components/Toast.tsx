import { useEffect, type ReactNode } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { Button } from './Button';
import { useToastStore, type ToastData, type ToastVariant } from './toastStore';

const VARIANT_STYLES: Record<ToastVariant, { border: string; iconClass: string; icon: ReactNode }> =
  {
    info: {
      border: 'border-sky/40',
      iconClass: 'text-sky',
      icon: <Info className="h-4 w-4" aria-hidden="true" />,
    },
    success: {
      border: 'border-emerald/40',
      iconClass: 'text-emerald',
      icon: <CheckCircle2 className="h-4 w-4" aria-hidden="true" />,
    },
    warning: {
      border: 'border-accent/40',
      iconClass: 'text-accent',
      icon: <AlertTriangle className="h-4 w-4" aria-hidden="true" />,
    },
    error: {
      border: 'border-crimson/50',
      iconClass: 'text-crimson',
      icon: <AlertCircle className="h-4 w-4" aria-hidden="true" />,
    },
  };

export interface ToastItemProps {
  toast: ToastData;
  onDismiss: (id: string) => void;
}

export function ToastItem({ toast, onDismiss }: ToastItemProps) {
  const variant = toast.variant ?? 'info';
  const durationMs = toast.durationMs ?? 4500;
  const style = VARIANT_STYLES[variant];

  useEffect(() => {
    if (durationMs <= 0) return;
    const timer = window.setTimeout(() => {
      onDismiss(toast.id);
    }, durationMs);
    return () => window.clearTimeout(timer);
  }, [toast.id, durationMs, onDismiss]);

  return (
    <div
      role={variant === 'error' ? 'alert' : 'status'}
      className={[
        'pointer-events-auto flex items-start gap-3 rounded-xl border bg-deck p-3.5 shadow-xl',
        style.border,
      ].join(' ')}
    >
      <span className={['mt-0.5 shrink-0', style.iconClass].join(' ')}>{style.icon}</span>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-ink">{toast.title}</p>
        {toast.description && (
          <p className="mt-0.5 text-xs text-muted leading-relaxed">{toast.description}</p>
        )}
        {toast.action && (
          <div className="mt-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                toast.action?.onClick();
                onDismiss(toast.id);
              }}
            >
              {toast.action.label}
            </Button>
          </div>
        )}
      </div>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Dismiss notification"
        onClick={() => onDismiss(toast.id)}
        className="-mr-1 -mt-1 min-h-8 min-w-8 lg:min-h-8 lg:min-w-8 p-1"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </Button>
    </div>
  );
}

export function ToastContainer() {
  const toasts = useToastStore((state) => state.toasts);
  const dismissToast = useToastStore((state) => state.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-4 bottom-20 lg:bottom-24 lg:left-auto lg:right-5 lg:w-96 z-50 flex flex-col gap-2 kf-safe-bottom"
    >
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} onDismiss={dismissToast} />
      ))}
    </div>
  );
}
