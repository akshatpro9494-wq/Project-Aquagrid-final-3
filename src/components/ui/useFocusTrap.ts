import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/**
 * Pure helper computing the next roving keyboard index for segmented controls,
 * tabs, and timeline scrubbers (`ArrowLeft`, `ArrowRight`, `Home`, `End`).
 * Returns `null` when the key is unrelated.
 */
export function getNextRovingIndex(
  key: string,
  currentIndex: number,
  length: number,
): number | null {
  if (length <= 0) return null;
  if (key === 'ArrowRight' || key === 'ArrowDown') {
    return (currentIndex + 1) % length;
  }
  if (key === 'ArrowLeft' || key === 'ArrowUp') {
    return (currentIndex - 1 + length) % length;
  }
  if (key === 'Home') {
    return 0;
  }
  if (key === 'End') {
    return length - 1;
  }
  return null;
}

/**
 * Computes the next active focus target inside a modal/drawer when `Tab` or `Shift+Tab` is pressed.
 * Pure helper exported for unit testing.
 */
export function computeCycleFocusIndex(
  currentIndex: number,
  count: number,
  shiftKey: boolean,
): number | null {
  if (count <= 0) return null;
  if (currentIndex === -1) return shiftKey ? count - 1 : 0;
  if (shiftKey && currentIndex === 0) return count - 1;
  if (!shiftKey && currentIndex === count - 1) return 0;
  return null;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.hasAttribute('aria-hidden') && el.offsetParent !== null,
  );
}

/**
 * Traps keyboard focus inside `containerRef` while `active` is true,
 * invokes `onEscape` when Escape is pressed, and restores focus to the
 * element that was focused immediately prior to activation.
 */
export function useFocusTrap<T extends HTMLElement>(
  containerRef: RefObject<T | null>,
  active: boolean,
  onEscape?: () => void,
): void {
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onEscapeRef = useRef(onEscape);
  onEscapeRef.current = onEscape;

  useEffect(() => {
    if (!active) return;

    const activeEl = document.activeElement;
    previousFocusRef.current = activeEl instanceof HTMLElement ? activeEl : null;

    const container = containerRef.current;
    const rafId =
      typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame(() => {
            if (!container) return;
            const focusables = getFocusableElements(container);
            const first = focusables[0] ?? container;
            if (first && typeof first.focus === 'function') {
              first.focus({ preventScroll: true });
            }
          })
        : null;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (onEscapeRef.current) {
          event.preventDefault();
          onEscapeRef.current();
        }
        return;
      }

      if (event.key !== 'Tab' || !container) return;
      const focusables = getFocusableElements(container);
      if (focusables.length === 0) {
        event.preventDefault();
        container.focus({ preventScroll: true });
        return;
      }

      const currentIdx = focusables.indexOf(document.activeElement as HTMLElement);
      const wrapIdx = computeCycleFocusIndex(currentIdx, focusables.length, event.shiftKey);
      if (wrapIdx !== null) {
        event.preventDefault();
        focusables[wrapIdx]?.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      }
      window.removeEventListener('keydown', handleKeyDown);
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected && typeof prev.focus === 'function') {
        prev.focus({ preventScroll: true });
      }
    };
  }, [active, containerRef]);
}
