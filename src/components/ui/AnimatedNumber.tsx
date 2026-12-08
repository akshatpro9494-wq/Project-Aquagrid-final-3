import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import type { Language } from '../../i18n';
import { formatNumber } from '../../utils/format';

interface AnimatedNumberProps {
  value: number;
  language: Language;
  maxDecimals?: number;
  /** Optional prefix (e.g. "+", "−") */
  prefix?: string;
  /** Optional suffix (e.g. " L", " ली.", "%") */
  suffix?: string;
  /** Optional custom formatter overriding default `formatNumber`. */
  format?: (val: number) => string;
  /** Animation duration in ms (default 320ms). */
  durationMs?: number;
  className?: string;
}

/**
 * Smoothly interpolates numeric readouts with `tabular-nums` on value change.
 * Uses `requestAnimationFrame` with cubic ease-out, never layout-shifting.
 * Snaps immediately when `prefers-reduced-motion` is enabled or value is non-finite.
 */
export function AnimatedNumber({
  value,
  language,
  maxDecimals = 0,
  prefix = '',
  suffix = '',
  format,
  durationMs = 320,
  className = '',
}: AnimatedNumberProps) {
  const reducedMotion = useReducedMotion();
  const safeTarget = Number.isFinite(value) ? value : 0;
  const [display, setDisplay] = useState<number>(safeTarget);
  const fromRef = useRef<number>(safeTarget);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (rafRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (
      reducedMotion ||
      typeof requestAnimationFrame !== 'function' ||
      durationMs <= 0 ||
      Math.abs(safeTarget - fromRef.current) < 1e-6
    ) {
      fromRef.current = safeTarget;
      setDisplay(safeTarget);
      return;
    }

    const startVal = fromRef.current;
    const delta = safeTarget - startVal;
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      // Smooth Apple-grade ease-out cubic
      const eased = 1 - (1 - progress) ** 3;
      const current = startVal + delta * eased;
      fromRef.current = current;
      setDisplay(current);

      if (progress < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        fromRef.current = safeTarget;
        setDisplay(safeTarget);
        rafRef.current = null;
      }
    };

    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [safeTarget, reducedMotion, durationMs]);

  const rendered = format
    ? format(display)
    : `${prefix}${formatNumber(display, language, maxDecimals)}${suffix}`;

  return <span className={`tabular-nums ${className}`}>{rendered}</span>;
}
