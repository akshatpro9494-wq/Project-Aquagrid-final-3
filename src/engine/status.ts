import type { Incident, SupplyStatus } from '../data/types';

export const HOURS_72_MS = 72 * 60 * 60 * 1000;

function toEpochMs(value: Date | number | string): number {
  if (typeof value === 'number') {
    return value;
  }
  if (value instanceof Date) {
    return value.getTime();
  }
  return Date.parse(value);
}

/**
 * Derive the display status for an incident at a given point in time.
 *
 * Rules (evaluated in strict order):
 * 1. `restored` if `restoredAt` is set
 * 2. `no_recent_report` if `now - lastReportedAt > 72 hours` (or no incident)
 * 3. `unconfirmed` if `expectedRestoreAt` is set and has passed (`now > expectedRestoreAt`)
 * 4. otherwise `reported`
 */
export function deriveStatus(
  incident: Incident | null | undefined,
  now: Date | number | string = new Date(),
): SupplyStatus {
  if (!incident) {
    return 'no_recent_report';
  }

  if (incident.restoredAt) {
    return 'restored';
  }

  const nowMs = toEpochMs(now);
  const lastReportedMs = toEpochMs(incident.lastReportedAt);

  if (Number.isFinite(lastReportedMs) && nowMs - lastReportedMs > HOURS_72_MS) {
    return 'no_recent_report';
  }

  if (incident.expectedRestoreAt) {
    const expectedRestoreMs = toEpochMs(incident.expectedRestoreAt);
    if (Number.isFinite(expectedRestoreMs) && nowMs > expectedRestoreMs) {
      return 'unconfirmed';
    }
  }

  return 'reported';
}
