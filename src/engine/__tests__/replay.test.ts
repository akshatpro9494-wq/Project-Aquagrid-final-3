import { describe, expect, it } from 'vitest';
import { getReplayFrameAt, getReplayFrames } from '../index';
import { loadSeedDataset } from './testHelpers';

describe('Ramnagra 25–27 Sep 2026 incident replay', () => {
  const seed = loadSeedDataset();
  const frames = getReplayFrames(seed);

  it('produces exactly 3 ordered frames strictly within 25–27 Sep 2026 with zero 28 Sep fabrications', () => {
    expect(frames.length).toBe(3);

    const expectedDates = ['2026-09-25', '2026-09-26', '2026-09-27'];
    for (let i = 0; i < frames.length; i += 1) {
      const f = frames[i];
      expect(f.index).toBe(i);
      expect(f.timestamp.endsWith('+05:30')).toBe(true);
      expect(f.timestamp.startsWith(expectedDates[i])).toBe(true);
      expect(f.provenance).toBe('MODEL_OUTPUT');
      expect(f.factProvenance).toBe('VERIFIED_PUBLIC');
      expect(f.affectedPopulationEstimate.provenance).toBe('MODEL_OUTPUT');
      expect(f.recommendedAllocation.provenance).toBe('MODEL_OUTPUT');

      if (i > 0) {
        expect(Date.parse(f.timestamp)).toBeGreaterThan(Date.parse(frames[i - 1].timestamp));
      }

      // Strictly forbid any fabricated 28 September events or text
      const serialized = `${f.id} ${f.timestamp} ${f.title.en} ${f.title.hi} ${f.caption.en} ${f.caption.hi}`;
      expect(serialized).not.toMatch(/2026-09-28|28\s*sep|28\s*सितंबर/i);
      // Never declare water available or safe to drink
      expect(serialized).not.toMatch(/water available|safe to drink/i);
    }
  });

  it('includes valid bilingual titles, captions, and verified source citations from incidents.json', () => {
    const validUrls = new Set(seed.incidents.flatMap((i) => i.sources.map((s) => s.url)));

    for (const frame of frames) {
      expect(frame.title.en.trim().length).toBeGreaterThan(5);
      expect(frame.title.hi.trim().length).toBeGreaterThan(5);
      expect(frame.caption.en.trim().length).toBeGreaterThan(20);
      expect(frame.caption.hi.trim().length).toBeGreaterThan(20);
      expect(frame.sources.length).toBeGreaterThan(0);
      for (const src of frame.sources) {
        expect(validUrls.has(src.url)).toBe(true);
      }
    }

    // Frame 3 combines valve repair (unconfirmed restoration) and second leak sources
    expect(frames[2].sources.length).toBe(2);
  });

  it('models the 19 documented Ramnagra tanks accurately across announcement, outage, and second leak', () => {
    const [f1, f2, f3] = frames;

    expect(f1.phase).toBe('announcement');
    expect(f1.referencedTankIds.length).toBe(19);
    expect(f1.activeNodeStatuses['ramnagra']).toBe('reported');
    expect(f1.cascade.totals.affectedTankCount).toBe(0);
    expect(f1.affectedPopulationEstimate.value).toBeGreaterThan(0);

    expect(f2.phase).toBe('outage');
    expect(f2.cascade.totals.affectedTankCount).toBe(19);
    expect(f2.cascade.totals.affectedZoneCount).toBe(19);
    expect(f2.activeNodeStatuses['wright-town']).toBe('reported');

    expect(f3.phase).toBe('unconfirmed_second_leak');
    expect(f3.cascade.totals.affectedTankCount).toBe(19);
    expect(f3.cascade.totals.affectedZoneCount).toBe(19);
    expect(f3.activeNodeStatuses['ramnagra']).toBe('unconfirmed');
    expect(f3.activeNodeStatuses['wright-town']).toBe('unconfirmed');
    expect(f3.recommendedAllocation.totalAllocatedL).toBeLessThanOrEqual(
      f3.recommendedAllocation.totalAvailableSupplyL,
    );
  });

  it('safely clamps getReplayFrameAt indices and handles empty frame arrays', () => {
    expect(getReplayFrameAt([], 0)).toBeNull();
    expect(getReplayFrameAt(frames, -5)?.id).toBe(frames[0].id);
    expect(getReplayFrameAt(frames, 1)?.id).toBe(frames[1].id);
    expect(getReplayFrameAt(frames, 99)?.id).toBe(frames[2].id);
    expect(getReplayFrameAt(frames, Number.NaN)?.id).toBe(frames[0].id);
  });
});
