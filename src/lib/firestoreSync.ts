import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  isValidCitizenReportRecord,
  isValidWaterDiaryEntry,
  type CitizenReport,
  type SimulationScenario,
  type WaterDiaryEntry,
} from '../engine';
import type { Language } from '../i18n';
import { auth, db, isFirebaseConfigured } from './firebase';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
  };
}

export function buildFirestoreErrorInfo(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): FirestoreErrorInfo {
  const user = auth?.currentUser ?? null;
  return {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: user?.uid ?? null,
      email: user?.email ?? null,
      emailVerified: user?.emailVerified ?? null,
      isAnonymous: user?.isAnonymous ?? null,
      tenantId: user?.tenantId ?? null,
      providerInfo:
        user?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) ?? [],
    },
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
  rethrow = false,
): FirestoreErrorInfo {
  const info = buildFirestoreErrorInfo(error, operationType, path);
  console.error('Firestore Error:', JSON.stringify(info));
  if (rethrow) {
    throw new Error(JSON.stringify(info));
  }
  return info;
}

export type CloudSyncState = 'local' | 'connecting' | 'synced' | 'offline';

export interface CloudUserProfile {
  pinnedZoneId?: string | null;
  theme?: 'light' | 'dark' | 'system';
  language?: Language;
  emergencyContacts?: {
    wardOffice: string;
    familyContact: string;
    notes: string;
    provenance: 'USER_ENTERED';
  };
  updatedAt: string;
}

export interface SavedScenarioAllocationSnapshot {
  availableTankerCount: number;
  tripsPerTanker: number;
  outageHours: number;
  targetLitresPerPerson: number;
  previousReliefLitresPerPerson: Record<string, number>;
  capAtTargetDemand: boolean;
  targetZoneIds: string[];
}

export interface SavedCloudScenario {
  id: string;
  uid: string;
  name: string;
  kind: 'simulator' | 'allocation';
  scenario: SimulationScenario;
  allocationParams?: SavedScenarioAllocationSnapshot;
  repairHoursOverride?: number;
  createdAt: string;
  updatedAt: string;
  provenance: 'USER_ENTERED' | 'MODEL_OUTPUT';
}

const MAX_SHARED_REPORTS = 200;
const MAX_DIARY_DOCS = 365;
const MAX_SCENARIOS = 50;

function sanitizeDocId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  return cleaned.length > 0 ? cleaned : `doc-${Date.now()}`;
}

function sanitizeAuthorLabel(displayName?: string | null): string | undefined {
  if (!displayName) return undefined;
  const trimmed = displayName.trim().slice(0, 100);
  // Avoid leaking email addresses into the public citizen_reports collection.
  if (!trimmed || trimmed.includes('@')) return undefined;
  return trimmed;
}

// =============================================================================
// 1. Public Cross-Device Citizen Reports (`citizen_reports`)
// =============================================================================

export function subscribeCitizenReports(
  onData: (reports: CitizenReport[], authorNames: Record<string, string>) => void,
  onStatus?: (state: CloudSyncState) => void,
): Unsubscribe {
  if (!isFirebaseConfigured || !db) {
    onStatus?.('local');
    return () => {};
  }

  const colPath = 'citizen_reports';
  const q = query(
    collection(db, colPath),
    orderBy('createdAt', 'desc'),
    limit(MAX_SHARED_REPORTS),
  );

  onStatus?.('connecting');
  return onSnapshot(
    q,
    (snapshot) => {
      const valid: CitizenReport[] = [];
      const authorNames: Record<string, string> = {};
      snapshot.forEach((docSnap) => {
        const raw = docSnap.data();
        const candidate: unknown = {
          id: typeof raw.id === 'string' ? raw.id : docSnap.id,
          zoneId: raw.zoneId,
          category: raw.category,
          severity: raw.severity,
          note: typeof raw.note === 'string' ? raw.note : '',
          uid: typeof raw.uid === 'string' ? raw.uid : undefined,
          createdAt: raw.createdAt,
          provenance: raw.provenance,
        };
        if (isValidCitizenReportRecord(candidate)) {
          valid.push(candidate);
          if (typeof raw.authorName === 'string' && raw.authorName.trim().length > 0) {
            authorNames[candidate.id] = raw.authorName.trim().slice(0, 100);
          }
        }
      });
      onData(valid, authorNames);
      onStatus?.(snapshot.metadata.fromCache && !navigator.onLine ? 'offline' : 'synced');
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, colPath, false);
      onStatus?.('offline');
    },
  );
}

export async function pushCitizenReportToCloud(
  report: CitizenReport,
  authorDisplayName?: string | null,
): Promise<boolean> {
  const uid = auth?.currentUser?.uid;
  if (!isFirebaseConfigured || !db || !uid) return false;
  const docId = sanitizeDocId(report.id);
  const path = `citizen_reports/${docId}`;
  const safeAuthor = sanitizeAuthorLabel(authorDisplayName);
  const payload: Record<string, unknown> = {
    id: docId,
    uid,
    zoneId: report.zoneId.slice(0, 80),
    category: report.category,
    severity: report.severity,
    note: report.note.slice(0, 500),
    createdAt: report.createdAt,
    provenance: 'USER_ENTERED',
  };
  if (safeAuthor) {
    payload.authorName = safeAuthor;
  }

  try {
    await setDoc(doc(db, 'citizen_reports', docId), payload);
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path, false);
    return false;
  }
}

export async function deleteCitizenReportFromCloud(reportId: string): Promise<boolean> {
  const uid = auth?.currentUser?.uid;
  if (!isFirebaseConfigured || !db || !uid) return false;
  const docId = sanitizeDocId(reportId);
  const path = `citizen_reports/${docId}`;
  try {
    await deleteDoc(doc(db, 'citizen_reports', docId));
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path, false);
    return false;
  }
}

// =============================================================================
// 2. Private Neighbourhood Water Diary (`users/{uid}/water_diary`)
// =============================================================================

export function subscribeUserWaterDiary(
  uid: string,
  onData: (entries: WaterDiaryEntry[]) => void,
  onError?: () => void,
): Unsubscribe {
  if (!isFirebaseConfigured || !db || !uid) return () => {};
  const colPath = `users/${uid}/water_diary`;
  const q = query(collection(db, colPath), orderBy('date', 'desc'), limit(MAX_DIARY_DOCS));

  return onSnapshot(
    q,
    (snapshot) => {
      const valid: WaterDiaryEntry[] = [];
      snapshot.forEach((docSnap) => {
        const raw = docSnap.data();
        const candidate: unknown = {
          id: typeof raw.id === 'string' ? raw.id : docSnap.id,
          date: raw.date,
          zoneId: raw.zoneId,
          supplyReceived: raw.supplyReceived,
          arrivalTime: raw.arrivalTime ?? null,
          durationMinutes: raw.durationMinutes,
          pressure: raw.pressure,
          visualNote: raw.visualNote,
          note: typeof raw.note === 'string' ? raw.note : '',
          uid: typeof raw.uid === 'string' ? raw.uid : uid,
          createdAt: raw.createdAt,
          provenance: raw.provenance,
        };
        if (isValidWaterDiaryEntry(candidate)) {
          valid.push(candidate);
        }
      });
      valid.sort((a, b) => {
        if (a.date !== b.date) return a.date < b.date ? 1 : -1;
        return Date.parse(b.createdAt) - Date.parse(a.createdAt);
      });
      onData(valid);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, colPath, false);
      onError?.();
    },
  );
}

export async function pushWaterDiaryEntryToCloud(
  uid: string,
  entry: WaterDiaryEntry,
): Promise<boolean> {
  if (!isFirebaseConfigured || !db || !uid) return false;
  const docId = sanitizeDocId(entry.id);
  const path = `users/${uid}/water_diary/${docId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'water_diary', docId), {
      id: docId,
      uid,
      date: entry.date,
      zoneId: entry.zoneId.slice(0, 80),
      supplyReceived: entry.supplyReceived,
      arrivalTime: entry.arrivalTime ? entry.arrivalTime.slice(0, 10) : null,
      durationMinutes: Math.max(0, Math.min(1440, Math.round(entry.durationMinutes))),
      pressure: entry.pressure,
      visualNote: entry.visualNote,
      note: entry.note.slice(0, 400),
      createdAt: entry.createdAt,
      provenance: 'USER_ENTERED',
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path, false);
    return false;
  }
}

export async function deleteWaterDiaryEntryFromCloud(
  uid: string,
  entryId: string,
): Promise<boolean> {
  if (!isFirebaseConfigured || !db || !uid) return false;
  const docId = sanitizeDocId(entryId);
  const path = `users/${uid}/water_diary/${docId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'water_diary', docId));
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path, false);
    return false;
  }
}

// =============================================================================
// 3. Private User Profile & Emergency Card (`users/{uid}`)
// =============================================================================

export function subscribeUserProfile(
  uid: string,
  onData: (profile: CloudUserProfile | null) => void,
): Unsubscribe {
  if (!isFirebaseConfigured || !db || !uid) return () => {};
  const path = `users/${uid}`;
  return onSnapshot(
    doc(db, 'users', uid),
    (snapshot) => {
      if (!snapshot.exists()) {
        onData(null);
        return;
      }
      const raw = snapshot.data();
      const profile: CloudUserProfile = {
        updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
      };
      if (raw.pinnedZoneId === null || typeof raw.pinnedZoneId === 'string') {
        profile.pinnedZoneId = raw.pinnedZoneId;
      }
      if (raw.theme === 'light' || raw.theme === 'dark' || raw.theme === 'system') {
        profile.theme = raw.theme;
      }
      if (raw.language === 'en' || raw.language === 'hi') {
        profile.language = raw.language;
      }
      if (raw.emergencyContacts && typeof raw.emergencyContacts === 'object') {
        const ec = raw.emergencyContacts as Record<string, unknown>;
        profile.emergencyContacts = {
          wardOffice: typeof ec.wardOffice === 'string' ? ec.wardOffice.slice(0, 140) : '',
          familyContact: typeof ec.familyContact === 'string' ? ec.familyContact.slice(0, 140) : '',
          notes: typeof ec.notes === 'string' ? ec.notes.slice(0, 300) : '',
          provenance: 'USER_ENTERED',
        };
      }
      onData(profile);
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path, false);
    },
  );
}

export async function saveUserProfileToCloud(
  uid: string,
  profile: Omit<CloudUserProfile, 'updatedAt'>,
): Promise<boolean> {
  if (!isFirebaseConfigured || !db || !uid) return false;
  const path = `users/${uid}`;
  const payload: Record<string, unknown> = {
    updatedAt: new Date().toISOString(),
  };
  if (profile.pinnedZoneId !== undefined) {
    payload.pinnedZoneId = profile.pinnedZoneId ? profile.pinnedZoneId.slice(0, 80) : null;
  }
  if (profile.theme !== undefined) {
    payload.theme = profile.theme;
  }
  if (profile.language !== undefined) {
    payload.language = profile.language;
  }
  if (profile.emergencyContacts !== undefined) {
    payload.emergencyContacts = {
      wardOffice: profile.emergencyContacts.wardOffice.slice(0, 140),
      familyContact: profile.emergencyContacts.familyContact.slice(0, 140),
      notes: profile.emergencyContacts.notes.slice(0, 300),
      provenance: 'USER_ENTERED',
    };
  }
  try {
    await setDoc(doc(db, 'users', uid), payload, { merge: true });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path, false);
    return false;
  }
}

// =============================================================================
// 4. Private Saved Admin Scenarios (`users/{uid}/saved_scenarios`)
// =============================================================================

export function subscribeSavedScenarios(
  uid: string,
  onData: (scenarios: SavedCloudScenario[]) => void,
): Unsubscribe {
  if (!isFirebaseConfigured || !db || !uid) return () => {};
  const colPath = `users/${uid}/saved_scenarios`;
  const q = query(collection(db, colPath), orderBy('updatedAt', 'desc'), limit(MAX_SCENARIOS));

  return onSnapshot(
    q,
    (snapshot) => {
      const list: SavedCloudScenario[] = [];
      snapshot.forEach((docSnap) => {
        const raw = docSnap.data();
        if (
          typeof raw.name === 'string' &&
          (raw.kind === 'simulator' || raw.kind === 'allocation') &&
          raw.scenario &&
          typeof raw.scenario === 'object'
        ) {
          list.push({
            id: typeof raw.id === 'string' ? raw.id : docSnap.id,
            uid,
            name: raw.name.slice(0, 100),
            kind: raw.kind,
            scenario: raw.scenario as SimulationScenario,
            allocationParams:
              raw.allocationParams && typeof raw.allocationParams === 'object'
                ? (raw.allocationParams as SavedScenarioAllocationSnapshot)
                : undefined,
            repairHoursOverride:
              typeof raw.repairHoursOverride === 'number' ? raw.repairHoursOverride : undefined,
            createdAt:
              typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
            updatedAt:
              typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
            provenance: raw.provenance === 'MODEL_OUTPUT' ? 'MODEL_OUTPUT' : 'USER_ENTERED',
          });
        }
      });
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, colPath, false);
    },
  );
}

export async function pushSavedScenarioToCloud(
  uid: string,
  item: SavedCloudScenario,
): Promise<boolean> {
  if (!isFirebaseConfigured || !db || !uid) return false;
  const docId = sanitizeDocId(item.id);
  const path = `users/${uid}/saved_scenarios/${docId}`;
  const payload: Record<string, unknown> = {
    id: docId,
    uid,
    name: item.name.trim().slice(0, 100),
    kind: item.kind,
    scenario: item.scenario,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    provenance: item.provenance,
  };
  if (item.allocationParams) {
    payload.allocationParams = item.allocationParams;
  }
  if (
    typeof item.repairHoursOverride === 'number' &&
    Number.isFinite(item.repairHoursOverride)
  ) {
    payload.repairHoursOverride = Math.min(72, Math.max(1, Math.round(item.repairHoursOverride)));
  }

  try {
    await setDoc(doc(db, 'users', uid, 'saved_scenarios', docId), payload);
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path, false);
    return false;
  }
}

export async function deleteSavedScenarioFromCloud(
  uid: string,
  scenarioId: string,
): Promise<boolean> {
  if (!isFirebaseConfigured || !db || !uid) return false;
  const docId = sanitizeDocId(scenarioId);
  const path = `users/${uid}/saved_scenarios/${docId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'saved_scenarios', docId));
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path, false);
    return false;
  }
}

/**
 * Merges real-time cloud citizen reports with any unsynced local-device reports,
 * deduplicating by `id` (cloud version wins when present) and ordering newest-first.
 */
export function mergeCitizenReports(
  cloudReports: readonly CitizenReport[],
  localReports: readonly CitizenReport[],
): CitizenReport[] {
  const byId = new Map<string, CitizenReport>();
  for (const local of localReports) {
    byId.set(local.id, local);
  }
  for (const cloud of cloudReports) {
    byId.set(cloud.id, cloud);
  }
  return Array.from(byId.values()).sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
  );
}
