import type { Incident, MetaInfo, Provenance } from '../data/types';

const VALID_PROVENANCES: ReadonlySet<string> = new Set<Provenance>([
  'VERIFIED_PUBLIC',
  'PUBLIC_OLD',
  'USER_ENTERED',
  'SYNTHETIC',
  'MODEL_OUTPUT',
]);

export interface ValidationIssue {
  path: string;
  message: string;
}

export interface DatasetValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
}

export function isSafeHttpUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string' || raw.trim().length === 0) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isIsoDateString(raw: unknown): raw is string {
  return typeof raw === 'string' && raw.length >= 10 && Number.isFinite(Date.parse(raw));
}

function isLocalizedText(raw: unknown): raw is { en: string; hi: string } {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  return (
    typeof obj.en === 'string' &&
    obj.en.trim().length > 0 &&
    typeof obj.hi === 'string' &&
    obj.hi.trim().length > 0
  );
}

function isStringArray(raw: unknown): raw is string[] {
  return Array.isArray(raw) && raw.every((item) => typeof item === 'string' && item.length > 0);
}

/**
 * Validate a single public incident record against the AquaGrid schema.
 */
export function validateIncidentRecord(
  raw: unknown,
  pathPrefix = 'incident',
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!raw || typeof raw !== 'object') {
    issues.push({ path: pathPrefix, message: 'Record must be a non-null object.' });
    return issues;
  }
  const obj = raw as Record<string, unknown>;

  if (typeof obj.id !== 'string' || obj.id.trim().length === 0) {
    issues.push({ path: `${pathPrefix}.id`, message: 'id must be a non-empty string.' });
  }
  if (!isLocalizedText(obj.title)) {
    issues.push({
      path: `${pathPrefix}.title`,
      message: 'title must contain non-empty en and hi strings.',
    });
  }
  if (!isLocalizedText(obj.summary)) {
    issues.push({
      path: `${pathPrefix}.summary`,
      message: 'summary must contain non-empty en and hi strings.',
    });
  }
  if (typeof obj.cause !== 'string' || obj.cause.trim().length === 0) {
    issues.push({ path: `${pathPrefix}.cause`, message: 'cause must be a non-empty string.' });
  }
  if (!isStringArray(obj.affectedPlantIds)) {
    issues.push({
      path: `${pathPrefix}.affectedPlantIds`,
      message: 'affectedPlantIds must be an array of non-empty strings.',
    });
  }
  if (!isStringArray(obj.affectedTankIds)) {
    issues.push({
      path: `${pathPrefix}.affectedTankIds`,
      message: 'affectedTankIds must be an array of non-empty strings.',
    });
  }
  if (!isIsoDateString(obj.startedAt)) {
    issues.push({
      path: `${pathPrefix}.startedAt`,
      message: 'startedAt must be a valid ISO date string.',
    });
  }
  if (!isIsoDateString(obj.lastReportedAt)) {
    issues.push({
      path: `${pathPrefix}.lastReportedAt`,
      message: 'lastReportedAt must be a valid ISO date string.',
    });
  }
  if (obj.expectedRestoreAt !== null && !isIsoDateString(obj.expectedRestoreAt)) {
    issues.push({
      path: `${pathPrefix}.expectedRestoreAt`,
      message: 'expectedRestoreAt must be null or a valid ISO date string.',
    });
  }
  if (obj.restoredAt !== null && !isIsoDateString(obj.restoredAt)) {
    issues.push({
      path: `${pathPrefix}.restoredAt`,
      message: 'restoredAt must be null or a valid ISO date string.',
    });
  }

  if (!Array.isArray(obj.sources) || obj.sources.length === 0) {
    issues.push({
      path: `${pathPrefix}.sources`,
      message: 'sources must be a non-empty array of citations.',
    });
  } else {
    obj.sources.forEach((src, i) => {
      if (!src || typeof src !== 'object') {
        issues.push({
          path: `${pathPrefix}.sources[${i}]`,
          message: 'source entry must be an object.',
        });
        return;
      }
      const s = src as Record<string, unknown>;
      if (typeof s.name !== 'string' || s.name.trim().length === 0) {
        issues.push({
          path: `${pathPrefix}.sources[${i}].name`,
          message: 'source name must be a non-empty string.',
        });
      }
      if (!isSafeHttpUrl(s.url)) {
        issues.push({
          path: `${pathPrefix}.sources[${i}].url`,
          message: 'source url must be a valid http(s) URL.',
        });
      }
      if (!isIsoDateString(s.publishedAt)) {
        issues.push({
          path: `${pathPrefix}.sources[${i}].publishedAt`,
          message: 'source publishedAt must be a valid ISO date string.',
        });
      }
    });
  }

  if (typeof obj.provenance !== 'string' || !VALID_PROVENANCES.has(obj.provenance)) {
    issues.push({
      path: `${pathPrefix}.provenance`,
      message: 'provenance must be a supported Provenance tag.',
    });
  }

  return issues;
}

/**
 * Validate an entire incidents dataset array and guarantee duplicate ID rejection
 * plus preservation of optional required baseline incident IDs.
 */
export function validateIncidentsDataset(
  raw: unknown,
  requiredIncidentIds: readonly string[] = [],
): DatasetValidationResult {
  if (!Array.isArray(raw)) {
    return {
      valid: false,
      issues: [{ path: 'incidents', message: 'Dataset must be a JSON array.' }],
    };
  }

  const issues: ValidationIssue[] = [];
  const seenIds = new Set<string>();

  raw.forEach((item, index) => {
    const itemIssues = validateIncidentRecord(item, `incidents[${index}]`);
    issues.push(...itemIssues);
    if (item && typeof item === 'object' && typeof (item as Incident).id === 'string') {
      const id = (item as Incident).id;
      if (seenIds.has(id)) {
        issues.push({ path: `incidents[${index}].id`, message: `Duplicate incident id: ${id}` });
      }
      seenIds.add(id);
    }
  });

  for (const reqId of requiredIncidentIds) {
    if (!seenIds.has(reqId)) {
      issues.push({
        path: 'incidents',
        message: `Required historical incident missing: ${reqId}`,
      });
    }
  }

  return { valid: issues.length === 0, issues };
}

export function validateMetaInfo(raw: unknown): raw is MetaInfo {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  if (!isIsoDateString(obj.lastSuccessfulRefresh)) return false;
  if (obj.lastAttemptedRefresh !== undefined && !isIsoDateString(obj.lastAttemptedRefresh)) {
    return false;
  }
  return true;
}
