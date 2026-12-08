import type {
  DatasetBundle,
  Incident,
  LocalizedText,
  Provenance,
  SupplyStatus,
} from '../data/types';
import { buildDependencyGraph } from './cascade';
import { deriveStatus } from './status';

export type HeatmapIntensityTier = 'low' | 'moderate' | 'high' | 'critical';

export type ResilienceFactorKey =
  | 'historical_failure_frequency'
  | 'recent_disruption'
  | 'single_point_of_failure'
  | 'unmapped_upstream_source'
  | 'active_or_unconfirmed_status'
  | 'zone_vulnerability_exposure';

export interface ResilienceFactor {
  key: ResilienceFactorKey;
  penaltyPoints: number;
  detail: LocalizedText;
  sourceProvenance: Provenance;
  provenance: 'MODEL_OUTPUT';
}

export interface NodeResilienceScore {
  id: string;
  nodeType: 'tank' | 'zone';
  name: LocalizedText;
  tankId: string;
  plantId: string | null;
  /** Normalized `0..100` score where higher indicates stronger modeled resilience. */
  score: number;
  failureCount: number;
  upstreamPlantIncidentCount: number;
  incomingPlantCount: number;
  isSinglePointOfFailure: boolean;
  lastAffectedAt: string | null;
  daysSinceLastIncident: number | null;
  currentStatus: SupplyStatus;
  heatmapTier: HeatmapIntensityTier;
  incidentIds: string[];
  factors: ResilienceFactor[];
  provenance: 'MODEL_OUTPUT';
}

export interface ResilienceSummary {
  tankCount: number;
  zoneCount: number;
  averageTankScore: number;
  averageZoneScore: number;
  tierCounts: Record<HeatmapIntensityTier, number>;
  mostAffectedTankId: string | null;
  maxFailureCount: number;
  provenance: 'MODEL_OUTPUT';
}

export interface ResilienceReport {
  evaluatedAt: string;
  tanks: NodeResilienceScore[];
  zones: NodeResilienceScore[];
  tankById: Record<string, NodeResilienceScore>;
  zoneById: Record<string, NodeResilienceScore>;
  summary: ResilienceSummary;
  provenance: 'MODEL_OUTPUT';
}

const DAY_MS = 24 * 60 * 60 * 1000;

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function toEpochMs(value: Date | number | string): number {
  if (typeof value === 'number') return value;
  if (value instanceof Date) return value.getTime();
  return Date.parse(value);
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function scoreToTier(score: number): HeatmapIntensityTier {
  if (score < 35) return 'critical';
  if (score < 55) return 'high';
  if (score < 75) return 'moderate';
  return 'low';
}

function sortIncidentsDesc(incidents: readonly Incident[]): Incident[] {
  return incidents.slice().sort((a, b) => {
    const repDiff = Date.parse(b.lastReportedAt) - Date.parse(a.lastReportedAt);
    if (Number.isFinite(repDiff) && repDiff !== 0) return repDiff;
    const startDiff = Date.parse(b.startedAt) - Date.parse(a.startedAt);
    if (Number.isFinite(startDiff) && startDiff !== 0) return startDiff;
    return compareAscii(a.id, b.id);
  });
}

/**
 * Compute deterministic `0–100` resilience scores and repeated-failure heatmap tiers
 * for every tank and zone based on historical incidents, recency, and upstream SPOF exposure.
 */
export function computeResilienceScores(
  data: DatasetBundle,
  now: Date | number | string,
): ResilienceReport {
  const rawNowMs = toEpochMs(now);
  const nowMs = Number.isFinite(rawNowMs) ? rawNowMs : 0;
  const evaluatedAt = new Date(nowMs).toISOString();
  const graph = buildDependencyGraph(data);

  const plantIncidentCounts = new Map<string, number>();
  for (const plant of data.plants) {
    const count = data.incidents.filter((inc) =>
      inc.affectedPlantIds.includes(plant.id),
    ).length;
    plantIncidentCounts.set(plant.id, count);
  }

  const tankScores: NodeResilienceScore[] = [];
  const tankById: Record<string, NodeResilienceScore> = {};

  const sortedTanks = data.tanks.slice().sort((a, b) => compareAscii(a.id, b.id));
  for (const tank of sortedTanks) {
    const tankIncidents = sortIncidentsDesc(
      data.incidents.filter((inc) => inc.affectedTankIds.includes(tank.id)),
    );
    const failureCount = tankIncidents.length;
    const latestIncident = tankIncidents[0] ?? null;
    const currentStatus = deriveStatus(latestIncident, nowMs);

    const incomingPlants = (graph.incoming.get(tank.id) ?? []).filter(
      (e) => e.fromType === 'plant',
    );
    const incomingPlantCount = incomingPlants.length;
    const isSinglePointOfFailure = incomingPlantCount === 1;

    const upstreamPlantIncidentCount = incomingPlants.reduce(
      (sum, edge) => sum + (plantIncidentCounts.get(edge.from) ?? 0),
      0,
    );

    const factors: ResilienceFactor[] = [];

    // 1. Historical repeat frequency penalty (max 40 pts)
    if (failureCount > 0) {
      const freqPenalty = Math.min(40, failureCount * 11);
      factors.push({
        key: 'historical_failure_frequency',
        penaltyPoints: roundTo(freqPenalty, 2),
        detail: {
          en: `${failureCount} documented disruption${failureCount === 1 ? '' : 's'} linked to ${tank.name.en} tank.`,
          hi: `${tank.name.hi} टंकी से जुड़ी ${failureCount} दर्ज बाधा${failureCount === 1 ? '' : 'एं'}।`,
        },
        sourceProvenance: latestIncident?.provenance ?? 'VERIFIED_PUBLIC',
        provenance: 'MODEL_OUTPUT',
      });
    }

    // 2. Recency decay penalty (max 25 pts, smooth exponential decay with 45-day half-scale)
    let lastAffectedAt: string | null = null;
    let daysSinceLastIncident: number | null = null;
    if (latestIncident) {
      lastAffectedAt = latestIncident.lastReportedAt;
      const lastMs = toEpochMs(latestIncident.lastReportedAt);
      if (Number.isFinite(lastMs)) {
        const diffDays = Math.max(0, (nowMs - lastMs) / DAY_MS);
        daysSinceLastIncident = roundTo(diffDays, 2);
        const recencyPenalty = roundTo(25 * Math.exp(-diffDays / 45), 2);
        if (recencyPenalty > 0) {
          factors.push({
            key: 'recent_disruption',
            penaltyPoints: recencyPenalty,
            detail: {
              en: `Last reported disruption was ${Math.round(diffDays)} day(s) before evaluation time.`,
              hi: `अंतिम दर्ज बाधा मूल्यांकन समय से ${Math.round(diffDays)} दिन पहले थी।`,
            },
            sourceProvenance: latestIncident.provenance,
            provenance: 'MODEL_OUTPUT',
          });
        }
      }
    }

    // 3. Upstream single-point-of-failure / unmapped source penalty (max 25 pts)
    if (isSinglePointOfFailure) {
      const plantId = incomingPlants[0].from;
      const plantName = graph.plants.get(plantId)?.name ?? { en: plantId, hi: plantId };
      const spofPenalty =
        upstreamPlantIncidentCount > 0
          ? Math.min(25, 8 + upstreamPlantIncidentCount * 3.5)
          : 8;
      factors.push({
        key: 'single_point_of_failure',
        penaltyPoints: roundTo(spofPenalty, 2),
        detail: {
          en: `Depends on a single upstream plant (${plantName.en}, ${upstreamPlantIncidentCount} recorded plant incident(s)).`,
          hi: `एक ही अपस्ट्रीम संयंत्र (${plantName.hi}, ${upstreamPlantIncidentCount} दर्ज संयंत्र घटनाएं) पर निर्भर।`,
        },
        sourceProvenance: 'SYNTHETIC',
        provenance: 'MODEL_OUTPUT',
      });
    } else if (incomingPlantCount === 0) {
      factors.push({
        key: 'unmapped_upstream_source',
        penaltyPoints: 10,
        detail: {
          en: 'No mapped upstream treatment plant link; redundancy cannot be verified.',
          hi: 'कोई अपस्ट्रीम जल संयंत्र लिंक मैप नहीं है; वैकल्पिक स्रोत की पुष्टि नहीं हो सकती।',
        },
        sourceProvenance: tank.provenance,
        provenance: 'MODEL_OUTPUT',
      });
    }

    // 4. Active / unconfirmed status penalty (max 12 pts)
    if (currentStatus === 'unconfirmed') {
      factors.push({
        key: 'active_or_unconfirmed_status',
        penaltyPoints: 12,
        detail: {
          en: 'Expected restoration window passed without verified confirmation.',
          hi: 'अपेक्षित बहाली समय-सीमा सत्यापित पुष्टि के बिना बीत चुकी है।',
        },
        sourceProvenance: latestIncident?.provenance ?? 'VERIFIED_PUBLIC',
        provenance: 'MODEL_OUTPUT',
      });
    } else if (currentStatus === 'reported') {
      factors.push({
        key: 'active_or_unconfirmed_status',
        penaltyPoints: 10,
        detail: {
          en: 'Disruption reported within the last 72 hours.',
          hi: 'पिछले 72 घंटों के भीतर बाधा दर्ज की गई है।',
        },
        sourceProvenance: latestIncident?.provenance ?? 'VERIFIED_PUBLIC',
        provenance: 'MODEL_OUTPUT',
      });
    }

    const totalPenalty = factors.reduce((sum, f) => sum + f.penaltyPoints, 0);
    const score = Math.round(Math.min(100, Math.max(0, 100 - totalPenalty)));

    const record: NodeResilienceScore = {
      id: tank.id,
      nodeType: 'tank',
      name: tank.name,
      tankId: tank.id,
      plantId: tank.plantId,
      score,
      failureCount,
      upstreamPlantIncidentCount,
      incomingPlantCount,
      isSinglePointOfFailure,
      lastAffectedAt,
      daysSinceLastIncident,
      currentStatus,
      heatmapTier: scoreToTier(score),
      incidentIds: tankIncidents.map((i) => i.id),
      factors,
      provenance: 'MODEL_OUTPUT',
    };

    tankScores.push(record);
    tankById[tank.id] = record;
  }

  // Zones inherit their parent tank's disruption factors plus a modest synthetic vulnerability sensitivity adjustment.
  const zoneScores: NodeResilienceScore[] = [];
  const zoneById: Record<string, NodeResilienceScore> = {};

  const sortedZones = data.zones.slice().sort((a, b) => compareAscii(a.id, b.id));
  for (const zone of sortedZones) {
    const parent = tankById[zone.tankId];
    const baseFactors = parent ? parent.factors.slice() : [];
    const vulnExcess = Math.max(0, zone.vulnerability - 1);
    const essExcess = Math.max(0, zone.essentialService - 1);
    const sensitivityPenalty = roundTo(
      Math.min(10, vulnExcess * 8 + essExcess * 4),
      2,
    );

    if (sensitivityPenalty > 0) {
      baseFactors.push({
        key: 'zone_vulnerability_exposure',
        penaltyPoints: sensitivityPenalty,
        detail: {
          en: `Elevated synthetic vulnerability (${zone.vulnerability}) / essential-service (${zone.essentialService}) sensitivity.`,
          hi: `उच्च कृत्रिम संवेदनशीलता (${zone.vulnerability}) / आवश्यक सेवा भार (${zone.essentialService})।`,
        },
        sourceProvenance: zone.provenance,
        provenance: 'MODEL_OUTPUT',
      });
    }

    const totalPenalty = baseFactors.reduce((sum, f) => sum + f.penaltyPoints, 0);
    const score = Math.round(Math.min(100, Math.max(0, 100 - totalPenalty)));

    const record: NodeResilienceScore = {
      id: zone.id,
      nodeType: 'zone',
      name: zone.name,
      tankId: zone.tankId,
      plantId: parent?.plantId ?? null,
      score,
      failureCount: parent?.failureCount ?? 0,
      upstreamPlantIncidentCount: parent?.upstreamPlantIncidentCount ?? 0,
      incomingPlantCount: parent?.incomingPlantCount ?? 0,
      isSinglePointOfFailure: parent?.isSinglePointOfFailure ?? false,
      lastAffectedAt: parent?.lastAffectedAt ?? null,
      daysSinceLastIncident: parent?.daysSinceLastIncident ?? null,
      currentStatus: parent?.currentStatus ?? 'no_recent_report',
      heatmapTier: scoreToTier(score),
      incidentIds: parent ? parent.incidentIds.slice() : [],
      factors: baseFactors,
      provenance: 'MODEL_OUTPUT',
    };

    zoneScores.push(record);
    zoneById[zone.id] = record;
  }

  const tierCounts: Record<HeatmapIntensityTier, number> = {
    low: 0,
    moderate: 0,
    high: 0,
    critical: 0,
  };
  for (const t of tankScores) {
    tierCounts[t.heatmapTier] += 1;
  }

  const mostAffected =
    tankScores
      .slice()
      .sort(
        (a, b) =>
          b.failureCount - a.failureCount ||
          a.score - b.score ||
          compareAscii(a.id, b.id),
      )[0] ?? null;

  const averageTankScore =
    tankScores.length > 0
      ? roundTo(tankScores.reduce((s, t) => s + t.score, 0) / tankScores.length, 2)
      : 0;
  const averageZoneScore =
    zoneScores.length > 0
      ? roundTo(zoneScores.reduce((s, z) => s + z.score, 0) / zoneScores.length, 2)
      : 0;

  return {
    evaluatedAt,
    tanks: tankScores,
    zones: zoneScores,
    tankById,
    zoneById,
    summary: {
      tankCount: tankScores.length,
      zoneCount: zoneScores.length,
      averageTankScore,
      averageZoneScore,
      tierCounts,
      mostAffectedTankId: mostAffected && mostAffected.failureCount > 0 ? mostAffected.id : null,
      maxFailureCount: mostAffected ? mostAffected.failureCount : 0,
      provenance: 'MODEL_OUTPUT',
    },
    provenance: 'MODEL_OUTPUT',
  };
}
