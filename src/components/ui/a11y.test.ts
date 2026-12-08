import { describe, expect, it, beforeEach } from 'vitest';
import { computeCycleFocusIndex, getNextRovingIndex } from './useFocusTrap';
import { resolveRouteTitle } from './AppShell';
import { useToastStore, showToast } from './Toast';
import { ErrorBoundaryInner } from './ErrorBoundary';
import { CASCADE_WAVE_DELAYS_MS } from '../../styles/motion';

describe('Stage 4 keyboard navigation & focus trap helpers', () => {
  it('cycles roving focus forward and backward with wrap-around', () => {
    expect(getNextRovingIndex('ArrowRight', 0, 3)).toBe(1);
    expect(getNextRovingIndex('ArrowRight', 2, 3)).toBe(0);
    expect(getNextRovingIndex('ArrowDown', 1, 3)).toBe(2);
    expect(getNextRovingIndex('ArrowLeft', 0, 3)).toBe(2);
    expect(getNextRovingIndex('ArrowUp', 2, 3)).toBe(1);
    expect(getNextRovingIndex('Home', 2, 3)).toBe(0);
    expect(getNextRovingIndex('End', 0, 3)).toBe(2);
    expect(getNextRovingIndex('Enter', 1, 3)).toBeNull();
    expect(getNextRovingIndex('ArrowRight', 0, 0)).toBeNull();
  });

  it('computes modal/drawer Tab wrap indices deterministically', () => {
    expect(computeCycleFocusIndex(0, 0, false)).toBeNull();
    expect(computeCycleFocusIndex(-1, 4, false)).toBe(0);
    expect(computeCycleFocusIndex(-1, 4, true)).toBe(3);
    expect(computeCycleFocusIndex(3, 4, false)).toBe(0);
    expect(computeCycleFocusIndex(0, 4, true)).toBe(3);
    expect(computeCycleFocusIndex(1, 4, false)).toBeNull();
    expect(computeCycleFocusIndex(2, 4, true)).toBeNull();
  });
});

describe('Stage 4 localized document titles', () => {
  const routes = [
    '/',
    '/citizen/map',
    '/citizen/alerts',
    '/citizen/report',
    '/citizen/calculator',
    '/admin/map',
    '/admin/simulator',
    '/admin/allocation',
    '/admin/analytics',
  ] as const;

  it('returns distinct non-empty titles for all 9 routes in EN and HI', () => {
    const enTitles = routes.map((r) => resolveRouteTitle(r, 'en'));
    const hiTitles = routes.map((r) => resolveRouteTitle(r, 'hi'));

    expect(new Set(enTitles).size).toBe(routes.length);
    expect(new Set(hiTitles).size).toBe(routes.length);

    for (const title of enTitles) {
      expect(title).toContain('AquaGrid');
      expect(title.toLowerCase()).not.toContain('water available');
    }
    for (const title of hiTitles) {
      expect(title.length).toBeGreaterThan(5);
    }
  });

  it('falls back cleanly for unknown paths', () => {
    expect(resolveRouteTitle('/unknown', 'en')).toContain('AquaGrid');
    expect(resolveRouteTitle('/unknown', 'hi').length).toBeGreaterThan(4);
  });
});

describe('Stage 4 toast store (GPU blur budget cap)', () => {
  beforeEach(() => {
    useToastStore.getState().clear();
  });

  it('caps simultaneous toasts at 3 and supports dismissing by id', () => {
    const id1 = showToast('First', 'info', 0);
    const id2 = showToast('Second', 'success', 0);
    const id3 = showToast('Third', 'warning', 0);
    const id4 = showToast('Fourth', 'info', 0);

    const items = useToastStore.getState().items;
    expect(items).toHaveLength(3);
    expect(items.map((i) => i.id)).toEqual([id2, id3, id4]);
    expect(items.some((i) => i.id === id1)).toBe(false);

    useToastStore.getState().dismiss(id3);
    expect(useToastStore.getState().items.map((i) => i.id)).toEqual([id2, id4]);
  });
});

describe('Stage 4 ErrorBoundary and cascade wave timings', () => {
  it('captures runtime errors cleanly via getDerivedStateFromError', () => {
    const state = ErrorBoundaryInner.getDerivedStateFromError(
      new Error('WebGL context lost'),
    );
    expect(state).toEqual({
      hasError: true,
      errorMessage: 'WebGL context lost',
    });
  });

  it('orders staged cascade wave delays monotonically (depth 0 < 1 < 2)', () => {
    expect(CASCADE_WAVE_DELAYS_MS.depth0).toBe(0);
    expect(CASCADE_WAVE_DELAYS_MS.depth1).toBeGreaterThan(CASCADE_WAVE_DELAYS_MS.depth0);
    expect(CASCADE_WAVE_DELAYS_MS.depth2).toBeGreaterThan(CASCADE_WAVE_DELAYS_MS.depth1);
  });
});
