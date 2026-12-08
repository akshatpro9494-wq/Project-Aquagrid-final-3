import {
  createElement,
  useCallback,
  useEffect,
  useRef,
  type HTMLAttributes,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';

const MAX_TILT_DEG = 2.5;

function shouldSkipReactiveGlass(): boolean {
  try {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return (
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      window.matchMedia('(prefers-reduced-transparency: reduce)').matches ||
      window.matchMedia('(pointer: coarse)').matches
    );
  } catch {
    return false;
  }
}

export interface ReactiveGlassOptions {
  enabled?: boolean;
  /** Enables subtle 3D perspective micro-tilt capped at +/-2.5deg (keep off on forms/tables). */
  tilt?: boolean;
  /** Maximum tilt angle in degrees (clamped to <= 2.5). */
  maxTiltDeg?: number;
}

/**
 * High-performance pointer-reactive liquid glass hook.
 * Updates `--gx`, `--gy`, `--g-opacity`, `--tilt-x`, `--tilt-y` (and legacy `--glass-*` aliases)
 * directly on the DOM element via `requestAnimationFrame` — zero React re-renders on `pointermove`.
 */
export function useReactiveGlass<T extends HTMLElement = HTMLDivElement>(
  enabledOrOptions: boolean | ReactiveGlassOptions = true,
) {
  const opts: ReactiveGlassOptions =
    typeof enabledOrOptions === 'boolean'
      ? { enabled: enabledOrOptions, tilt: false }
      : enabledOrOptions;

  const enabled = opts.enabled ?? true;
  const tilt = opts.tilt ?? false;
  const maxTilt = Math.min(MAX_TILT_DEG, Math.max(0.5, opts.maxTiltDeg ?? MAX_TILT_DEG));

  const ref = useRef<T | null>(null);
  const rafRef = useRef<number | null>(null);
  const rippleTimerRef = useRef<number | null>(null);
  const pendingRef = useRef<{
    x: number;
    y: number;
    opacity: number;
    tiltX: number;
    tiltY: number;
  } | null>(null);

  const flush = useCallback(() => {
    rafRef.current = null;
    const el = ref.current;
    const next = pendingRef.current;
    if (!el || !next) return;
    const px = `${next.x.toFixed(1)}px`;
    const py = `${next.y.toFixed(1)}px`;
    const op = String(next.opacity);
    el.style.setProperty('--gx', px);
    el.style.setProperty('--gy', py);
    el.style.setProperty('--g-opacity', op);
    el.style.setProperty('--glass-x', px);
    el.style.setProperty('--glass-y', py);
    el.style.setProperty('--glass-opacity', op);
    if (tilt) {
      el.style.setProperty('--tilt-x', `${next.tiltX.toFixed(2)}deg`);
      el.style.setProperty('--tilt-y', `${next.tiltY.toFixed(2)}deg`);
    }
  }, [tilt]);

  const schedule = useCallback(
    (x: number, y: number, opacity: number, tiltX = 0, tiltY = 0) => {
      pendingRef.current = { x, y, opacity, tiltX, tiltY };
      if (rafRef.current === null && typeof requestAnimationFrame === 'function') {
        rafRef.current = requestAnimationFrame(flush);
      }
    },
    [flush],
  );

  const computeAndSchedule = useCallback(
    (event: ReactPointerEvent<T>) => {
      if (!enabled || event.pointerType === 'touch' || shouldSkipReactiveGlass()) return;
      const el = ref.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      let tiltX = 0;
      let tiltY = 0;
      if (tilt && rect.width > 0 && rect.height > 0) {
        const nx = (x / rect.width) * 2 - 1;
        const ny = (y / rect.height) * 2 - 1;
        tiltX = Math.max(-maxTilt, Math.min(maxTilt, -ny * maxTilt));
        tiltY = Math.max(-maxTilt, Math.min(maxTilt, nx * maxTilt));
      }
      schedule(x, y, 1, tiltX, tiltY);
    },
    [enabled, maxTilt, schedule, tilt],
  );

  const onPointerMove = useCallback(
    (event: ReactPointerEvent<T>) => {
      computeAndSchedule(event);
    },
    [computeAndSchedule],
  );

  const onPointerEnter = useCallback(
    (event: ReactPointerEvent<T>) => {
      computeAndSchedule(event);
    },
    [computeAndSchedule],
  );

  const onPointerLeave = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const prev = pendingRef.current;
    schedule(prev?.x ?? el.clientWidth / 2, prev?.y ?? el.clientHeight / 2, 0, 0, 0);
  }, [schedule]);

  const onPointerDown = useCallback(
    (event: ReactPointerEvent<T>) => {
      if (!enabled || shouldSkipReactiveGlass()) return;
      const el = ref.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      el.style.setProperty('--ripple-x', `${(event.clientX - rect.left).toFixed(1)}px`);
      el.style.setProperty('--ripple-y', `${(event.clientY - rect.top).toFixed(1)}px`);
      el.classList.add('liquid-glass-rippling');
      if (rippleTimerRef.current !== null) {
        window.clearTimeout(rippleTimerRef.current);
      }
      rippleTimerRef.current = window.setTimeout(() => {
        el.classList.remove('liquid-glass-rippling');
        rippleTimerRef.current = null;
      }, 260);
    },
    [enabled],
  );

  useEffect(() => {
    return () => {
      if (rafRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafRef.current);
      }
      if (rippleTimerRef.current !== null) {
        window.clearTimeout(rippleTimerRef.current);
      }
    };
  }, []);

  return {
    ref,
    glassHandlers: {
      onPointerMove,
      onPointerEnter,
      onPointerLeave,
      onPointerDown,
    },
  };
}

/**
 * Delegated global pointer tracker mounted once in AppShell so EVERY glass card
 * (`.bg-surface.border`, `.bg-surface-elevated.border`, `.aq-glass-surface`) across
 * all routes reflects live pointer-driven specular caustics and prismatic rims via rAF
 * with zero per-card React re-renders.
 */
export function useGlobalLiquidGlassTracker(): void {
  useEffect(() => {
    if (typeof window === 'undefined' || shouldSkipReactiveGlass()) return;

    const SELECTOR =
      'main .bg-surface.border, main .bg-surface-elevated.border, .aq-glass-surface';
    let activeEl: HTMLElement | null = null;
    let rafId: number | null = null;
    let clientX = 0;
    let clientY = 0;

    const flush = () => {
      rafId = null;
      if (!activeEl) return;
      const rect = activeEl.getBoundingClientRect();
      const px = `${(clientX - rect.left).toFixed(1)}px`;
      const py = `${(clientY - rect.top).toFixed(1)}px`;
      activeEl.style.setProperty('--gx', px);
      activeEl.style.setProperty('--gy', py);
      activeEl.style.setProperty('--g-opacity', '1');
    };

    const clearActive = () => {
      if (activeEl) {
        activeEl.style.setProperty('--g-opacity', '0');
        activeEl = null;
      }
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      const target = event.target as HTMLElement | null;
      const matched = target ? (target.closest(SELECTOR) as HTMLElement | null) : null;
      if (matched !== activeEl) {
        if (activeEl) activeEl.style.setProperty('--g-opacity', '0');
        activeEl = matched && !matched.classList.contains('liquid-glass') ? matched : null;
      }
      if (!activeEl) return;
      clientX = event.clientX;
      clientY = event.clientY;
      if (rafId === null) {
        rafId = requestAnimationFrame(flush);
      }
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('blur', clearActive);
    document.addEventListener('pointerleave', clearActive);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('blur', clearActive);
      document.removeEventListener('pointerleave', clearActive);
      if (rafId !== null) cancelAnimationFrame(rafId);
      clearActive();
    };
  }, []);
}

interface ReactiveGlassSurfaceProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  interactive?: boolean;
  reactive?: boolean;
  /** Subtle 3D perspective micro-tilt (+/-2.5deg max). Keep false on form/table shells. */
  tilt?: boolean;
  /** Optional semantic tag override. */
  as?: 'div' | 'section' | 'article' | 'aside' | 'figure';
}

export function ReactiveGlassSurface({
  children,
  className = '',
  interactive = false,
  reactive = true,
  tilt = false,
  as = 'div',
  onPointerMove,
  onPointerEnter,
  onPointerLeave,
  onPointerDown,
  ...rest
}: ReactiveGlassSurfaceProps) {
  const { ref, glassHandlers } = useReactiveGlass<HTMLDivElement>({
    enabled: reactive,
    tilt,
  });

  return createElement(
    as,
    {
      ...rest,
      ref,
      onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => {
        glassHandlers.onPointerMove(e);
        onPointerMove?.(e);
      },
      onPointerEnter: (e: ReactPointerEvent<HTMLDivElement>) => {
        glassHandlers.onPointerEnter(e);
        onPointerEnter?.(e);
      },
      onPointerLeave: (e: ReactPointerEvent<HTMLDivElement>) => {
        glassHandlers.onPointerLeave();
        onPointerLeave?.(e);
      },
      onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => {
        if (interactive) glassHandlers.onPointerDown(e);
        onPointerDown?.(e);
      },
      className: `liquid-glass ${interactive ? 'liquid-glass-interactive' : ''} ${
        tilt ? 'liquid-glass-tilt' : ''
      } ${className}`,
    },
    children,
  );
}
