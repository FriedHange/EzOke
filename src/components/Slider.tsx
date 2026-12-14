import { useId } from 'react';

export interface SliderProps {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (value: number) => void;
  valueText?: string;
  showValue?: boolean;
  hideLabel?: boolean;
  monoValue?: boolean;
  disabled?: boolean;
  error?: string;
  className?: string;
  'aria-label'?: string;
}

export function Slider({
  label,
  value,
  min = 0,
  max = 100,
  step = 1,
  onChange,
  valueText,
  showValue = true,
  hideLabel = false,
  monoValue = true,
  disabled = false,
  error,
  className = '',
  'aria-label': ariaLabel,
}: SliderProps) {
  const id = useId();
  const errorId = `${id}-error`;
  const safeMax = max > min ? max : min + 1;
  const clampedValue = Math.min(safeMax, Math.max(min, value));
  const progressValue = clampedValue - min;
  const progressMax = safeMax - min;

  return (
    <div className={['flex flex-col gap-1.5', className].filter(Boolean).join(' ')}>
      {(!hideLabel || showValue) && (
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={id}
            className={[
              hideLabel ? 'sr-only' : 'text-sm font-medium select-none',
              disabled ? 'text-muted opacity-60' : 'text-ink',
            ].join(' ')}
          >
            {label}
          </label>
          {showValue && (
            <span
              className={['text-xs text-muted', monoValue ? 'kf-tabular' : '']
                .filter(Boolean)
                .join(' ')}
            >
              {valueText ?? String(clampedValue)}
            </span>
          )}
        </div>
      )}

      <div className="relative flex items-center min-h-11 lg:min-h-8 kf-control">
        <progress
          aria-hidden="true"
          value={progressValue}
          max={progressMax}
          data-disabled={disabled ? 'true' : 'false'}
          className="kf-slider-progress pointer-events-none"
        />
        <input
          id={id}
          type="range"
          min={min}
          max={safeMax}
          step={step}
          value={clampedValue}
          disabled={disabled}
          aria-label={ariaLabel ?? label}
          aria-valuetext={valueText}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => onChange(Number(event.target.value))}
          className="kf-slider-input absolute inset-0 w-full h-full m-0"
        />
      </div>

      {error && (
        <p id={errorId} className="text-xs text-crimson" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
