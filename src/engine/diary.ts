import type { Zone } from '../data/types';
import type { StorageLike } from './reports';

export const WATER_DIARY_STORAGE_KEY = 'aquagrid.waterDiary.v1';
export const MAX_DIARY_NOTE_LENGTH = 400;

export const DIARY_PRESSURE_LEVELS = ['none', 'low', 'normal'] as const;
export type DiaryPressure = (typeof DIARY_PRESSURE_LEVELS)[number];

/**
 * Personal visual observation only — explicitly NOT a drinking-water safety or potability test.
 */
export const DIARY_VISUAL_NOTES = [
  'not_checked',
  'clear',
  'slightly_cloudy',
  'muddy',
] as const;
export type DiaryVisualNote = (typeof DIARY_VISUAL_NOTES)[number];

export interface WaterDiaryEntry {
  id: string;
  /** Local date string `YYYY-MM-DD`. */
  date: string;
  zoneId: string;
  supplyReceived: boolean;
  /** Optional `HH:MM` 24-hour arrival time when `supplyReceived` is true. */
  arrivalTime: string | null;
  /** Observed duration in minutes (`0` when no supply received). */
  durationMinutes: number;
  pressure: DiaryPressure;
  /** Personal visual observation only — NOT a water-safety test. */
  visualNote: DiaryVisualNote;
  note: string;
  uid?: string;
  createdAt: string;
  provenance: 'USER_ENTERED';
}

export interface WaterDiaryDraft {
  date: string;
  zoneId: string;
  supplyReceived: boolean;
  arrivalTime?: string | null;
  durationMinutes: number;
  pressure: string;
  visualNote: string;
  note?: string;
  uid?: string;
}

export type WaterDiaryField =
  | 'date'
  | 'zoneId'
  | 'arrivalTime'
  | 'durationMinutes'
  | 'pressure'
  | 'visualNote'
  | 'note';

export interface WaterDiaryValidationError {
  field: WaterDiaryField;
  code: 'required' | 'invalid_format' | 'unknown_zone' | 'out_of_range' | 'too_long';
  message: string;
}

export type CreateWaterDiaryResult =
  | { ok: true; entry: WaterDiaryEntry }
  | { ok: false; errors: WaterDiaryValidationError[] };

export interface DiaryContinuityStats {
  windowDays: number;
  daysLogged: number;
  entriesCount: number;
  supplyDays: number;
  noSupplyDays: number;
  avgDurationMinutes: number;
  lowPressureEntries: number;
  cloudyOrMuddyObservations: number;
  provenance: 'MODEL_OUTPUT';
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const PRESSURE_SET: ReadonlySet<string> = new Set(DIARY_PRESSURE_LEVELS);
const VISUAL_SET: ReadonlySet<string> = new Set(DIARY_VISUAL_NOTES);
const DAY_MS = 86_400_000;

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return (globalThis as { localStorage: StorageLike }).localStorage;
    }
  } catch {
    // Restricted browser storage environment.
  }
  return null;
}

function sanitizeNote(raw: string | undefined): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
}

function toEpochMs(value: Date | number | string): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function isValidCalendarDate(dateStr: string): boolean {
  if (!DATE_PATTERN.test(dateStr)) return false;
  const ms = Date.parse(`${dateStr}T00:00:00.000Z`);
  if (!Number.isFinite(ms)) return false;
  return new Date(ms).toISOString().slice(0, 10) === dateStr;
}

export function isDiaryPressure(value: unknown): value is DiaryPressure {
  return typeof value === 'string' && PRESSURE_SET.has(value);
}

export function isDiaryVisualNote(value: unknown): value is DiaryVisualNote {
  return typeof value === 'string' && VISUAL_SET.has(value);
}

export function validateWaterDiaryInput(
  draft: WaterDiaryDraft,
  validZoneIds?: ReadonlySet<string>,
): { valid: boolean; errors: WaterDiaryValidationError[] } {
  const errors: WaterDiaryValidationError[] = [];

  const date = typeof draft.date === 'string' ? draft.date.trim() : '';
  if (!date) {
    errors.push({ field: 'date', code: 'required', message: 'Date is required.' });
  } else if (!isValidCalendarDate(date)) {
    errors.push({
      field: 'date',
      code: 'invalid_format',
      message: 'Date must be a valid YYYY-MM-DD value.',
    });
  }

  const zoneId = typeof draft.zoneId === 'string' ? draft.zoneId.trim() : '';
  if (!zoneId) {
    errors.push({ field: 'zoneId', code: 'required', message: 'Zone ID is required.' });
  } else if (validZoneIds && !validZoneIds.has(zoneId)) {
    errors.push({
      field: 'zoneId',
      code: 'unknown_zone',
      message: `Unknown zone ID: ${zoneId}.`,
    });
  }

  const arrivalRaw = typeof draft.arrivalTime === 'string' ? draft.arrivalTime.trim() : '';
  if (draft.supplyReceived && arrivalRaw && !TIME_PATTERN.test(arrivalRaw)) {
    errors.push({
      field: 'arrivalTime',
      code: 'invalid_format',
      message: 'Arrival time must be HH:MM (24-hour).',
    });
  }

  const duration = Number(draft.durationMinutes);
  if (!Number.isFinite(duration) || duration < 0 || duration > 1440) {
    errors.push({
      field: 'durationMinutes',
      code: 'out_of_range',
      message: 'Duration must be between 0 and 1440 minutes.',
    });
  }

  if (!isDiaryPressure(draft.pressure)) {
    errors.push({
      field: 'pressure',
      code: 'invalid_format',
      message: `Pressure must be one of: ${DIARY_PRESSURE_LEVELS.join(', ')}.`,
    });
  }

  if (!isDiaryVisualNote(draft.visualNote)) {
    errors.push({
      field: 'visualNote',
      code: 'invalid_format',
      message: `Visual observation must be one of: ${DIARY_VISUAL_NOTES.join(', ')}.`,
    });
  }

  const note = sanitizeNote(draft.note);
  if (note.length > MAX_DIARY_NOTE_LENGTH) {
    errors.push({
      field: 'note',
      code: 'too_long',
      message: `Note must be ${MAX_DIARY_NOTE_LENGTH} characters or fewer.`,
    });
  }

  return { valid: errors.length === 0, errors };
}

function generateDeterministicDiaryId(
  date: string,
  zoneId: string,
  epochMs: number,
  existing: readonly WaterDiaryEntry[],
): string {
  const used = new Set(existing.map((e) => e.id));
  const cleanZone = zoneId.replace(/[^a-zA-Z0-9_-]/g, '');
  let seq = 1;
  let candidate = `diary-${date}-${cleanZone}-${epochMs}-${seq}`;
  while (used.has(candidate)) {
    seq += 1;
    candidate = `diary-${date}-${cleanZone}-${epochMs}-${seq}`;
  }
  return candidate;
}

export function createWaterDiaryEntry(
  draft: WaterDiaryDraft,
  now: Date | number | string,
  existing: readonly WaterDiaryEntry[] = [],
  validZoneIds?: ReadonlySet<string>,
): CreateWaterDiaryResult {
  const check = validateWaterDiaryInput(draft, validZoneIds);
  if (!check.valid) {
    return { ok: false, errors: check.errors };
  }

  const epochMs = toEpochMs(now);
  const date = draft.date.trim();
  const zoneId = draft.zoneId.trim();
  const supplyReceived = Boolean(draft.supplyReceived);
  const arrivalRaw = typeof draft.arrivalTime === 'string' ? draft.arrivalTime.trim() : '';
  const arrivalTime = supplyReceived && arrivalRaw ? arrivalRaw : null;
  const durationMinutes = supplyReceived ? Math.round(Math.max(0, Math.min(1440, draft.durationMinutes))) : 0;
  const pressure: DiaryPressure = supplyReceived ? (draft.pressure as DiaryPressure) : 'none';
  const visualNote: DiaryVisualNote = supplyReceived
    ? (draft.visualNote as DiaryVisualNote)
    : 'not_checked';
  const note = sanitizeNote(draft.note);
  const cleanUid =
    typeof draft.uid === 'string' && draft.uid.trim().length > 0
      ? draft.uid.trim().slice(0, 128)
      : undefined;

  const entry: WaterDiaryEntry = {
    id: generateDeterministicDiaryId(date, zoneId, epochMs, existing),
    date,
    zoneId,
    supplyReceived,
    arrivalTime,
    durationMinutes,
    pressure,
    visualNote,
    note,
    ...(cleanUid ? { uid: cleanUid } : {}),
    createdAt: new Date(epochMs).toISOString(),
    provenance: 'USER_ENTERED',
  };

  return { ok: true, entry };
}

export function isValidWaterDiaryEntry(value: unknown): value is WaterDiaryEntry {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.id === 'string' &&
    obj.id.length > 0 &&
    typeof obj.date === 'string' &&
    isValidCalendarDate(obj.date) &&
    typeof obj.zoneId === 'string' &&
    obj.zoneId.length > 0 &&
    typeof obj.supplyReceived === 'boolean' &&
    (obj.arrivalTime === null ||
      (typeof obj.arrivalTime === 'string' && TIME_PATTERN.test(obj.arrivalTime))) &&
    typeof obj.durationMinutes === 'number' &&
    Number.isFinite(obj.durationMinutes) &&
    obj.durationMinutes >= 0 &&
    obj.durationMinutes <= 1440 &&
    isDiaryPressure(obj.pressure) &&
    isDiaryVisualNote(obj.visualNote) &&
    typeof obj.note === 'string' &&
    obj.note.length <= MAX_DIARY_NOTE_LENGTH &&
    (obj.uid === undefined ||
      (typeof obj.uid === 'string' && obj.uid.length > 0 && obj.uid.length <= 128)) &&
    typeof obj.createdAt === 'string' &&
    Number.isFinite(Date.parse(obj.createdAt)) &&
    obj.provenance === 'USER_ENTERED'
  );
}

export function loadWaterDiary(
  storage: StorageLike | null = getDefaultStorage(),
): WaterDiaryEntry[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(WATER_DIARY_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidWaterDiaryEntry);
  } catch {
    return [];
  }
}

export function saveWaterDiary(
  entries: readonly WaterDiaryEntry[],
  storage: StorageLike | null = getDefaultStorage(),
): boolean {
  if (!storage) return false;
  try {
    const valid = entries.filter(isValidWaterDiaryEntry);
    storage.setItem(WATER_DIARY_STORAGE_KEY, JSON.stringify(valid));
    return true;
  } catch {
    return false;
  }
}

export function appendWaterDiaryEntry(
  entry: WaterDiaryEntry,
  storage: StorageLike | null = getDefaultStorage(),
): WaterDiaryEntry[] {
  const current = loadWaterDiary(storage);
  const next = [entry, ...current.filter((e) => e.id !== entry.id)].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return Date.parse(b.createdAt) - Date.parse(a.createdAt);
  });
  saveWaterDiary(next, storage);
  return next;
}

export function removeWaterDiaryEntry(
  entryId: string,
  storage: StorageLike | null = getDefaultStorage(),
): WaterDiaryEntry[] {
  const current = loadWaterDiary(storage);
  const next = current.filter((e) => e.id !== entryId);
  saveWaterDiary(next, storage);
  return next;
}

export function clearWaterDiary(
  storage: StorageLike | null = getDefaultStorage(),
): boolean {
  if (!storage) return false;
  try {
    storage.removeItem(WATER_DIARY_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

/**
 * Compute personal water-supply continuity stats over the last `windowDays`
 * ending on the calendar UTC date of `now` (inclusive).
 */
export function computeDiaryContinuityStats(
  entries: readonly WaterDiaryEntry[],
  now: Date | number | string,
  windowDays: number,
  zoneIdFilter?: string,
): DiaryContinuityStats {
  const safeDays = Math.max(1, Math.floor(Number.isFinite(windowDays) ? windowDays : 7));
  const nowIsoDate = new Date(toEpochMs(now)).toISOString().slice(0, 10);
  const endMs = Date.parse(`${nowIsoDate}T00:00:00.000Z`);
  const startMs = endMs - (safeDays - 1) * DAY_MS;

  const filtered = entries.filter((entry) => {
    if (zoneIdFilter && entry.zoneId !== zoneIdFilter) return false;
    const entryMs = Date.parse(`${entry.date}T00:00:00.000Z`);
    return Number.isFinite(entryMs) && entryMs >= startMs && entryMs <= endMs;
  });

  // Track unique calendar dates; a date counts as supply day if any entry received supply.
  const dateStatus = new Map<string, boolean>();
  let totalSupplyDuration = 0;
  let supplyEntriesCount = 0;
  let lowPressureEntries = 0;
  let cloudyOrMuddyObservations = 0;

  for (const entry of filtered) {
    const prev = dateStatus.get(entry.date) ?? false;
    dateStatus.set(entry.date, prev || entry.supplyReceived);
    if (entry.supplyReceived) {
      totalSupplyDuration += entry.durationMinutes;
      supplyEntriesCount += 1;
      if (entry.pressure === 'low') {
        lowPressureEntries += 1;
      }
      if (entry.visualNote === 'slightly_cloudy' || entry.visualNote === 'muddy') {
        cloudyOrMuddyObservations += 1;
      }
    }
  }

  let supplyDays = 0;
  let noSupplyDays = 0;
  for (const hadSupply of dateStatus.values()) {
    if (hadSupply) supplyDays += 1;
    else noSupplyDays += 1;
  }

  const avgDurationMinutes =
    supplyEntriesCount > 0 ? Math.round(totalSupplyDuration / supplyEntriesCount) : 0;

  return {
    windowDays: safeDays,
    daysLogged: dateStatus.size,
    entriesCount: filtered.length,
    supplyDays,
    noSupplyDays,
    avgDurationMinutes,
    lowPressureEntries,
    cloudyOrMuddyObservations,
    provenance: 'MODEL_OUTPUT',
  };
}

/**
 * Neutralize spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`)
 * before applying standard RFC-4180 quoting.
 */
export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function exportDiaryToJson(entries: readonly WaterDiaryEntry[]): string {
  return JSON.stringify(
    {
      schema: 'aquagrid.waterDiary.v1',
      provenance: 'USER_ENTERED',
      safetyNotice:
        'Personal household supply logs only. Visual observations are NOT a drinking-water safety test.',
      entryCount: entries.length,
      entries,
    },
    null,
    2,
  );
}

export function exportDiaryToCsv(
  entries: readonly WaterDiaryEntry[],
  zones: readonly Zone[],
): string {
  const zoneById = new Map(zones.map((z) => [z.id, z]));
  const headers = [
    'id',
    'date',
    'zoneId',
    'zoneNameEn',
    'supplyReceived',
    'arrivalTime',
    'durationMinutes',
    'pressure',
    'visualObservationNotSafetyTest',
    'note',
    'uid',
    'createdAt',
    'provenance',
  ];

  const rows = entries.map((entry) => {
    const zone = zoneById.get(entry.zoneId);
    return [
      entry.id,
      entry.date,
      entry.zoneId,
      zone?.name.en ?? entry.zoneId,
      entry.supplyReceived ? 'yes' : 'no',
      entry.arrivalTime ?? '',
      entry.durationMinutes,
      entry.pressure,
      entry.visualNote,
      entry.note,
      entry.uid ?? '',
      entry.createdAt,
      entry.provenance,
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return [headers.join(','), ...rows].join('\r\n');
}
