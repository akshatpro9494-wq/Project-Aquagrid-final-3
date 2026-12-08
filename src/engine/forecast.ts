import type {
  DatasetBundle,
  Incident,
  LocalizedText,
  SupplyStatus,
} from '../data/types';
import { deriveStatus } from './status';

export const STALE_REFRESH_THRESHOLD_HOURS = 36;
const HOUR_MS = 60 * 60 * 1000;

export type DisruptionRiskLevel = 'low' | 'moderate' | 'elevated' | 'high';
export type ConfidenceBand = 'high' | 'medium' | 'low';

export type UncertaintyReasonKey =
  | 'stale_dataset_refresh'
  | 'no_recent_incident_report'
  | 'unconfirmed_restoration'
  | 'missing_restoration_eta'
  | 'missing_coordinates'
  | 'approximate_coordinates'
  | 'unmapped_upstream_plant'
  | 'synthetic_demand_or_capacity'
  | 'no_live_telemetry';

export interface UncertaintyReason {
  key: UncertaintyReasonKey;
  message: LocalizedText;
}

export interface ProvenanceMix {
  verifiedInputCount: number;
  syntheticInputCount: number;
  publicOldInputCount: number;
  userEnteredInputCount: number;
  syntheticRatio: number;
}

export interface NodeForecast {
  id: string;
  nodeType: 'tank' | 'zone';
  name: LocalizedText;
  tankId: string;
  plantId: string | null;
  currentStatus: SupplyStatus;
  riskLevel: DisruptionRiskLevel;
  /** Numeric `0..100` modeled disruption risk score. */
  riskScore: number;
  confidenceBand: ConfidenceBand;
  /** Numeric `0..100` modeled confidence indicator. */
  confidenceScore: number;
  historicalIncidentCount: number;
  latestIncidentId: string | null;
  lastReportedAt: string | null;
  hoursSinceLastReport: number | null;
  hoursSinceDataRefresh: number | null;
  isDatasetStale: boolean;
  provenanceMix: ProvenanceMix;
  uncertaintyReasons: UncertaintyReason[];
  uncertaintyReasonKeys: UncertaintyReasonKey[];
  /** Explicit reminder: never implies confirmed supply or safe drinking water. */
  disclaimer: LocalizedText;
  provenance: 'MODEL_OUTPUT';
}

export interface ForecastReport {
  evaluatedAt: string;
  lastSuccessfulRefresh: string;
  hoursSinceDataRefresh: number | null;
  isDatasetStale: boolean;
  tanks: NodeForecast[];
  zones: NodeForecast[];
  tankById: Record<string, NodeForecast>;
  zoneById: Record<string, NodeForecast>;
  riskCounts: Record<DisruptionRiskLevel, number>;
  confidenceCounts: Record<ConfidenceBand, number>;
  disclaimer: LocalizedText;
  provenance: 'MODEL_OUTPUT';
}

const UNCERTAINTY_MESSAGES: Record<UncertaintyReasonKey, LocalizedText> = {
  stale_dataset_refresh: {
    en: 'Seed dataset refresh timestamp is more than 36 hours old relative to evaluation time.',
    hi: 'मूल्यांकन समय की तुलना में डेटासेट अपडेट 36 घंटे से अधिक पुराना है।',
  },
  no_recent_incident_report: {
    en: 'No verified disruption report in the last 72 hours. Absence of a report does not confirm normal supply.',
    hi: 'पिछले 72 घंटों में कोई सत्यापित बाधा रिपोर्ट नहीं है। रिपोर्ट न होने का अर्थ सामान्य आपूर्ति की पुष्टि नहीं है।',
  },
  unconfirmed_restoration: {
    en: 'Scheduled restoration time has passed without verified confirmation.',
    hi: 'निर्धारित बहाली समय सत्यापित पुष्टि के बिना बीत चुका है।',
  },
  missing_restoration_eta: {
    en: 'The latest public incident report does not provide an expected restoration time.',
    hi: 'नवीनतम सार्वजनिक रिपोर्ट में बहाली का अपेक्षित समय नहीं दिया गया है।',
  },
  missing_coordinates: {
    en: 'Exact geographic coordinates are missing (`lat/lng` unresolved).',
    hi: 'सटीक भौगोलिक निर्देशांक उपलब्ध नहीं हैं।',
  },
  approximate_coordinates: {
    en: 'Location uses approximate geocoded coordinates.',
    hi: 'स्थान अनुमानित जियोकोडेड निर्देशांकों पर आधारित है।',
  },
  unmapped_upstream_plant: {
    en: 'Upstream treatment plant connection is unmapped (`plantId: null`).',
    hi: 'अपस्ट्रीम जल संयंत्र संबंध मैप नहीं किया गया है।',
  },
  synthetic_demand_or_capacity: {
    en: 'Structural capacities, population estimates, or priority weights include SYNTHETIC placeholders.',
    hi: 'टंकी क्षमता, जनसंख्या अनुमान या प्राथमिकता भार में SYNTHETIC मान शामिल हैं।',
  },
  no_live_telemetry: {
    en: 'No live SCADA or municipal pressure telemetry is connected; assessment relies on public reports.',
    hi: 'कोई लाइव SCADA या नगर निगम प्रेशर सेंसर नहीं जुड़ा है; आकलन सार्वजनिक रिपोर्टों पर आधारित है।',
  },
};

const GLOBAL_DISCLAIMER: LocalizedText = {
  en: 'Modeled risk & uncertainty indicator derived from public reports and synthetic planning inputs. Does not confirm active tap supply or certify drinking-water safety.',
  hi: 'यह सार्वजनिक रिपोर्टों और कृत्रिम योजना डेटा से बना अनुमानित जोखिम व अनिश्चितता संकेतक है। यह नल आपूर्ति की पुष्टि नहीं करता और न ही पानी के पीने योग्य होने का प्रमाण देता है।',
};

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

function sortIncidentsDesc(incidents: readonly Incident[]): Incident[] {
  return incidents.slice().sort((a, b) => {
    const repDiff = Date.parse(b.lastReportedAt) - Date.parse(a.lastReportedAt);
    if (Number.isFinite(repDiff) && repDiff !== 0) return repDiff;
    const startDiff = Date.parse(b.startedAt) - Date.parse(a.startedAt);
    if (Number.isFinite(startDiff) && startDiff !== 0) return startDiff;
    return compareAscii(a.id, b.id);
  });
}

function toRiskLevel(score: number): DisruptionRiskLevel {
  if (score >= 70) return 'high';
  if (score >= 45) return 'elevated';
  if (score >= 25) return 'moderate';
  return 'low';
}

function toConfidenceBand(score: number): ConfidenceBand {
  if (score >= 70) return 'high';
  if (score >= 40) return 'medium';
  return 'low';
}

/**
 * Helper checking whether `meta.lastSuccessfulRefresh` is older than 36 hours at `now`.
 */
export function computeDataFreshness(
  lastSuccessfulRefresh: string,
  now: Date | number | string,
): { hoursSinceRefresh: number | null; isStale: boolean } {
  const nowMs = toEpochMs(now);
  const refreshMs = toEpochMs(lastSuccessfulRefresh);
  if (!Number.isFinite(nowMs) || !Number.isFinite(refreshMs)) {
    return { hoursSinceRefresh: null, isStale: true };
  }
  const hours = roundTo(Math.max(0, (nowMs - refreshMs) / HOUR_MS), 2);
  return {
    hoursSinceRefresh: hours,
    isStale: hours > STALE_REFRESH_THRESHOLD_HOURS,
  };
}

/**
 * Compute confidence-labelled disruption risk forecasts and explicit uncertainty inspectors
 * for every tank and zone. Pure & deterministic for a given `now`.
 */
export function computeForecast(
  data: DatasetBundle,
  now: Date | number | string,
): ForecastReport {
  const rawNowMs = toEpochMs(now);
  const nowMs = Number.isFinite(rawNowMs) ? rawNowMs : 0;
  const evaluatedAt = new Date(nowMs).toISOString();

  const { hoursSinceRefresh, isStale } = computeDataFreshness(
    data.meta.lastSuccessfulRefresh,
    nowMs,
  );

  const plantById = new Map(data.plants.map((p) => [p.id, p]));
  const plantIncidentCount = new Map<string, number>();
  for (const p of data.plants) {
    plantIncidentCount.set(
      p.id,
      data.incidents.filter((i) => i.affectedPlantIds.includes(p.id)).length,
    );
  }

  const countProvenances = (items: readonly string[]): ProvenanceMix => {
    let verified = 0;
    let synthetic = 0;
    let publicOld = 0;
    let userEntered = 0;
    for (const p of items) {
      if (p === 'VERIFIED_PUBLIC') verified += 1;
      else if (p === 'SYNTHETIC') synthetic += 1;
      else if (p === 'PUBLIC_OLD') publicOld += 1;
      else if (p === 'USER_ENTERED') userEntered += 1;
    }
    const total = verified + synthetic + publicOld + userEntered;
    return {
      verifiedInputCount: verified,
      syntheticInputCount: synthetic,
      publicOldInputCount: publicOld,
      userEnteredInputCount: userEntered,
      syntheticRatio: total > 0 ? roundTo(synthetic / total, 4) : 0,
    };
  };

  const buildForecastNode = (params: {
    id: string;
    nodeType: 'tank' | 'zone';
    name: LocalizedText;
    tankId: string;
    plantId: string | null;
    lat: number | null;
    lng: number | null;
    coordAccuracy: 'exact' | 'approximate' | 'unknown';
    inputProvenances: string[];
  }): NodeForecast => {
    const tankIncidents = sortIncidentsDesc(
      data.incidents.filter((i) => i.affectedTankIds.includes(params.tankId)),
    );
    const latestIncident = tankIncidents[0] ?? null;
    const currentStatus = deriveStatus(latestIncident, nowMs);

    const hoursSinceLastReport =
      latestIncident && Number.isFinite(toEpochMs(latestIncident.lastReportedAt))
        ? roundTo(Math.max(0, (nowMs - toEpochMs(latestIncident.lastReportedAt)) / HOUR_MS), 2)
        : null;

    const allProvenances = params.inputProvenances.slice();
    for (const inc of tankIncidents) {
      allProvenances.push(inc.provenance);
    }
    const provenanceMix = countProvenances(allProvenances);

    // Risk score (0..100)
    let riskScore = 0;
    switch (currentStatus) {
      case 'unconfirmed':
        riskScore += 52;
        break;
      case 'reported':
        riskScore += 48;
        break;
      case 'no_recent_report':
        riskScore += 10;
        break;
      case 'restored':
        riskScore += 5;
        break;
    }

    riskScore += Math.min(28, tankIncidents.length * 8);

    const upCount = params.plantId ? (plantIncidentCount.get(params.plantId) ?? 0) : 0;
    riskScore += Math.min(12, upCount * 3);

    if (
      latestIncident &&
      (currentStatus === 'reported' || currentStatus === 'unconfirmed') &&
      latestIncident.expectedRestoreAt === null
    ) {
      riskScore += 8;
    }

    const clampedRiskScore = Math.round(Math.min(100, Math.max(0, riskScore)));

    // Uncertainty reasons & confidence score (0..100)
    const reasonKeys: UncertaintyReasonKey[] = ['no_live_telemetry'];
    let confidenceScore = 85; // Baseline cap below 100 because no live SCADA telemetry is attached.

    if (isStale) {
      reasonKeys.push('stale_dataset_refresh');
      confidenceScore -= 25;
    }

    if (currentStatus === 'no_recent_report') {
      reasonKeys.push('no_recent_incident_report');
      confidenceScore -= 28;
    } else if (currentStatus === 'unconfirmed') {
      reasonKeys.push('unconfirmed_restoration');
      confidenceScore -= 20;
    }

    if (
      latestIncident &&
      (currentStatus === 'reported' || currentStatus === 'unconfirmed') &&
      latestIncident.expectedRestoreAt === null
    ) {
      reasonKeys.push('missing_restoration_eta');
      confidenceScore -= 10;
    }

    if (params.lat === null || params.lng === null) {
      reasonKeys.push('missing_coordinates');
      confidenceScore -= 8;
    } else if (params.coordAccuracy === 'approximate') {
      reasonKeys.push('approximate_coordinates');
      confidenceScore -= 4;
    }

    if (params.plantId === null) {
      reasonKeys.push('unmapped_upstream_plant');
      confidenceScore -= 10;
    }

    if (provenanceMix.syntheticInputCount > 0) {
      reasonKeys.push('synthetic_demand_or_capacity');
      confidenceScore -= Math.round(provenanceMix.syntheticRatio * 18);
    }

    const clampedConfidence = Math.round(Math.min(100, Math.max(5, confidenceScore)));
    const uniqueReasons = Array.from(new Set(reasonKeys));

    return {
      id: params.id,
      nodeType: params.nodeType,
      name: params.name,
      tankId: params.tankId,
      plantId: params.plantId,
      currentStatus,
      riskLevel: toRiskLevel(clampedRiskScore),
      riskScore: clampedRiskScore,
      confidenceBand: toConfidenceBand(clampedConfidence),
      confidenceScore: clampedConfidence,
      historicalIncidentCount: tankIncidents.length,
      latestIncidentId: latestIncident?.id ?? null,
      lastReportedAt: latestIncident?.lastReportedAt ?? null,
      hoursSinceLastReport,
      hoursSinceDataRefresh: hoursSinceRefresh,
      isDatasetStale: isStale,
      provenanceMix,
      uncertaintyReasonKeys: uniqueReasons,
      uncertaintyReasons: uniqueReasons.map((key) => ({
        key,
        message: UNCERTAINTY_MESSAGES[key],
      })),
      disclaimer: GLOBAL_DISCLAIMER,
      provenance: 'MODEL_OUTPUT',
    };
  };

  const tanks: NodeForecast[] = [];
  const tankById: Record<string, NodeForecast> = {};

  const sortedTanks = data.tanks.slice().sort((a, b) => compareAscii(a.id, b.id));
  for (const tank of sortedTanks) {
    const provs: string[] = [tank.provenance];
    if (tank.plantId) {
      const plant = plantById.get(tank.plantId);
      if (plant) provs.push(plant.provenance);
    }
    const forecast = buildForecastNode({
      id: tank.id,
      nodeType: 'tank',
      name: tank.name,
      tankId: tank.id,
      plantId: tank.plantId,
      lat: tank.lat,
      lng: tank.lng,
      coordAccuracy: tank.coordAccuracy,
      inputProvenances: provs,
    });
    tanks.push(forecast);
    tankById[tank.id] = forecast;
  }

  const tankMap = new Map(data.tanks.map((t) => [t.id, t]));
  const zones: NodeForecast[] = [];
  const zoneById: Record<string, NodeForecast> = {};

  const sortedZones = data.zones.slice().sort((a, b) => compareAscii(a.id, b.id));
  for (const zone of sortedZones) {
    const parentTank = tankMap.get(zone.tankId);
    const provs: string[] = [zone.provenance];
    if (parentTank) {
      provs.push(parentTank.provenance);
      if (parentTank.plantId) {
        const plant = plantById.get(parentTank.plantId);
        if (plant) provs.push(plant.provenance);
      }
    }
    const forecast = buildForecastNode({
      id: zone.id,
      nodeType: 'zone',
      name: zone.name,
      tankId: zone.tankId,
      plantId: parentTank?.plantId ?? null,
      lat: zone.lat,
      lng: zone.lng,
      coordAccuracy: parentTank?.coordAccuracy ?? 'unknown',
      inputProvenances: provs,
    });
    zones.push(forecast);
    zoneById[zone.id] = forecast;
  }

  const riskCounts: Record<DisruptionRiskLevel, number> = {
    low: 0,
    moderate: 0,
    elevated: 0,
    high: 0,
  };
  const confidenceCounts: Record<ConfidenceBand, number> = {
    high: 0,
    medium: 0,
    low: 0,
  };

  for (const z of zones) {
    riskCounts[z.riskLevel] += 1;
    confidenceCounts[z.confidenceBand] += 1;
  }

  return {
    evaluatedAt,
    lastSuccessfulRefresh: data.meta.lastSuccessfulRefresh,
    hoursSinceDataRefresh: hoursSinceRefresh,
    isDatasetStale: isStale,
    tanks,
    zones,
    tankById,
    zoneById,
    riskCounts,
    confidenceCounts,
    disclaimer: GLOBAL_DISCLAIMER,
    provenance: 'MODEL_OUTPUT',
  };
}
