import { describe, expect, it } from 'vitest';
import type { Incident } from '../data/types';
import { HOURS_72_MS, deriveStatus } from './status';

function makeIncident(overrides: Partial<Incident> = {}): Incident {
  return {
    id: 'inc-test',
    title: { en: 'Test Incident', hi: 'परीक्षण घटना' },
    summary: { en: 'Test summary', hi: 'परीक्षण सारांश' },
    cause: 'pipeline_leak',
    affectedPlantIds: ['ramnagra'],
    affectedTankIds: ['wright-town'],
    startedAt: '2026-12-07T10:00:00+05:30',
    lastReportedAt: '2026-12-07T12:00:00+05:30',
    expectedRestoreAt: null,
    restoredAt: null,
    sources: [],
    provenance: 'VERIFIED_PUBLIC',
    ...overrides,
  };
}

describe('deriveStatus', () => {
  it('returns no_recent_report when incident is null or undefined', () => {
    expect(deriveStatus(null, '2026-12-08T11:00:00+05:30')).toBe('no_recent_report');
    expect(deriveStatus(undefined, '2026-12-08T11:00:00+05:30')).toBe('no_recent_report');
  });

  it('returns restored when restoredAt is set, even if lastReportedAt is old or expectedRestoreAt passed', () => {
    const incident = makeIncident({
      lastReportedAt: '2026-09-25T12:00:00+05:30',
      expectedRestoreAt: '2026-09-26T09:00:00+05:30',
      restoredAt: '2026-09-26T10:00:00+05:30',
    });
    expect(deriveStatus(incident, '2026-12-08T11:00:00+05:30')).toBe('restored');
  });

  it('returns no_recent_report when now - lastReportedAt > 72 hours', () => {
    const lastReported = Date.parse('2026-12-01T10:00:00+05:30');
    const incident = makeIncident({
      lastReportedAt: new Date(lastReported).toISOString(),
      expectedRestoreAt: new Date(lastReported + 6 * 3600 * 1000).toISOString(),
    });
    const now = lastReported + HOURS_72_MS + 1000;
    expect(deriveStatus(incident, now)).toBe('no_recent_report');
  });

  it('returns unconfirmed when expectedRestoreAt is set and has passed within 72h', () => {
    const incident = makeIncident({
      lastReportedAt: '2026-12-07T20:02:00+05:30',
      expectedRestoreAt: '2026-12-07T09:00:00+05:30',
      restoredAt: null,
    });
    expect(deriveStatus(incident, '2026-12-08T11:02:53+05:30')).toBe('unconfirmed');
  });

  it('returns reported when within 72h and expectedRestoreAt is null or in the future', () => {
    const noEta = makeIncident({
      lastReportedAt: '2026-12-08T08:00:00+05:30',
      expectedRestoreAt: null,
    });
    expect(deriveStatus(noEta, '2026-12-08T11:00:00+05:30')).toBe('reported');

    const futureEta = makeIncident({
      lastReportedAt: '2026-12-08T08:00:00+05:30',
      expectedRestoreAt: '2026-12-08T18:00:00+05:30',
    });
    expect(deriveStatus(futureEta, '2026-12-08T11:00:00+05:30')).toBe('reported');
  });
});
