export type Provenance =
  | 'VERIFIED_PUBLIC'
  | 'PUBLIC_OLD'
  | 'USER_ENTERED'
  | 'SYNTHETIC'
  | 'MODEL_OUTPUT';

export interface LocalizedText {
  en: string;
  hi: string;
}

export type CoordAccuracy = 'exact' | 'approximate' | 'unknown';

export type SupplyStatus =
  | 'reported'
  | 'unconfirmed'
  | 'restored'
  | 'no_recent_report';

export interface Plant {
  id: string;
  name: LocalizedText;
  capacityMld: number;
  lat: number | null;
  lng: number | null;
  provenance: Provenance;
}

export interface Tank {
  id: string;
  name: LocalizedText;
  plantId: string | null;
  syntheticCapacityMl: number;
  lat: number | null;
  lng: number | null;
  coordAccuracy: CoordAccuracy;
  provenance: Provenance;
}

export interface Zone {
  id: string;
  name: LocalizedText;
  tankId: string;
  estimatedPopulation: number;
  vulnerability: number;
  essentialService: number;
  lat: number | null;
  lng: number | null;
  provenance: Provenance;
}

export interface Edge {
  from: string;
  to: string;
  provenance: Provenance;
}

export interface IncidentSource {
  name: string;
  url: string;
  publishedAt: string;
}

export interface Incident {
  id: string;
  title: LocalizedText;
  summary: LocalizedText;
  cause: string;
  affectedPlantIds: string[];
  affectedTankIds: string[];
  startedAt: string;
  lastReportedAt: string;
  expectedRestoreAt: string | null;
  restoredAt: string | null;
  sources: IncidentSource[];
  provenance: Provenance;
}

export interface Tanker {
  id: string;
  capacityL: number;
  depotLat: number | null;
  depotLng: number | null;
  provenance: Provenance;
}

export interface MetaInfo {
  lastSuccessfulRefresh: string;
  lastAttemptedRefresh?: string;
  feedStatus?: 'ok' | 'partial' | 'failed' | 'dry_run';
  feedDetails?: string;
}

export interface DatasetBundle {
  plants: Plant[];
  tanks: Tank[];
  zones: Zone[];
  edges: Edge[];
  incidents: Incident[];
  tankers: Tanker[];
  meta: MetaInfo;
}
