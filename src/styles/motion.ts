import type { Transition } from 'motion/react';

/**
 * Centralized Apple-inspired spring and transition presets for AquaGrid.
 * Strictly GPU-composited (`transform`, `opacity`) — calm, crisp, zero bounce bloat.
 */

/** Tactile controls, segmented thumbs, sidebar/tab active indicators. */
export const springSnappy: Transition = {
  type: 'spring',
  stiffness: 480,
  damping: 36,
  mass: 0.75,
};

/** Drawers, modals, sidebar expand/collapse, map detail inspector sheet. */
export const springSmooth: Transition = {
  type: 'spring',
  stiffness: 340,
  damping: 34,
  mass: 0.9,
};

/** Landing scroll reveals, subtle landmark parallax settle. */
export const springGentle: Transition = {
  type: 'spring',
  stiffness: 180,
  damping: 26,
  mass: 1,
};

/** Fast, instant-feeling route entrance transition (~180ms). */
export const pageTransition: Transition = {
  duration: 0.18,
  ease: [0.22, 1, 0.36, 1],
};

/** Subtle backdrop fade for modals and overlays. */
export const backdropTransition: Transition = {
  duration: 0.18,
  ease: [0.2, 0.8, 0.2, 1],
};

/** Fast narrative cross-fade inside the Ramnagra replay bar. */
export const narrativeTransition: Transition = {
  duration: 0.2,
  ease: [0.22, 1, 0.36, 1],
};

/**
 * Reads user reduced-motion preference safely outside React hooks
 * (e.g. inside rAF animation loops for MapLibre water flow).
 */
export function isReducedMotionPreferred(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  } catch {
    return false;
  }
}

/** Staged outage cascade wave timing delays (ms) keyed by propagation depth. */
export const CASCADE_WAVE_DELAYS_MS = {
  depth0: 0,
  depth1: 180,
  depth2: 360,
} as const;
