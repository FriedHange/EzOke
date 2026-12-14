import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { Button } from './Button';

export type MobileBottomSheetSize = 'sm' | 'md' | 'lg' | 'xl';

export interface MobileBottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  size?: MobileBottomSheetSize;
  children: ReactNode;
  footer?: ReactNode;
  closeOnBackdrop?: boolean;
}

const SIZE_CLASSES: Record<MobileBottomSheetSize, string> = {
  sm: 'md:max-w-sm',
  md: 'md:max-w-lg',
  lg: 'md:max-w-2xl 2xl:max-w-4xl',
  xl: 'md:max-w-4xl 2xl:max-w-6xl',
};

const SWIPE_CLOSE_THRESHOLD_PX = 72;

export function MobileBottomSheet({
  open,
  onClose,
  title,
  description,
  size = 'md',
  children,
  footer,
  closeOnBackdrop = true,
}: MobileBottomSheetProps) {
  const titleId = useId();
  const descId = useId();
  const touchStartYRef = useRef<number | null>(null);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };

    const handleBackClose = () => {
      if (closeOnBackdrop) {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('kf:close-modal', handleBackClose);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('kf:close-modal', handleBackClose);
    };
  }, [open, onClose, closeOnBackdrop]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center p-0 md:p-4 bg-backdrop"
      onClick={(event) => {
        if (closeOnBackdrop && event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        className={[
          'w-full bg-deck border border-seam text-ink flex flex-col',
          'max-h-[82dvh] md:max-h-[90dvh] rounded-t-2xl md:rounded-xl shadow-2xl kf-safe-bottom',
          SIZE_CLASSES[size],
        ].join(' ')}
      >
        <div
          onTouchStart={(event) => {
            touchStartYRef.current = event.touches[0]?.clientY ?? null;
          }}
          onTouchEnd={(event) => {
            const startY = touchStartYRef.current;
            const endY = event.changedTouches[0]?.clientY ?? null;
            touchStartYRef.current = null;
            if (startY !== null && endY !== null && endY - startY > SWIPE_CLOSE_THRESHOLD_PX) {
              onClose();
            }
          }}
          className="shrink-0"
        >
          <div className="flex justify-center pt-2.5 pb-1 md:hidden" aria-hidden="true">
            <span className="h-1 w-10 rounded-full bg-seam" />
          </div>

          <div className="flex items-start justify-between gap-4 px-5 py-3.5 md:py-4 border-b border-seam">
            <div className="min-w-0">
              <h2 id={titleId} className="text-base font-semibold text-ink">
                {title}
              </h2>
              {description && (
                <p id={descId} className="mt-1 text-sm text-muted">
                  {description}
                </p>
              )}
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={onClose}
              aria-label="Close dialog"
              className="-mr-2 -mt-1 shrink-0"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </Button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 kf-scroll-contain">{children}</div>

        {footer && (
          <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 border-t border-seam shrink-0 bg-chrome/60 md:rounded-b-xl">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
