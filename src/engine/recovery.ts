import type { DatasetBundle, LocalizedText, Tank, Zone } from '../data/types';
import { buildDependencyGraph, runCascade } from './cascade';
import type { ConfidenceBand } from './forecast';
import type { SimulationScenario } from './simulator';
import { deriveStatus } from './status';

export type RecoveryStageKey =
  | 'repair'
  | 'pressurization'
  | 'tank_refill'
  | 'tail_end_restoration';

export interface RecoveryMilestone {
  stage: RecoveryStageKey;
  order: number;
  label: LocalizedText;
  detail: LocalizedText;
  startHours: number;
  expectedHours: number;
  endHours: number;
  provenance: 'MODEL_OUTPUT';
}

export interface TankRefillStep {
  order: number;
  tankId: string;
  tankName: LocalizedText;
  plantId: string | null;
  syntheticCapacityMl: number;
  deficitFraction: number;
  refillStartHours: number;
  refillExpectedHours: number;
  refillMaxHours: number;
  provenance: 'MODEL_OUTPUT';
}

export interface ZoneRecoveryWindow {
  zoneId: string;
  zoneName: LocalizedText;
  tankId: string;
  tankName: LocalizedText;
  plantId: string | null;
  deficitFraction: number;
  minHours: number;
  expectedHours: number;
  maxHours: number;
  estimatedExpectedAt: string;
  estimatedMaxAt: string;
  isTailEnd: boolean;
  confidenceBand: ConfidenceBand;
  provenance: 'MODEL_OUTPUT';
}

export interface RecoveryTimelineResult {
  evaluatedAt: string;
  hasActiveDisruption: boolean;
  repairHours: number;
  milestones: RecoveryMilestone[];
  tankRefillOrder: TankRefillStep[];
  zoneWindows: ZoneRecoveryWindow[];
  overallMinHours: number;
  overallExpectedHours: number;
  overallMaxHours: number;
  confidenceBand: ConfidenceBand;
  disclaimer: LocalizedText;
  provenance: 'MODEL_OUTPUT';
}

export interface CitizenZoneRecoveryEstimate {
  zoneId: string;
  zoneName: LocalizedText;
  sourceMode: 'active_incident' | 'what_if_scenario' | 'baseline_hypothetical';
  incidentId: string | null;
  repairHours: number;
  minHours: number;
  expectedHours: number;
  maxHours: number;
  confidenceBand: ConfidenceBand;
  milestones: RecoveryMilestone[];
  disclaimer: LocalizedText;
  provenance: 'MODEL_OUTPUT';
}

const HOUR_MS = 3_600_000;

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function round1(value: number): number {
  return Math.max(0, Math.round(value * 10) / 10);
}

function toEpochMs(value: Date | number | string): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function deriveConfidence(
  affectedTankCount: number,
  affectedPlantCount: number,
  hasUnknownUpstream: boolean,
): ConfidenceBand {
  if (hasUnknownUpstream || affectedPlantCount >= 2 || affectedTankCount >= 6) {
    return 'low';
  }
  if (affectedPlantCount >= 1 || affectedTankCount >= 3) {
    return 'medium';
  }
  return 'high';
}

const DEFAULT_DISCLAIMER: LocalizedText = {
  en: 'SIMULATED hydraulic recovery sequence (MODEL_OUTPUT). Actual restoration depends on field repair progress, line air-locking, power stability, and valve operations. Never assume tap water is safe to drink without official confirmation.',
  hi: 'अनुमानित (SIMULATED) आपूर्ति बहाली क्रम (MODEL_OUTPUT)। वास्तविक बहाली मरम्मत कार्य, पाइपलाइन प्रेशर, बिजली स्थिरता और वाल्व संचालन पर निर्भर करती है। बिना आधिकारिक पुष्टि के पानी को पीने योग्य न मानें।',
};

/**
 * Pure deterministic 4-stage hydraulic recovery timeline simulator:
 *  1. Repair / Power Restoration
 *  2. Rising Main Pressurization
 *  3. Overhead Tank Refilling (ordered by upstream linkage & capacity)
 *  4. Locality / Tail-End Restoration (earliest, expected, tail-end worst case)
 */
export function simulateRecoveryTimeline(
  data: DatasetBundle,
  scenario: SimulationScenario,
  now: Date | number | string,
  repairHoursOverride?: number,
): RecoveryTimelineResult {
  const baseMs = toEpochMs(now);
  const evaluatedAt = new Date(baseMs).toISOString();

  const mergedPlantFactors: Record<string, number> = {};
  for (const [id, pct] of Object.entries(scenario.plantCapacityPercent ?? {})) {
    if (Number.isFinite(pct)) {
      mergedPlantFactors[id] = Math.min(1, Math.max(0, pct / 100));
    }
  }
  for (const [id, factor] of Object.entries(scenario.plantCapacityFactors ?? {})) {
    if (Number.isFinite(factor)) {
      mergedPlantFactors[id] = Math.min(1, Math.max(0, factor));
    }
  }

  const graph = buildDependencyGraph(data);
  const cascade = runCascade(graph, {
    failedPlantIds: scenario.failedPlantIds,
    plantCapacityFactors: mergedPlantFactors,
    failedTankIds: scenario.failedTankIds,
    tankCapacityFactors: scenario.tankCapacityFactors ?? {},
    cutEdgeIds: scenario.cutEdgeIds,
  });

  const rawRepair =
    repairHoursOverride !== undefined && Number.isFinite(repairHoursOverride)
      ? repairHoursOverride
      : Math.max(2, Math.round(Math.min(48, Math.max(1, scenario.outageHours) * 0.45)));
  const repairHours = round1(Math.min(72, Math.max(1, rawRepair)));

  const affectedTanks = cascade.affectedTanks;
  const affectedZones = cascade.affectedZones;
  const affectedPlants = cascade.affectedPlants;
  const hasActiveDisruption =
    affectedPlants.length > 0 || affectedTanks.length > 0 || affectedZones.length > 0;

  if (!hasActiveDisruption) {
    const emptyMilestones: RecoveryMilestone[] = [
      {
        stage: 'repair',
        order: 1,
        label: { en: 'Repair / Power Restoration', hi: 'मरम्मत / बिजली बहाली' },
        detail: {
          en: 'No failed nodes selected. Adjust the What-If controls to model recovery stages.',
          hi: 'कोई प्रभावित नोड चयनित नहीं। बहाली के चरण देखने के लिए संभावित परिदृश्य चुनें।',
        },
        startHours: 0,
        expectedHours: 0,
        endHours: 0,
        provenance: 'MODEL_OUTPUT',
      },
      {
        stage: 'pressurization',
        order: 2,
        label: { en: 'Rising Main Pressurization', hi: 'राइजिंग मेन प्रेशर बनाना' },
        detail: {
          en: 'Idle baseline — no pressurization delay simulated.',
          hi: 'सामान्य आधार स्थिति — कोई अतिरिक्त प्रेशर विलंब नहीं।',
        },
        startHours: 0,
        expectedHours: 0,
        endHours: 0,
        provenance: 'MODEL_OUTPUT',
      },
      {
        stage: 'tank_refill',
        order: 3,
        label: { en: 'Overhead Tank Refilling', hi: 'ओवरहेड टंकी भराव' },
        detail: {
          en: 'Idle baseline — select a plant, tank, or pipeline cut to sequence refills.',
          hi: 'टंकी भराव क्रम देखने के लिए प्लांट, टंकी या पाइपलाइन बाधा चुनें।',
        },
        startHours: 0,
        expectedHours: 0,
        endHours: 0,
        provenance: 'MODEL_OUTPUT',
      },
      {
        stage: 'tail_end_restoration',
        order: 4,
        label: { en: 'Locality / Tail-End Restoration', hi: 'मोहल्ला / अंतिम छोर बहाली' },
        detail: {
          en: 'Idle baseline — zero simulated restoration window.',
          hi: 'कोई अनुमानित बहाली अवधि सक्रिय नहीं।',
        },
        startHours: 0,
        expectedHours: 0,
        endHours: 0,
        provenance: 'MODEL_OUTPUT',
      },
    ];

    return {
      evaluatedAt,
      hasActiveDisruption: false,
      repairHours,
      milestones: emptyMilestones,
      tankRefillOrder: [],
      zoneWindows: [],
      overallMinHours: 0,
      overallExpectedHours: 0,
      overallMaxHours: 0,
      confidenceBand: 'high',
      disclaimer: DEFAULT_DISCLAIMER,
      provenance: 'MODEL_OUTPUT',
    };
  }

  const tankMap = new Map<string, Tank>(data.tanks.map((t) => [t.id, t]));
  const zoneMap = new Map<string, Zone>(data.zones.map((z) => [z.id, z]));

  // Stage 1: Repair / Power Restoration
  const repairMin = round1(Math.max(0.5, repairHours * 0.8));
  const repairExpected = repairHours;
  const repairMax = round1(repairHours * 1.35 + (scenario.cutEdgeIds.length > 0 ? 1.5 : 0));

  // Stage 2: Rising Main Pressurization (depends on plant-level vs tank-only failure & cut edges)
  const pressurizeBase =
    (affectedPlants.length > 0 ? 2.0 : 1.0) +
    Math.min(2.5, scenario.cutEdgeIds.length * 0.6) +
    Math.min(1.5, affectedTanks.length * 0.15);
  const pressStart = repairExpected;
  const pressExpected = round1(repairExpected + pressurizeBase);
  const pressMax = round1(repairMax + pressurizeBase * 1.4);

  // Stage 3: Overhead Tank Refilling (ordered deterministically: plant-linked before unlinked, smaller syntheticCapacityMl first for quicker hydraulic fill, then ASCII ID)
  const sortedAffectedTanks = affectedTanks
    .map((at) => ({
      at,
      tank: tankMap.get(at.id),
    }))
    .filter((item): item is { at: (typeof affectedTanks)[number]; tank: Tank } => Boolean(item.tank))
    .sort((a, b) => {
      const aUnlinked = a.tank.plantId === null ? 1 : 0;
      const bUnlinked = b.tank.plantId === null ? 1 : 0;
      if (aUnlinked !== bUnlinked) return aUnlinked - bUnlinked;
      if (a.tank.syntheticCapacityMl !== b.tank.syntheticCapacityMl) {
        return a.tank.syntheticCapacityMl - b.tank.syntheticCapacityMl;
      }
      return compareAscii(a.tank.id, b.tank.id);
    });

  let hasUnknownUpstream = false;
  const tankRefillOrder: TankRefillStep[] = [];
  const tankStepById = new Map<string, TankRefillStep>();

  sortedAffectedTanks.forEach(({ at, tank }, index) => {
    if (tank.plantId === null) {
      hasUnknownUpstream = true;
    }
    const capMl = Math.max(0.5, tank.syntheticCapacityMl || 1.5);
    // Hydraulic stagger across parallel/sequential tanks sharing a rising main
    const queueStagger = index * 0.55;
    const fillDuration = Math.max(1.2, (0.9 + capMl * 0.85) * Math.max(0.35, at.deficitFraction));
    const refillStartHours = round1(pressExpected + queueStagger);
    const refillExpectedHours = round1(refillStartHours + fillDuration);
    const refillMaxHours = round1(
      pressMax + queueStagger * 1.25 + fillDuration * (tank.plantId === null ? 1.55 : 1.35),
    );

    const step: TankRefillStep = {
      order: index + 1,
      tankId: tank.id,
      tankName: tank.name,
      plantId: tank.plantId,
      syntheticCapacityMl: tank.syntheticCapacityMl,
      deficitFraction: at.deficitFraction,
      refillStartHours,
      refillExpectedHours,
      refillMaxHours,
      provenance: 'MODEL_OUTPUT',
    };
    tankRefillOrder.push(step);
    tankStepById.set(tank.id, step);
  });

  const lastTankExpected =
    tankRefillOrder.length > 0
      ? Math.max(...tankRefillOrder.map((t) => t.refillExpectedHours))
      : round1(pressExpected + 2);
  const lastTankMax =
    tankRefillOrder.length > 0
      ? Math.max(...tankRefillOrder.map((t) => t.refillMaxHours))
      : round1(pressMax + 3.5);

  const confidenceBand = deriveConfidence(
    affectedTanks.length,
    affectedPlants.length,
    hasUnknownUpstream,
  );

  // Stage 4: Locality / Tail-End Restoration windows
  const zoneWindows: ZoneRecoveryWindow[] = affectedZones
    .map((az) => {
      const zone = zoneMap.get(az.id);
      if (!zone) return null;
      const tank = tankMap.get(zone.tankId);
      const tankStep = tankStepById.get(zone.tankId);

      // Tail-end factor reflects higher vulnerability / population density / larger tank order
      const isTailEnd =
        zone.vulnerability >= 0.7 ||
        (tankStep ? tankStep.order > Math.ceil(tankRefillOrder.length / 2) : false);
      const distributionDelay = 1.0 + zone.vulnerability * 2.2 + (isTailEnd ? 1.4 : 0.3);

      const baseExpected = tankStep ? tankStep.refillExpectedHours : pressExpected + 2;
      const baseMin = Math.max(
        repairMin + 1.0,
        (tankStep ? tankStep.refillStartHours : pressStart + 1) + distributionDelay * 0.55,
      );
      const expectedHours = round1(Math.max(baseMin, baseExpected + distributionDelay));
      const minHours = round1(Math.min(expectedHours, baseMin));
      const baseMax = tankStep ? tankStep.refillMaxHours : pressMax + 3;
      const maxHours = round1(
        Math.max(expectedHours + 1.0, baseMax + distributionDelay * (isTailEnd ? 1.65 : 1.3)),
      );

      const zoneConfidence: ConfidenceBand =
        tank?.plantId === null
          ? 'low'
          : isTailEnd && confidenceBand === 'high'
            ? 'medium'
            : confidenceBand;

      return {
        zoneId: zone.id,
        zoneName: zone.name,
        tankId: zone.tankId,
        tankName: tank?.name ?? { en: zone.tankId, hi: zone.tankId },
        plantId: tank?.plantId ?? null,
        deficitFraction: az.deficitFraction,
        minHours,
        expectedHours,
        maxHours,
        estimatedExpectedAt: new Date(baseMs + expectedHours * HOUR_MS).toISOString(),
        estimatedMaxAt: new Date(baseMs + maxHours * HOUR_MS).toISOString(),
        isTailEnd,
        confidenceBand: zoneConfidence,
        provenance: 'MODEL_OUTPUT' as const,
      };
    })
    .filter((w): w is ZoneRecoveryWindow => w !== null)
    .sort((a, b) => a.expectedHours - b.expectedHours || compareAscii(a.zoneId, b.zoneId));

  const overallMinHours =
    zoneWindows.length > 0
      ? Math.min(...zoneWindows.map((z) => z.minHours))
      : round1(pressExpected + 1);
  const overallExpectedHours =
    zoneWindows.length > 0
      ? Math.max(...zoneWindows.map((z) => z.expectedHours))
      : round1(lastTankExpected + 2);
  const overallMaxHours =
    zoneWindows.length > 0
      ? Math.max(...zoneWindows.map((z) => z.maxHours))
      : round1(lastTankMax + 3.5);

  const milestones: RecoveryMilestone[] = [
    {
      stage: 'repair',
      order: 1,
      label: { en: 'Repair / Power Restoration', hi: 'मरम्मत / बिजली बहाली' },
      detail: {
        en: `Isolate fault, complete mechanical or feeder work (${repairMin}–${repairMax}h range).`,
        hi: `खराबी अलग करना और यांत्रिक या बिजली फीडर मरम्मत (${repairMin}–${repairMax} घंटे)।`,
      },
      startHours: 0,
      expectedHours: repairExpected,
      endHours: repairMax,
      provenance: 'MODEL_OUTPUT',
    },
    {
      stage: 'pressurization',
      order: 2,
      label: { en: 'Rising Main Pressurization', hi: 'राइजिंग मेन प्रेशर बनाना' },
      detail: {
        en: 'Gradual pumping restart and air-release venting along primary mains.',
        hi: 'मुख्य पाइपलाइन में धीरे-धीरे पंपिंग शुरू करना और एयर-लॉक निकालना।',
      },
      startHours: pressStart,
      expectedHours: pressExpected,
      endHours: pressMax,
      provenance: 'MODEL_OUTPUT',
    },
    {
      stage: 'tank_refill',
      order: 3,
      label: { en: 'Overhead Tank Refilling', hi: 'ओवरहेड टंकी भराव' },
      detail: {
        en: `Sequential refill of ${tankRefillOrder.length} affected overhead tank(s) by capacity & linkage.`,
        hi: `क्षमता व जुड़ाव के अनुसार ${tankRefillOrder.length} प्रभावित ओवरहेड टंकियों का क्रमिक भराव।`,
      },
      startHours: pressExpected,
      expectedHours: lastTankExpected,
      endHours: lastTankMax,
      provenance: 'MODEL_OUTPUT',
    },
    {
      stage: 'tail_end_restoration',
      order: 4,
      label: { en: 'Locality / Tail-End Restoration', hi: 'मोहल्ला / अंतिम छोर बहाली' },
      detail: {
        en: `First zones ~${overallMinHours}h; expected completion ~${overallExpectedHours}h; tail-end up to ~${overallMaxHours}h.`,
        hi: `शुरुआती क्षेत्र ~${overallMinHours} घंटे; संभावित पूर्णता ~${overallExpectedHours} घंटे; अंतिम छोर ~${overallMaxHours} घंटे तक।`,
      },
      startHours: overallMinHours,
      expectedHours: overallExpectedHours,
      endHours: overallMaxHours,
      provenance: 'MODEL_OUTPUT',
    },
  ];

  return {
    evaluatedAt,
    hasActiveDisruption: true,
    repairHours,
    milestones,
    tankRefillOrder,
    zoneWindows,
    overallMinHours,
    overallExpectedHours,
    overallMaxHours,
    confidenceBand,
    disclaimer: DEFAULT_DISCLAIMER,
    provenance: 'MODEL_OUTPUT',
  };
}

/**
 * Simplified citizen-facing expected recovery window for a pinned locality.
 * Checks for an active/unconfirmed public incident affecting the zone's tank first;
 * falls back to an active What-If scenario if passed, or a transparent baseline
 * hypothetical disruption estimate so citizens can inspect recovery stages anytime.
 */
export function estimateZoneRecoveryWindow(
  data: DatasetBundle,
  zoneId: string,
  now: Date | number | string,
  repairHoursOverride = 6,
  activeScenario?: SimulationScenario,
): CitizenZoneRecoveryEstimate | null {
  const zone = data.zones.find((z) => z.id === zoneId);
  if (!zone) return null;

  const tank = data.tanks.find((t) => t.id === zone.tankId);

  // 1. Check active (reported or unconfirmed) public incident touching this tank
  const matchingIncidents = data.incidents
    .filter((inc) => inc.affectedTankIds.includes(zone.tankId))
    .slice()
    .sort((a, b) => Date.parse(b.lastReportedAt) - Date.parse(a.lastReportedAt));

  const latestActive = matchingIncidents.find((inc) => {
    const status = deriveStatus(inc, now);
    return status === 'reported' || status === 'unconfirmed';
  });

  if (latestActive) {
    const incScenario: SimulationScenario = {
      failedPlantIds: latestActive.affectedPlantIds,
      failedTankIds:
        latestActive.affectedPlantIds.length === 0 ? latestActive.affectedTankIds : [],
      cutEdgeIds: [],
      outageHours: 24,
      availableTankerCount: data.tankers.length,
      tripsPerTanker: 3,
      targetLitresPerPerson: 15,
    };
    const sim = simulateRecoveryTimeline(data, incScenario, now, repairHoursOverride);
    const zoneWin = sim.zoneWindows.find((w) => w.zoneId === zone.id);
    if (zoneWin) {
      return {
        zoneId: zone.id,
        zoneName: zone.name,
        sourceMode: 'active_incident',
        incidentId: latestActive.id,
        repairHours: sim.repairHours,
        minHours: zoneWin.minHours,
        expectedHours: zoneWin.expectedHours,
        maxHours: zoneWin.maxHours,
        confidenceBand: zoneWin.confidenceBand,
        milestones: sim.milestones,
        disclaimer: DEFAULT_DISCLAIMER,
        provenance: 'MODEL_OUTPUT',
      };
    }
  }

  // 2. Check active admin What-If scenario if it impacts this zone
  if (activeScenario) {
    const sim = simulateRecoveryTimeline(data, activeScenario, now, repairHoursOverride);
    const zoneWin = sim.zoneWindows.find((w) => w.zoneId === zone.id);
    if (zoneWin) {
      return {
        zoneId: zone.id,
        zoneName: zone.name,
        sourceMode: 'what_if_scenario',
        incidentId: null,
        repairHours: sim.repairHours,
        minHours: zoneWin.minHours,
        expectedHours: zoneWin.expectedHours,
        maxHours: zoneWin.maxHours,
        confidenceBand: zoneWin.confidenceBand,
        milestones: sim.milestones,
        disclaimer: DEFAULT_DISCLAIMER,
        provenance: 'MODEL_OUTPUT',
      };
    }
  }

  // 3. Baseline hypothetical single-tank/plant outage guide for citizen preparedness
  const baselineScenario: SimulationScenario = {
    failedPlantIds: tank?.plantId ? [tank.plantId] : [],
    failedTankIds: tank?.plantId ? [] : [zone.tankId],
    cutEdgeIds: [],
    outageHours: 18,
    availableTankerCount: data.tankers.length,
    tripsPerTanker: 3,
    targetLitresPerPerson: 15,
  };
  const sim = simulateRecoveryTimeline(data, baselineScenario, now, repairHoursOverride);
  const zoneWin = sim.zoneWindows.find((w) => w.zoneId === zone.id);

  return {
    zoneId: zone.id,
    zoneName: zone.name,
    sourceMode: 'baseline_hypothetical',
    incidentId: null,
    repairHours: sim.repairHours,
    minHours: zoneWin?.minHours ?? sim.overallMinHours,
    expectedHours: zoneWin?.expectedHours ?? sim.overallExpectedHours,
    maxHours: zoneWin?.maxHours ?? sim.overallMaxHours,
    confidenceBand: zoneWin?.confidenceBand ?? sim.confidenceBand,
    milestones: sim.milestones,
    disclaimer: DEFAULT_DISCLAIMER,
    provenance: 'MODEL_OUTPUT',
  };
}
