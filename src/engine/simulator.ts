import type {
  DatasetBundle,
  Incident,
  LocalizedText,
  SupplyStatus,
  Tanker,
} from '../data/types';
import {
  DEFAULT_TARGET_LITRES_PER_PERSON,
  allocateTankers,
  buildAllocationZoneInputs,
  type AllocationResult,
  type CoordinatesNullable,
} from './allocation';
import {
  buildDependencyGraph,
  runCascade,
  type CascadeResult,
  type NodeType,
} from './cascade';
import { auditFairness, type FairnessAuditResult } from './fairness';
import { deriveStatus } from './status';

export type SimulatedDisplayStatus = SupplyStatus | 'simulated';

export interface SimulationScenario {
  id?: string;
  label?: LocalizedText;
  /** Plant IDs toggled completely offline (`capacityFactor = 0`). */
  failedPlantIds: string[];
  /** Partial or full plant capacity factors (`0..1`). */
  plantCapacityFactors?: Record<string, number>;
  /** Optional partial capacity overrides expressed as `0..100` percentages. */
  plantCapacityPercent?: Record<string, number>;
  /** Tank IDs toggled completely offline (`capacityFactor = 0`). */
  failedTankIds: string[];
  /** Partial or full tank capacity factors (`0..1`). */
  tankCapacityFactors?: Record<string, number>;
  /** Canonical edge IDs (`"${from}->${to}"`) toggled cut. */
  cutEdgeIds: string[];
  /** Outage duration in hours (`>= 1`). */
  outageHours: number;
  /** Number of active tankers available (`>= 0`). */
  availableTankerCount: number;
  /** Trips per active tanker (`>= 0`). */
  tripsPerTanker: number;
  /** Target litres per person `R_ref` (`> 0`, default `15`). */
  targetLitresPerPerson: number;
  /** Optional prior relief already delivered per zone (litres per person). */
  previousReliefLitresPerPerson?: Record<string, number>;
  /** Optional depot coordinate override for nearest-first comparator. */
  depotCoords?: CoordinatesNullable;
  /** If true, tanker trips stop once a zone's target demand (`P_i * R_ref`) is met. */
  capAtTargetDemand?: boolean;
}

export interface NormalizedSimulationScenario {
  id: string;
  label: LocalizedText;
  failedPlantIds: string[];
  plantCapacityFactors: Record<string, number>;
  failedTankIds: string[];
  tankCapacityFactors: Record<string, number>;
  cutEdgeIds: string[];
  outageHours: number;
  availableTankerCount: number;
  tripsPerTanker: number;
  targetLitresPerPerson: number;
  previousReliefLitresPerPerson: Record<string, number>;
  depotCoords?: CoordinatesNullable;
  capAtTargetDemand: boolean;
}

export interface SimulatedNodeState {
  id: string;
  type: NodeType;
  /** `'simulated'` when impacted by the scenario; otherwise preserves the real derived status. */
  status: SimulatedDisplayStatus;
  /** Real incident-derived status at `now` (never overwritten). */
  realStatus: SupplyStatus;
  isSimulatedImpact: boolean;
  deficitFraction: number;
  severity: number;
  depth: number | null;
  provenance: 'MODEL_OUTPUT';
}

export interface SimulationSummary {
  affectedPlantCount: number;
  affectedTankCount: number;
  affectedZoneCount: number;
  estimatedAffectedPopulation: number;
  deficitWeightedPopulation: number;
  totalPlantCapacityLostMld: number;
  totalAvailableSupplyL: number;
  totalAllocatedNeedWeightedL: number;
  totalAllocatedNearestFirstL: number;
  unmetDemandNeedWeightedL: number;
  unmetDemandNearestFirstL: number;
  provenance: 'MODEL_OUTPUT';
}

export interface SimulationResult {
  evaluatedAt: string;
  scenario: NormalizedSimulationScenario;
  /** All impacted nodes carry `status: 'simulated'`; real baseline statuses stay in `realStatus`. */
  nodeStatuses: Record<string, SimulatedNodeState>;
  /** Explicit map containing ONLY the impacted node IDs tagged as `'simulated'`. */
  simulatedNodeStatuses: Record<string, 'simulated'>;
  cascade: CascadeResult;
  tankersUsed: Tanker[];
  needWeighted: AllocationResult;
  nearestFirst: AllocationResult;
  fairness: FairnessAuditResult;
  summary: SimulationSummary;
  provenance: 'MODEL_OUTPUT';
}

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function toIsoString(now: Date | number | string): string {
  const ms =
    typeof now === 'number'
      ? now
      : now instanceof Date
        ? now.getTime()
        : Date.parse(now);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : new Date(0).toISOString();
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(1, Math.max(0, value));
}

function normalizeFleet(seedTankers: readonly Tanker[], requestedCount: number): Tanker[] {
  const count = Math.max(0, Math.floor(Number.isFinite(requestedCount) ? requestedCount : 0));
  if (count === 0) {
    return [];
  }

  const validSeed = seedTankers
    .filter((t) => Number.isFinite(t.capacityL) && t.capacityL > 0)
    .slice()
    .sort((a, b) => b.capacityL - a.capacityL || compareAscii(a.id, b.id));

  if (count <= validSeed.length) {
    return validSeed.slice(0, count);
  }

  // Synthesize additional virtual tankers using the seed fleet average capacity (default 8000 L)
  // so Admin sliders above 4 tankers remain deterministic and explicitly marked SYNTHETIC.
  const avgCapacityL =
    validSeed.length > 0
      ? Math.round(validSeed.reduce((s, t) => s + t.capacityL, 0) / validSeed.length)
      : 8000;
  const templateDepotLat = validSeed[0]?.depotLat ?? null;
  const templateDepotLng = validSeed[0]?.depotLng ?? null;

  const fleet = validSeed.slice();
  for (let i = validSeed.length + 1; i <= count; i += 1) {
    const padded = String(i).padStart(2, '0');
    fleet.push({
      id: `sim-tanker-${padded}`,
      capacityL: avgCapacityL,
      depotLat: templateDepotLat,
      depotLng: templateDepotLng,
      provenance: 'SYNTHETIC',
    });
  }
  return fleet;
}

function latestIncidentFor(
  incidents: readonly Incident[],
  predicate: (inc: Incident) => boolean,
): Incident | null {
  const matches = incidents.filter(predicate);
  if (matches.length === 0) {
    return null;
  }
  matches.sort((a, b) => {
    const reportedDiff = Date.parse(b.lastReportedAt) - Date.parse(a.lastReportedAt);
    if (Number.isFinite(reportedDiff) && reportedDiff !== 0) {
      return reportedDiff;
    }
    const startedDiff = Date.parse(b.startedAt) - Date.parse(a.startedAt);
    if (Number.isFinite(startedDiff) && startedDiff !== 0) {
      return startedDiff;
    }
    return compareAscii(a.id, b.id);
  });
  return matches[0];
}

/**
 * Create a clean default what-if scenario (no nodes failed yet, seed fleet counts).
 */
export function createDefaultSimulationScenario(
  tankerCount = 4,
): SimulationScenario {
  return {
    id: 'custom-scenario',
    label: {
      en: 'Custom What-If Scenario',
      hi: 'कस्टम संभावित परिदृश्य',
    },
    failedPlantIds: [],
    plantCapacityFactors: {},
    failedTankIds: [],
    tankCapacityFactors: {},
    cutEdgeIds: [],
    outageHours: 24,
    availableTankerCount: Math.max(0, Math.floor(tankerCount)),
    tripsPerTanker: 3,
    targetLitresPerPerson: DEFAULT_TARGET_LITRES_PER_PERSON,
    previousReliefLitresPerPerson: {},
    capAtTargetDemand: false,
  };
}

/**
 * Run a full deterministic what-if outage simulation in one pass:
 * 1. Builds dependency graph & propagates downstream cascade
 * 2. Derives real baseline statuses at `now` without mutating `data`
 * 3. Tags all scenario-impacted nodes as `'simulated'`
 * 4. Runs Need-Weighted and Nearest-First tanker allocation + Fairness Audit
 */
export function runSimulation(
  data: DatasetBundle,
  scenario: SimulationScenario,
  now: Date | number | string,
): SimulationResult {
  const evaluatedAt = toIsoString(now);

  // Merge percentage (0..100) and factor (0..1) plant capacity maps cleanly.
  const mergedPlantFactors: Record<string, number> = {};
  for (const [id, pct] of Object.entries(scenario.plantCapacityPercent ?? {})) {
    if (Number.isFinite(pct)) {
      mergedPlantFactors[id] = clamp01(pct / 100);
    }
  }
  for (const [id, factor] of Object.entries(scenario.plantCapacityFactors ?? {})) {
    if (Number.isFinite(factor)) {
      mergedPlantFactors[id] = clamp01(factor);
    }
  }

  const mergedTankFactors: Record<string, number> = {};
  for (const [id, factor] of Object.entries(scenario.tankCapacityFactors ?? {})) {
    if (Number.isFinite(factor)) {
      mergedTankFactors[id] = clamp01(factor);
    }
  }

  const priorRelief: Record<string, number> = {};
  for (const [zoneId, lpp] of Object.entries(scenario.previousReliefLitresPerPerson ?? {})) {
    if (Number.isFinite(lpp) && lpp > 0) {
      priorRelief[zoneId] = lpp;
    }
  }

  const normalized: NormalizedSimulationScenario = {
    id: scenario.id ?? 'custom-scenario',
    label: scenario.label ?? {
      en: 'Custom What-If Scenario',
      hi: 'कस्टम संभावित परिदृश्य',
    },
    failedPlantIds: Array.from(new Set(scenario.failedPlantIds)).sort(compareAscii),
    plantCapacityFactors: mergedPlantFactors,
    failedTankIds: Array.from(new Set(scenario.failedTankIds)).sort(compareAscii),
    tankCapacityFactors: mergedTankFactors,
    cutEdgeIds: Array.from(new Set(scenario.cutEdgeIds)).sort(compareAscii),
    outageHours: Math.max(1, Number.isFinite(scenario.outageHours) ? scenario.outageHours : 1),
    availableTankerCount: Math.max(
      0,
      Math.floor(
        Number.isFinite(scenario.availableTankerCount)
          ? scenario.availableTankerCount
          : data.tankers.length,
      ),
    ),
    tripsPerTanker: Math.max(
      0,
      Math.floor(Number.isFinite(scenario.tripsPerTanker) ? scenario.tripsPerTanker : 1),
    ),
    targetLitresPerPerson:
      Number.isFinite(scenario.targetLitresPerPerson) && scenario.targetLitresPerPerson > 0
        ? scenario.targetLitresPerPerson
        : DEFAULT_TARGET_LITRES_PER_PERSON,
    previousReliefLitresPerPerson: priorRelief,
    depotCoords: scenario.depotCoords,
    capAtTargetDemand: scenario.capAtTargetDemand === true,
  };

  const graph = buildDependencyGraph(data);
  const cascade = runCascade(graph, {
    failedPlantIds: normalized.failedPlantIds,
    plantCapacityFactors: normalized.plantCapacityFactors,
    failedTankIds: normalized.failedTankIds,
    tankCapacityFactors: normalized.tankCapacityFactors,
    cutEdgeIds: normalized.cutEdgeIds,
  });

  const nodeStatuses: Record<string, SimulatedNodeState> = {};
  const simulatedNodeStatuses: Record<string, 'simulated'> = {};

  for (const plant of data.plants) {
    const inc = latestIncidentFor(data.incidents, (i) => i.affectedPlantIds.includes(plant.id));
    const realStatus = deriveStatus(inc, now);
    const affected = cascade.plantById[plant.id];
    const isSimulatedImpact = Boolean(affected);
    if (isSimulatedImpact) {
      simulatedNodeStatuses[plant.id] = 'simulated';
    }
    nodeStatuses[plant.id] = {
      id: plant.id,
      type: 'plant',
      status: isSimulatedImpact ? 'simulated' : realStatus,
      realStatus,
      isSimulatedImpact,
      deficitFraction: affected?.deficitFraction ?? 0,
      severity: affected?.severity ?? 1,
      depth: affected ? affected.depth : null,
      provenance: 'MODEL_OUTPUT',
    };
  }

  for (const tank of data.tanks) {
    const inc = latestIncidentFor(data.incidents, (i) => i.affectedTankIds.includes(tank.id));
    const realStatus = deriveStatus(inc, now);
    const affected = cascade.tankById[tank.id];
    const isSimulatedImpact = Boolean(affected);
    if (isSimulatedImpact) {
      simulatedNodeStatuses[tank.id] = 'simulated';
    }
    nodeStatuses[tank.id] = {
      id: tank.id,
      type: 'tank',
      status: isSimulatedImpact ? 'simulated' : realStatus,
      realStatus,
      isSimulatedImpact,
      deficitFraction: affected?.deficitFraction ?? 0,
      severity: affected?.severity ?? 1,
      depth: affected ? affected.depth : null,
      provenance: 'MODEL_OUTPUT',
    };
  }

  for (const zone of data.zones) {
    const inc = latestIncidentFor(data.incidents, (i) =>
      i.affectedTankIds.includes(zone.tankId),
    );
    const realStatus = deriveStatus(inc, now);
    const affected = cascade.zoneById[zone.id];
    const isSimulatedImpact = Boolean(affected);
    if (isSimulatedImpact) {
      simulatedNodeStatuses[zone.id] = 'simulated';
    }
    nodeStatuses[zone.id] = {
      id: zone.id,
      type: 'zone',
      status: isSimulatedImpact ? 'simulated' : realStatus,
      realStatus,
      isSimulatedImpact,
      deficitFraction: affected?.deficitFraction ?? 0,
      severity: affected?.severity ?? 1,
      depth: affected ? affected.depth : null,
      provenance: 'MODEL_OUTPUT',
    };
  }

  const tankersUsed = normalizeFleet(data.tankers, normalized.availableTankerCount);
  const allocationZones = buildAllocationZoneInputs(data.zones, cascade);
  const { needWeighted, nearestFirst } = allocateTankers({
    affectedZones: allocationZones,
    tankers: tankersUsed,
    tripsPerTanker: normalized.tripsPerTanker,
    outageHours: normalized.outageHours,
    targetLitresPerPerson: normalized.targetLitresPerPerson,
    previousReliefLitresPerPerson: normalized.previousReliefLitresPerPerson,
    depotCoords: normalized.depotCoords,
    capAtTargetDemand: normalized.capAtTargetDemand,
  });

  const fairness = auditFairness(needWeighted, nearestFirst, data.zones);

  return {
    evaluatedAt,
    scenario: normalized,
    nodeStatuses,
    simulatedNodeStatuses,
    cascade,
    tankersUsed,
    needWeighted,
    nearestFirst,
    fairness,
    summary: {
      affectedPlantCount: cascade.totals.affectedPlantCount,
      affectedTankCount: cascade.totals.affectedTankCount,
      affectedZoneCount: cascade.totals.affectedZoneCount,
      estimatedAffectedPopulation: cascade.totals.estimatedAffectedPopulation,
      deficitWeightedPopulation: cascade.totals.deficitWeightedPopulation,
      totalPlantCapacityLostMld: cascade.totals.totalPlantCapacityLostMld,
      totalAvailableSupplyL: needWeighted.totalAvailableSupplyL,
      totalAllocatedNeedWeightedL: needWeighted.totalAllocatedL,
      totalAllocatedNearestFirstL: nearestFirst.totalAllocatedL,
      unmetDemandNeedWeightedL: needWeighted.totalUnmetDemandL,
      unmetDemandNearestFirstL: nearestFirst.totalUnmetDemandL,
      provenance: 'MODEL_OUTPUT',
    },
    provenance: 'MODEL_OUTPUT',
  };
}
