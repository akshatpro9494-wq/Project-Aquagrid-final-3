export const CITIZEN_REPORTS_STORAGE_KEY = 'aquagrid.citizenReports.v1';
export const MAX_REPORT_NOTE_LENGTH = 500;

export const CITIZEN_REPORT_CATEGORIES = [
  'no_supply',
  'low_pressure',
  'pipeline_leak',
  'tanker_needed',
] as const;

export type CitizenReportCategory = (typeof CITIZEN_REPORT_CATEGORIES)[number];
export type CitizenReportSeverity = 1 | 2 | 3;

export interface CitizenReport {
  id: string;
  zoneId: string;
  category: CitizenReportCategory;
  severity: CitizenReportSeverity;
  note: string;
  uid?: string;
  createdAt: string;
  provenance: 'USER_ENTERED';
}

export interface CitizenReportDraft {
  zoneId: string;
  category: string;
  severity: number;
  note?: string;
  uid?: string;
}

export type CitizenReportField = 'zoneId' | 'category' | 'severity' | 'note';

export interface CitizenReportValidationError {
  field: CitizenReportField;
  code:
    | 'required'
    | 'unknown_zone'
    | 'invalid_category'
    | 'invalid_severity'
    | 'too_long';
  message: string;
}

export interface CitizenReportValidationResult {
  valid: boolean;
  errors: CitizenReportValidationError[];
}

export type CreateCitizenReportResult =
  | { ok: true; report: CitizenReport }
  | { ok: false; errors: CitizenReportValidationError[] };

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const CATEGORY_SET: ReadonlySet<string> = new Set(CITIZEN_REPORT_CATEGORIES);

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return (globalThis as { localStorage: StorageLike }).localStorage;
    }
  } catch {
    // Storage access denied (e.g., private browsing or restricted iframe).
  }
  return null;
}

function sanitizeNote(raw: string | undefined): string {
  if (typeof raw !== 'string') {
    return '';
  }
  // Strip non-printable ASCII control characters while preserving tabs/newlines and Devanagari/Unicode text.
  return raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
}

function toEpochMs(value: Date | number | string): number {
  if (typeof value === 'number') return value;
  if (value instanceof Date) return value.getTime();
  return Date.parse(value);
}

/**
 * Deterministic report ID derived from timestamp, zoneId, category, and collision counter
 * (no `Math.random()` or unparameterized `Date.now()`).
 */
function generateDeterministicReportId(
  epochMs: number,
  zoneId: string,
  category: CitizenReportCategory,
  existingReports: readonly CitizenReport[],
): string {
  const existingIds = new Set(existingReports.map((r) => r.id));
  const cleanZone = zoneId.replace(/[^a-zA-Z0-9_-]/g, '');
  let seq = 1;
  let candidate = `rep-${epochMs}-${cleanZone}-${category}-${seq}`;
  while (existingIds.has(candidate)) {
    seq += 1;
    candidate = `rep-${epochMs}-${cleanZone}-${category}-${seq}`;
  }
  return candidate;
}

export function isCitizenReportCategory(value: unknown): value is CitizenReportCategory {
  return typeof value === 'string' && CATEGORY_SET.has(value);
}

export function isCitizenReportSeverity(value: unknown): value is CitizenReportSeverity {
  return value === 1 || value === 2 || value === 3;
}

/**
 * Validate a citizen leak / no-supply report draft.
 */
export function validateCitizenReportInput(
  draft: CitizenReportDraft,
  validZoneIds?: ReadonlySet<string>,
): CitizenReportValidationResult {
  const errors: CitizenReportValidationError[] = [];

  const zoneId = typeof draft.zoneId === 'string' ? draft.zoneId.trim() : '';
  if (!zoneId) {
    errors.push({
      field: 'zoneId',
      code: 'required',
      message: 'Zone ID is required.',
    });
  } else if (validZoneIds && !validZoneIds.has(zoneId)) {
    errors.push({
      field: 'zoneId',
      code: 'unknown_zone',
      message: `Unknown zone ID: ${zoneId}.`,
    });
  }

  if (!isCitizenReportCategory(draft.category)) {
    errors.push({
      field: 'category',
      code: 'invalid_category',
      message: `Category must be one of: ${CITIZEN_REPORT_CATEGORIES.join(', ')}.`,
    });
  }

  if (!Number.isInteger(draft.severity) || !isCitizenReportSeverity(draft.severity)) {
    errors.push({
      field: 'severity',
      code: 'invalid_severity',
      message: 'Severity must be an integer between 1 and 3.',
    });
  }

  const note = sanitizeNote(draft.note);
  if (note.length > MAX_REPORT_NOTE_LENGTH) {
    errors.push({
      field: 'note',
      code: 'too_long',
      message: `Note must be ${MAX_REPORT_NOTE_LENGTH} characters or fewer.`,
    });
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Validate and construct a deterministic `CitizenReport` tagged `provenance: 'USER_ENTERED'`.
 */
export function createCitizenReport(
  draft: CitizenReportDraft,
  now: Date | number | string,
  existingReports: readonly CitizenReport[] = [],
  validZoneIds?: ReadonlySet<string>,
): CreateCitizenReportResult {
  const validation = validateCitizenReportInput(draft, validZoneIds);
  if (!validation.valid) {
    return { ok: false, errors: validation.errors };
  }

  const rawMs = toEpochMs(now);
  const epochMs = Number.isFinite(rawMs) ? rawMs : 0;
  const zoneId = draft.zoneId.trim();
  const category = draft.category as CitizenReportCategory;
  const severity = draft.severity as CitizenReportSeverity;
  const note = sanitizeNote(draft.note);

  const cleanUid =
    typeof draft.uid === 'string' && draft.uid.trim().length > 0
      ? draft.uid.trim().slice(0, 128)
      : undefined;

  const report: CitizenReport = {
    id: generateDeterministicReportId(epochMs, zoneId, category, existingReports),
    zoneId,
    category,
    severity,
    note,
    ...(cleanUid ? { uid: cleanUid } : {}),
    createdAt: new Date(epochMs).toISOString(),
    provenance: 'USER_ENTERED',
  };

  return { ok: true, report };
}

/**
 * Type guard verifying a deserialized object matches the `CitizenReport` schema.
 */
export function isValidCitizenReportRecord(value: unknown): value is CitizenReport {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.id === 'string' &&
    obj.id.length > 0 &&
    typeof obj.zoneId === 'string' &&
    obj.zoneId.length > 0 &&
    isCitizenReportCategory(obj.category) &&
    isCitizenReportSeverity(obj.severity) &&
    typeof obj.note === 'string' &&
    obj.note.length <= MAX_REPORT_NOTE_LENGTH &&
    (obj.uid === undefined || (typeof obj.uid === 'string' && obj.uid.length > 0 && obj.uid.length <= 128)) &&
    typeof obj.createdAt === 'string' &&
    Number.isFinite(Date.parse(obj.createdAt)) &&
    obj.provenance === 'USER_ENTERED'
  );
}

/**
 * Load validated local citizen reports from `localStorage` (wrapped safely in `try/catch`).
 * Returns `[]` if storage is unavailable or contains malformed JSON.
 */
export function loadCitizenReports(storage: StorageLike | null = getDefaultStorage()): CitizenReport[] {
  if (!storage) {
    return [];
  }
  try {
    const raw = storage.getItem(CITIZEN_REPORTS_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(isValidCitizenReportRecord);
  } catch {
    return [];
  }
}

/**
 * Persist citizen reports to `localStorage` (wrapped safely in `try/catch`).
 */
export function saveCitizenReports(
  reports: readonly CitizenReport[],
  storage: StorageLike | null = getDefaultStorage(),
): boolean {
  if (!storage) {
    return false;
  }
  try {
    const valid = reports.filter(isValidCitizenReportRecord);
    storage.setItem(CITIZEN_REPORTS_STORAGE_KEY, JSON.stringify(valid));
    return true;
  } catch {
    return false;
  }
}

/**
 * Prepend a newly created citizen report (newest first) and save to storage.
 */
export function appendCitizenReport(
  report: CitizenReport,
  storage: StorageLike | null = getDefaultStorage(),
): CitizenReport[] {
  const current = loadCitizenReports(storage);
  const next = [report, ...current.filter((r) => r.id !== report.id)];
  saveCitizenReports(next, storage);
  return next;
}

/**
 * Remove a report by ID and persist the updated list.
 */
export function removeCitizenReport(
  reportId: string,
  storage: StorageLike | null = getDefaultStorage(),
): CitizenReport[] {
  const current = loadCitizenReports(storage);
  const next = current.filter((r) => r.id !== reportId);
  saveCitizenReports(next, storage);
  return next;
}

/**
 * Clear all locally stored citizen reports.
 */
export function clearCitizenReports(
  storage: StorageLike | null = getDefaultStorage(),
): boolean {
  if (!storage) {
    return false;
  }
  try {
    storage.removeItem(CITIZEN_REPORTS_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}
