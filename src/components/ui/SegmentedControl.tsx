import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { springSnappy } from '../../styles/motion';
import { getNextRovingIndex } from './useFocusTrap';
import { useReactiveGlass } from './useReactiveGlass';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  badge?: string;
  icon?: ReactNode;
  ariaLabel?: string;
}

interface SegmentedControlProps<T extends string> {
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (next: T) => void;
  ariaLabel: string;
  size?: 'xs' | 'sm';
  fullWidth?: boolean;
  glass?: boolean;
  className?: string;
}

/**
 * Apple-inspired segmented control with:
 * - Shared-element `layoutId` spring-sliding active thumb
 * - Roving keyboard selection (`ArrowLeft` / `ArrowRight` / `Home` / `End`)
 * - Reactive liquid glass surface when `glass={true}` (opt out inside another glass container to avoid glass-on-glass)
 */
export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  size = 'xs',
  fullWidth = false,
  glass = true,
  className = '',
}: SegmentedControlProps<T>) {
  const thumbId = useId();
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const { ref, glassHandlers } = useReactiveGlass<HTMLDivElement>(glass);

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    const nextIdx = getNextRovingIndex(event.key, idx, options.length);
    if (nextIdx === null) return;
    event.preventDefault();
    const nextOpt = options[nextIdx];
    if (nextOpt) {
      onChange(nextOpt.value);
      btnRefs.current[nextIdx]?.focus();
    }
  };

  return (
    <div
      ref={ref}
      role="radiogroup"
      aria-label={ariaLabel}
      onPointerMove={glassHandlers.onPointerMove}
      onPointerEnter={glassHandlers.onPointerEnter}
      onPointerLeave={glassHandlers.onPointerLeave}
      className={`inline-flex items-center p-0.5 rounded-[var(--radius-pill)] ${
        glass ? 'liquid-glass' : 'bg-surface border border-hairline'
      } ${fullWidth ? 'w-full' : ''} ${className}`}
    >
      {options.map((opt, idx) => {
        const isActive = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role="radio"
            aria-checked={isActive}
            tabIndex={isActive ? 0 : -1}
            aria-label={opt.ariaLabel ?? opt.label}
            title={opt.ariaLabel ?? opt.label}
            onClick={() => onChange(opt.value)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={`relative inline-flex items-center justify-center gap-1 rounded-[var(--radius-pill)] font-medium whitespace-nowrap cursor-pointer select-none transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent active:scale-[0.97] ${
              fullWidth ? 'flex-1 min-w-0' : 'shrink-0'
            } ${size === 'sm' ? 'px-3 py-1.5 text-xs' : 'px-2.5 py-1 text-[11px]'} ${
              isActive ? 'text-white' : 'text-text-secondary hover:text-text'
            }`}
          >
            {isActive && (
              <motion.span
                layoutId={`seg-thumb-${thumbId}`}
                transition={springSnappy}
                aria-hidden="true"
                className="absolute inset-0 rounded-[var(--radius-pill)] bg-accent shadow-xs"
              />
            )}
            <span className="relative z-10 inline-flex items-center justify-center gap-1 min-w-0">
              {opt.icon}
              <span className="truncate">{opt.label}</span>
              {opt.badge && (
                <span
                  className={`text-[9px] font-semibold leading-none px-1 py-0.5 rounded ${
                    isActive
                      ? 'bg-white/20 text-white'
                      : 'bg-text/8 text-text-secondary'
                  }`}
                >
                  {opt.badge}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
