import type { LocalizedText, Tanker, Zone } from '../data/types';
import type { CascadeResult } from './cascade';

export const DEFAULT_TARGET_LITRES_PER_PERSON = 15;
const EARTH_RADIUS_KM = 6371;

export type AllocationStrategy = 'need_weighted' | 'nearest_first';

export interface CoordinatesNullable {
  lat: number | null;
  lng: number | null;
}

/**
 * Zone shape accepted by allocation functions.
 * Allows optional `vulnerability` / `essentialService` so callers can pass partial records
 * while guaranteeing values `< 1` or omitted are clamped to `1`.
 */
export type AllocatableZone = Omit<Zone, 'vulnerability' | 'essentialService'> & {
  vulnerability?: number;
  essentialService?: number;
};

export interface AllocationZoneInput {
  zone: AllocatableZone;
  /** Severity score (`>= 1`, clamped automatically). */
  severity?: number;
  /** Optional supply deficit fraction (`0..1`), recorded for explainability. */
  deficitFraction?: number;
  /** Optional explicit affected population override (`>= 0`). Defaults to `zone.estimatedPopulation`. */
  affectedPopulation?: number;
}

export interface TankerAllocationInput {
  affectedZones: readonly AllocationZoneInput[];
  tankers: readonly Tanker[];
  /** Number of trips each active tanker can perform in this dispatch window (default `1`). */
  tripsPerTanker?: number;
  /** Optional maximum number of tankers to use from the supplied fleet. */
  maxTankers?: number;
  /** Outage duration in hours (used to derive `D_i = 1 + hours / 24`). */
  outageHours: number;
  /** Target relief `R_ref` in litres per person (must be `> 0`, default `15`). */
  targetLitresPerPerson?: number;
  /** Prior relief already delivered per zone in litres per person (`R_i` baseline). */
  previousReliefLitresPerPerson?: Readonly<Record<string, number>>;
  /** Optional depot coordinate override. Otherwise taken from the first tanker with non-null depot coords. */
  depotCoords?: CoordinatesNullable;
  /** If true, a trip stops delivering beyond a zone's remaining target demand (`P_i * R_ref`). Default `false`. */
  capAtTargetDemand?: boolean;
}

export interface PriorityFormulaInput {
  population: number;
  severity?: number;
  durationFactor?: number;
  vulnerability?: number;
  essentialService?: number;
  reliefReceivedLpp?: number;
  targetLpp?: number;
}

export interface PriorityBreakdown {
  population: number;
  severity: number;
  durationFactor: number;
  vulnerability: number;
  essentialService: number;
  reliefReceivedLpp: number;
  targetLpp: number;
  numerator: number;
  denominator: number;
  priority: number;
  provenance: 'MODEL_OUTPUT';
}

export interface ZoneAllocation {
  zoneId: string;
  zoneName: LocalizedText;
  tankId: string;
  affectedPopulation: number;
  severity: number;
  deficitFraction: number;
  vulnerability: number;
  essentialService: number;
  distanceKm: number | null;
  coordMissing: boolean;
  priorReliefLpp: number;
  priorReliefLitres: number;
  tripsAssigned: number;
  tankerIds: string[];
  allocatedLitres: number;
  allocatedLitresPerPerson: number;
  totalReliefLitresPerPerson: number;
  targetDemandLitres: number;
  unmetDemandLitres: number;
  initialPriority: number;
  finalPriority: number;
  provenance: 'MODEL_OUTPUT';
}

export interface DispatchLogEntry {
  step: number;
  round: number;
  tankerId: string;
  zoneId: string;
  zoneName: LocalizedText;
  deliveredL: number;
  distanceKm: number | null;
  coordMissing: boolean;
  reliefBeforeLpp: number;
  reliefAfterLpp: number;
  priorityBefore: number;
  priorityAfter: number;
  breakdown: PriorityBreakdown;
  strategy: AllocationStrategy;
  provenance: 'MODEL_OUTPUT';
}

export interface AllocationResult {
  strategy: AllocationStrategy;
  totalAvailableSupplyL: number;
  totalAllocatedL: number;
  remainingSupplyL: number;
  totalTargetDemandL: number;
  totalUnmetDemandL: number;
  totalTripsAvailable: number;
  totalTripsDispatched: number;
  targetLitresPerPerson: number;
  outageHours: number;
  durationFactor: number;
  depotCoords: CoordinatesNullable;
  depotCoordMissing: boolean;
  allocations: ZoneAllocation[];
  dispatchLog: DispatchLogEntry[];
  provenance: 'MODEL_OUTPUT';
}

interface TripUnit {
  round: number;
  tankerId: string;
  capacityL: number;
}

interface InternalZoneState {
  zoneId: string;
  zoneName: LocalizedText;
  tankId: string;
  affectedPopulation: number;
  severity: number;
  deficitFraction: number;
  vulnerability: number;
  essentialService: number;
  distanceKm: number | null;
  coordMissing: boolean;
  priorReliefLpp: number;
  priorReliefLitres: number;
  allocatedLitres: number;
  tripsAssigned: number;
  tankerIds: string[];
  targetDemandLitres: number;
  initialPriority: number;
}

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function finiteOr(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Great-circle Haversine distance in kilometres between two WGS84 points.
 */
export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const clampedA = Math.min(1, Math.max(0, a));
  const c = 2 * Math.atan2(Math.sqrt(clampedA), Math.sqrt(1 - clampedA));
  return roundTo(EARTH_RADIUS_KM * c, 4);
}

/**
 * Deterministic outage duration factor `D_i = max(1, 1 + max(0, hours) / 24)`.
 */
export function computeDurationFactor(outageHours: number): number {
  const safeHours = Math.max(0, finiteOr(outageHours, 0));
  return Math.max(1, 1 + safeHours / 24);
}

/**
 * Exact need-weighted priority formula:
 *
 *   Priority_i = (P_i * S_i * D_i * V_i * E_i) / (1 + R_i / R_ref)
 *
 * - If `P_i <= 0`, priority is strictly `0`.
 * - `S_i`, `D_i`, `V_i`, and `E_i` are clamped to `>= 1` so zones without
 *   hospitals/schools (or omitted/`0` essentialService) are never zeroed out.
 */
export function computeZonePriority(input: PriorityFormulaInput): PriorityBreakdown {
  const population = Math.max(0, finiteOr(input.population, 0));
  const severity = Math.max(1, finiteOr(input.severity, 1));
  const durationFactor = Math.max(1, finiteOr(input.durationFactor, 1));
  const vulnerability = Math.max(1, finiteOr(input.vulnerability, 1));
  const essentialService = Math.max(1, finiteOr(input.essentialService, 1));
  const reliefReceivedLpp = Math.max(0, finiteOr(input.reliefReceivedLpp, 0));
  const rawTarget = finiteOr(input.targetLpp, DEFAULT_TARGET_LITRES_PER_PERSON);
  const targetLpp = rawTarget > 0 ? rawTarget : DEFAULT_TARGET_LITRES_PER_PERSON;

  if (population <= 0) {
    return {
      population: 0,
      severity,
      durationFactor,
      vulnerability,
      essentialService,
      reliefReceivedLpp,
      targetLpp,
      numerator: 0,
      denominator: 1 + reliefReceivedLpp / targetLpp,
      priority: 0,
      provenance: 'MODEL_OUTPUT',
    };
  }

  const numerator = population * severity * durationFactor * vulnerability * essentialService;
  const denominator = 1 + reliefReceivedLpp / targetLpp;
  const priority = numerator / denominator;

  return {
    population,
    severity,
    durationFactor,
    vulnerability,
    essentialService,
    reliefReceivedLpp,
    targetLpp,
    numerator,
    denominator,
    priority,
    provenance: 'MODEL_OUTPUT',
  };
}

/**
 * Convenience mapper converting a `CascadeResult` and full `Zone[]` list into allocation inputs.
 */
export function buildAllocationZoneInputs(
  zones: readonly Zone[],
  cascade: CascadeResult,
): AllocationZoneInput[] {
  const zoneMap = new Map(zones.map((z) => [z.id, z]));
  const result: AllocationZoneInput[] = [];
  for (const affected of cascade.affectedZones) {
    const zone = zoneMap.get(affected.id);
    if (!zone) continue;
    result.push({
      zone,
      severity: affected.severity,
      deficitFraction: affected.deficitFraction,
      affectedPopulation: zone.estimatedPopulation,
    });
  }
  return result;
}

function resolveDepotCoords(
  tankers: readonly Tanker[],
  override?: CoordinatesNullable,
): CoordinatesNullable {
  if (override && override.lat !== null && override.lng !== null) {
    if (Number.isFinite(override.lat) && Number.isFinite(override.lng)) {
      return { lat: override.lat, lng: override.lng };
    }
  }
  for (const tanker of tankers) {
    if (
      tanker.depotLat !== null &&
      tanker.depotLng !== null &&
      Number.isFinite(tanker.depotLat) &&
      Number.isFinite(tanker.depotLng)
    ) {
      return { lat: tanker.depotLat, lng: tanker.depotLng };
    }
  }
  return { lat: null, lng: null };
}

function buildTripPool(
  tankers: readonly Tanker[],
  tripsPerTanker: number,
  maxTankers?: number,
): TripUnit[] {
  const safeRounds = Math.max(0, Math.floor(finiteOr(tripsPerTanker, 1)));
  if (safeRounds === 0 || tankers.length === 0) {
    return [];
  }

  const validTankers = tankers
    .filter((t) => Number.isFinite(t.capacityL) && t.capacityL > 0)
    .slice()
    .sort((a, b) => b.capacityL - a.capacityL || compareAscii(a.id, b.id));

  const cappedCount =
    typeof maxTankers === 'number' && Number.isFinite(maxTankers)
      ? Math.max(0, Math.floor(maxTankers))
      : validTankers.length;

  const activeTankers = validTankers.slice(0, cappedCount);
  const trips: TripUnit[] = [];

  for (let round = 1; round <= safeRounds; round += 1) {
    for (const tanker of activeTankers) {
      trips.push({
        round,
        tankerId: tanker.id,
        capacityL: tanker.capacityL,
      });
    }
  }

  return trips;
}

function initZoneStates(
  input: TankerAllocationInput,
  durationFactor: number,
  targetLpp: number,
  depotCoords: CoordinatesNullable,
): InternalZoneState[] {
  const depotValid = depotCoords.lat !== null && depotCoords.lng !== null;
  const priorMap = input.previousReliefLitresPerPerson ?? {};

  // Deduplicate by zone.id keeping deterministic order.
  const deduped = new Map<string, AllocationZoneInput>();
  for (const item of input.affectedZones) {
    if (!deduped.has(item.zone.id)) {
      deduped.set(item.zone.id, item);
    }
  }

  const sortedItems = Array.from(deduped.values()).sort((a, b) =>
    compareAscii(a.zone.id, b.zone.id),
  );

  return sortedItems.map((item) => {
    const z = item.zone;
    const affectedPopulation = Math.max(
      0,
      finiteOr(item.affectedPopulation, z.estimatedPopulation),
    );
    const severity = Math.max(1, finiteOr(item.severity, 1));
    const deficitFraction = Math.min(1, Math.max(0, finiteOr(item.deficitFraction, 1)));
    const vulnerability = Math.max(1, finiteOr(z.vulnerability, 1));
    const essentialService = Math.max(1, finiteOr(z.essentialService, 1));
    const priorReliefLpp = Math.max(0, finiteOr(priorMap[z.id], 0));
    const priorReliefLitres = priorReliefLpp * affectedPopulation;
    const targetDemandLitres = Math.max(0, affectedPopulation * targetLpp - priorReliefLitres);

    const hasZoneCoords =
      z.lat !== null &&
      z.lng !== null &&
      Number.isFinite(z.lat) &&
      Number.isFinite(z.lng);

    const distanceKm =
      depotValid && hasZoneCoords
        ? haversineDistanceKm(depotCoords.lat!, depotCoords.lng!, z.lat!, z.lng!)
        : null;

    const initialBreakdown = computeZonePriority({
      population: affectedPopulation,
      severity,
      durationFactor,
      vulnerability,
      essentialService,
      reliefReceivedLpp: priorReliefLpp,
      targetLpp,
    });

    return {
      zoneId: z.id,
      zoneName: z.name,
      tankId: z.tankId,
      affectedPopulation,
      severity,
      deficitFraction,
      vulnerability,
      essentialService,
      distanceKm,
      coordMissing: distanceKm === null,
      priorReliefLpp,
      priorReliefLitres,
      allocatedLitres: 0,
      tripsAssigned: 0,
      tankerIds: [],
      targetDemandLitres,
      initialPriority: initialBreakdown.priority,
    };
  });
}

function finalizeResult(
  strategy: AllocationStrategy,
  states: InternalZoneState[],
  dispatchLog: DispatchLogEntry[],
  trips: TripUnit[],
  totalAvailableSupplyL: number,
  totalAllocatedL: number,
  targetLpp: number,
  outageHours: number,
  durationFactor: number,
  depotCoords: CoordinatesNullable,
): AllocationResult {
  const allocations: ZoneAllocation[] = states.map((s) => {
    const allocatedLpp =
      s.affectedPopulation > 0 ? s.allocatedLitres / s.affectedPopulation : 0;
    const totalReliefLpp = s.priorReliefLpp + allocatedLpp;
    const finalBreakdown = computeZonePriority({
      population: s.affectedPopulation,
      severity: s.severity,
      durationFactor,
      vulnerability: s.vulnerability,
      essentialService: s.essentialService,
      reliefReceivedLpp: totalReliefLpp,
      targetLpp,
    });
    const unmetDemandLitres = Math.max(0, s.targetDemandLitres - s.allocatedLitres);

    return {
      zoneId: s.zoneId,
      zoneName: s.zoneName,
      tankId: s.tankId,
      affectedPopulation: s.affectedPopulation,
      severity: s.severity,
      deficitFraction: s.deficitFraction,
      vulnerability: s.vulnerability,
      essentialService: s.essentialService,
      distanceKm: s.distanceKm,
      coordMissing: s.coordMissing,
      priorReliefLpp: roundTo(s.priorReliefLpp, 4),
      priorReliefLitres: roundTo(s.priorReliefLitres, 2),
      tripsAssigned: s.tripsAssigned,
      tankerIds: s.tankerIds,
      allocatedLitres: roundTo(s.allocatedLitres, 4),
      allocatedLitresPerPerson: roundTo(allocatedLpp, 6),
      totalReliefLitresPerPerson: roundTo(totalReliefLpp, 6),
      targetDemandLitres: roundTo(s.targetDemandLitres, 2),
      unmetDemandLitres: roundTo(unmetDemandLitres, 2),
      initialPriority: roundTo(s.initialPriority, 6),
      finalPriority: roundTo(finalBreakdown.priority, 6),
      provenance: 'MODEL_OUTPUT',
    };
  });

  // Sort deterministically: highest trips/litres first, then zoneId ascending.
  allocations.sort(
    (a, b) =>
      b.allocatedLitres - a.allocatedLitres ||
      b.tripsAssigned - a.tripsAssigned ||
      compareAscii(a.zoneId, b.zoneId),
  );

  const totalTargetDemandL = roundTo(
    states.reduce((sum, s) => sum + s.targetDemandLitres, 0),
    2,
  );
  const totalUnmetDemandL = roundTo(
    states.reduce((sum, s) => sum + Math.max(0, s.targetDemandLitres - s.allocatedLitres), 0),
    2,
  );
  const safeAllocatedL = Math.min(totalAvailableSupplyL, roundTo(totalAllocatedL, 4));
  const remainingSupplyL = Math.max(0, roundTo(totalAvailableSupplyL - safeAllocatedL, 4));

  return {
    strategy,
    totalAvailableSupplyL,
    totalAllocatedL: safeAllocatedL,
    remainingSupplyL,
    totalTargetDemandL,
    totalUnmetDemandL,
    totalTripsAvailable: trips.length,
    totalTripsDispatched: dispatchLog.length,
    targetLitresPerPerson: targetLpp,
    outageHours: Math.max(0, finiteOr(outageHours, 0)),
    durationFactor: roundTo(durationFactor, 6),
    depotCoords,
    depotCoordMissing: depotCoords.lat === null || depotCoords.lng === null,
    allocations,
    dispatchLog,
    provenance: 'MODEL_OUTPUT',
  };
}

/**
 * Trip-by-trip greedy need-weighted tanker allocation.
 * Recomputes `R_i` and `Priority_i` after every single trip.
 * Breaks exact priority ties deterministically by `zone.id` ascending.
 * Guarantees hard conservation: `totalAllocatedL <= totalAvailableSupplyL`.
 */
export function allocateNeedWeighted(input: TankerAllocationInput): AllocationResult {
  const safeHours = Math.max(0, finiteOr(input.outageHours, 0));
  const durationFactor = computeDurationFactor(safeHours);
  const rawTarget = finiteOr(input.targetLitresPerPerson, DEFAULT_TARGET_LITRES_PER_PERSON);
  const targetLpp = rawTarget > 0 ? rawTarget : DEFAULT_TARGET_LITRES_PER_PERSON;
  const trips = buildTripPool(input.tankers, input.tripsPerTanker ?? 1, input.maxTankers);
  const totalAvailableSupplyL = trips.reduce((sum, t) => sum + t.capacityL, 0);
  const depotCoords = resolveDepotCoords(input.tankers, input.depotCoords);
  const states = initZoneStates(input, durationFactor, targetLpp, depotCoords);
  const capAtTargetDemand = input.capAtTargetDemand === true;

  const eligible = states.filter((s) => s.affectedPopulation > 0);
  const dispatchLog: DispatchLogEntry[] = [];
  let totalAllocatedL = 0;

  if (eligible.length > 0 && trips.length > 0) {
    for (const trip of trips) {
      const remainingPool = totalAvailableSupplyL - totalAllocatedL;
      if (remainingPool <= 0) {
        break;
      }

      let bestZone: InternalZoneState | null = null;
      let bestBreakdown: PriorityBreakdown | null = null;

      for (const candidate of eligible) {
        if (capAtTargetDemand && candidate.allocatedLitres >= candidate.targetDemandLitres) {
          continue;
        }
        const reliefBeforeLpp =
          candidate.priorReliefLpp + candidate.allocatedLitres / candidate.affectedPopulation;
        const breakdown = computeZonePriority({
          population: candidate.affectedPopulation,
          severity: candidate.severity,
          durationFactor,
          vulnerability: candidate.vulnerability,
          essentialService: candidate.essentialService,
          reliefReceivedLpp: reliefBeforeLpp,
          targetLpp,
        });

        if (breakdown.priority <= 0) {
          continue;
        }

        if (
          !bestZone ||
          !bestBreakdown ||
          breakdown.priority > bestBreakdown.priority ||
          (breakdown.priority === bestBreakdown.priority &&
            compareAscii(candidate.zoneId, bestZone.zoneId) < 0)
        ) {
          bestZone = candidate;
          bestBreakdown = breakdown;
        }
      }

      if (!bestZone || !bestBreakdown) {
        break;
      }

      const rawDelivery = capAtTargetDemand
        ? Math.min(trip.capacityL, bestZone.targetDemandLitres - bestZone.allocatedLitres)
        : trip.capacityL;
      const deliveredL = Math.max(0, Math.min(rawDelivery, remainingPool));

      if (deliveredL <= 0) {
        break;
      }

      const reliefBeforeLpp = bestBreakdown.reliefReceivedLpp;
      bestZone.allocatedLitres += deliveredL;
      bestZone.tripsAssigned += 1;
      bestZone.tankerIds.push(trip.tankerId);
      totalAllocatedL += deliveredL;

      const reliefAfterLpp =
        bestZone.priorReliefLpp + bestZone.allocatedLitres / bestZone.affectedPopulation;
      const afterBreakdown = computeZonePriority({
        population: bestZone.affectedPopulation,
        severity: bestZone.severity,
        durationFactor,
        vulnerability: bestZone.vulnerability,
        essentialService: bestZone.essentialService,
        reliefReceivedLpp: reliefAfterLpp,
        targetLpp,
      });

      dispatchLog.push({
        step: dispatchLog.length + 1,
        round: trip.round,
        tankerId: trip.tankerId,
        zoneId: bestZone.zoneId,
        zoneName: bestZone.zoneName,
        deliveredL: roundTo(deliveredL, 4),
        distanceKm: bestZone.distanceKm,
        coordMissing: bestZone.coordMissing,
        reliefBeforeLpp: roundTo(reliefBeforeLpp, 6),
        reliefAfterLpp: roundTo(reliefAfterLpp, 6),
        priorityBefore: roundTo(bestBreakdown.priority, 6),
        priorityAfter: roundTo(afterBreakdown.priority, 6),
        breakdown: bestBreakdown,
        strategy: 'need_weighted',
        provenance: 'MODEL_OUTPUT',
      });
    }
  }

  return finalizeResult(
    'need_weighted',
    states,
    dispatchLog,
    trips,
    totalAvailableSupplyL,
    totalAllocatedL,
    targetLpp,
    safeHours,
    durationFactor,
    depotCoords,
  );
}

function compareNearestFirst(a: InternalZoneState, b: InternalZoneState): number {
  // Located zones always rank strictly before unlocated zones.
  if (a.coordMissing !== b.coordMissing) {
    return a.coordMissing ? 1 : -1;
  }
  if (a.distanceKm !== null && b.distanceKm !== null && a.distanceKm !== b.distanceKm) {
    return a.distanceKm - b.distanceKm;
  }
  return compareAscii(a.zoneId, b.zoneId);
}

/**
 * Naive "Nearest First" baseline using the exact same tanker supply pool.
 * - Uses Haversine distance from depot to zone.
 * - Zones with `lat === null || lng === null` (or when depot coordinates are null) are
 *   marked `distanceKm: null`, `coordMissing: true`, and ranked AFTER located zones.
 * - Dispatches trips to the closest zone until its target demand (`P_i * R_ref`) is met,
 *   then moves to the next closest zone. If all zones meet target demand and `!capAtTargetDemand`,
 *   remaining trips continue to the closest zone with the fewest trips assigned so far.
 * - Guarantees hard conservation: `totalAllocatedL <= totalAvailableSupplyL`.
 */
export function allocateNearestFirst(input: TankerAllocationInput): AllocationResult {
  const safeHours = Math.max(0, finiteOr(input.outageHours, 0));
  const durationFactor = computeDurationFactor(safeHours);
  const rawTarget = finiteOr(input.targetLitresPerPerson, DEFAULT_TARGET_LITRES_PER_PERSON);
  const targetLpp = rawTarget > 0 ? rawTarget : DEFAULT_TARGET_LITRES_PER_PERSON;
  const trips = buildTripPool(input.tankers, input.tripsPerTanker ?? 1, input.maxTankers);
  const totalAvailableSupplyL = trips.reduce((sum, t) => sum + t.capacityL, 0);
  const depotCoords = resolveDepotCoords(input.tankers, input.depotCoords);
  const states = initZoneStates(input, durationFactor, targetLpp, depotCoords);
  const capAtTargetDemand = input.capAtTargetDemand === true;

  const orderedEligible = states
    .filter((s) => s.affectedPopulation > 0)
    .slice()
    .sort(compareNearestFirst);

  const dispatchLog: DispatchLogEntry[] = [];
  let totalAllocatedL = 0;

  if (orderedEligible.length > 0 && trips.length > 0) {
    for (const trip of trips) {
      const remainingPool = totalAvailableSupplyL - totalAllocatedL;
      if (remainingPool <= 0) {
        break;
      }

      // First try closest zone that has not yet reached target demand.
      let chosen =
        orderedEligible.find((z) => z.allocatedLitres < z.targetDemandLitres) ?? null;

      // If all zones already reached target demand and uncapped, distribute by nearest-first fewest trips.
      if (!chosen && !capAtTargetDemand) {
        chosen = orderedEligible.slice().sort(
          (a, b) => a.tripsAssigned - b.tripsAssigned || compareNearestFirst(a, b),
        )[0];
      }

      if (!chosen) {
        break;
      }

      const rawDelivery = capAtTargetDemand
        ? Math.min(trip.capacityL, chosen.targetDemandLitres - chosen.allocatedLitres)
        : trip.capacityL;
      const deliveredL = Math.max(0, Math.min(rawDelivery, remainingPool));

      if (deliveredL <= 0) {
        break;
      }

      const reliefBeforeLpp =
        chosen.priorReliefLpp + chosen.allocatedLitres / chosen.affectedPopulation;
      const beforeBreakdown = computeZonePriority({
        population: chosen.affectedPopulation,
        severity: chosen.severity,
        durationFactor,
        vulnerability: chosen.vulnerability,
        essentialService: chosen.essentialService,
        reliefReceivedLpp: reliefBeforeLpp,
        targetLpp,
      });

      chosen.allocatedLitres += deliveredL;
      chosen.tripsAssigned += 1;
      chosen.tankerIds.push(trip.tankerId);
      totalAllocatedL += deliveredL;

      const reliefAfterLpp =
        chosen.priorReliefLpp + chosen.allocatedLitres / chosen.affectedPopulation;
      const afterBreakdown = computeZonePriority({
        population: chosen.affectedPopulation,
        severity: chosen.severity,
        durationFactor,
        vulnerability: chosen.vulnerability,
        essentialService: chosen.essentialService,
        reliefReceivedLpp: reliefAfterLpp,
        targetLpp,
      });

      dispatchLog.push({
        step: dispatchLog.length + 1,
        round: trip.round,
        tankerId: trip.tankerId,
        zoneId: chosen.zoneId,
        zoneName: chosen.zoneName,
        deliveredL: roundTo(deliveredL, 4),
        distanceKm: chosen.distanceKm,
        coordMissing: chosen.coordMissing,
        reliefBeforeLpp: roundTo(reliefBeforeLpp, 6),
        reliefAfterLpp: roundTo(reliefAfterLpp, 6),
        priorityBefore: roundTo(beforeBreakdown.priority, 6),
        priorityAfter: roundTo(afterBreakdown.priority, 6),
        breakdown: beforeBreakdown,
        strategy: 'nearest_first',
        provenance: 'MODEL_OUTPUT',
      });
    }
  }

  return finalizeResult(
    'nearest_first',
    states,
    dispatchLog,
    trips,
    totalAvailableSupplyL,
    totalAllocatedL,
    targetLpp,
    safeHours,
    durationFactor,
    depotCoords,
  );
}

export interface TankerAllocationPair {
  needWeighted: AllocationResult;
  nearestFirst: AllocationResult;
  provenance: 'MODEL_OUTPUT';
}

/**
 * Convenience wrapper running both Need-Weighted and Nearest-First over the exact same supply pool.
 */
export function allocateTankers(input: TankerAllocationInput): TankerAllocationPair {
  return {
    needWeighted: allocateNeedWeighted(input),
    nearestFirst: allocateNearestFirst(input),
    provenance: 'MODEL_OUTPUT',
  };
}
