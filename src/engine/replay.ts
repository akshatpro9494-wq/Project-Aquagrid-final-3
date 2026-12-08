import type {
  DatasetBundle,
  Incident,
  IncidentSource,
  LocalizedText,
  SupplyStatus,
} from '../data/types';
import {
  DEFAULT_TARGET_LITRES_PER_PERSON,
  allocateNeedWeighted,
  buildAllocationZoneInputs,
  type AllocationResult,
} from './allocation';
import {
  buildDependencyGraph,
  makeEdgeId,
  runCascade,
  type CascadeResult,
} from './cascade';
import { deriveStatus } from './status';

export const RAMNAGRA_VALVE_INCIDENT_ID = 'inc-ramnagra-valve-2026-09-25';
export const RAMNAGRA_SECOND_LEAK_INCIDENT_ID = 'inc-ramnagra-second-leak-2026-09-27';

export type ReplayPhase = 'announcement' | 'outage' | 'unconfirmed_second_leak';

export interface ReplayPopulationEstimate {
  value: number;
  provenance: 'MODEL_OUTPUT';
}

export interface ReplayFrame {
  id: string;
  index: number;
  phase: ReplayPhase;
  /** ISO-8601 timestamp with India Standard Time offset (+05:30). Strictly 25–27 Sep 2026. */
  timestamp: string;
  title: LocalizedText;
  caption: LocalizedText;
  incidentIds: string[];
  sources: IncidentSource[];
  /** Node-level statuses at this exact replay timestamp (never labels any node "water available"). */
  activeNodeStatuses: Record<string, SupplyStatus>;
  /** Documented Ramnagra-fed tanks referenced in the incident notices for this frame. */
  referencedTankIds: string[];
  cascade: CascadeResult;
  /** Modeled estimate of residents in referenced/impacted zones (`SYNTHETIC` populations aggregated). */
  affectedPopulationEstimate: ReplayPopulationEstimate;
  /** Recommended need-weighted tanker allocation preview for this frame (`MODEL_OUTPUT`). */
  recommendedAllocation: AllocationResult;
  factProvenance: 'VERIFIED_PUBLIC';
  provenance: 'MODEL_OUTPUT';
}

function dedupeSources(incidents: readonly Incident[]): IncidentSource[] {
  const seen = new Set<string>();
  const sources: IncidentSource[] = [];
  for (const inc of incidents) {
    for (const src of inc.sources) {
      const key = `${src.name}|${src.url}|${src.publishedAt}`;
      if (!seen.has(key)) {
        seen.add(key);
        sources.push(src);
      }
    }
  }
  return sources;
}

function buildBaselineStatuses(data: DatasetBundle): Record<string, SupplyStatus> {
  const map: Record<string, SupplyStatus> = {};
  for (const p of data.plants) map[p.id] = 'no_recent_report';
  for (const t of data.tanks) map[t.id] = 'no_recent_report';
  for (const z of data.zones) map[z.id] = 'no_recent_report';
  return map;
}

function assignTankAndZoneStatuses(
  statuses: Record<string, SupplyStatus>,
  data: DatasetBundle,
  tankIds: readonly string[],
  status: SupplyStatus,
): void {
  const tankSet = new Set(tankIds);
  for (const tankId of tankIds) {
    statuses[tankId] = status;
  }
  for (const zone of data.zones) {
    if (tankSet.has(zone.tankId)) {
      statuses[zone.id] = status;
    }
  }
}

/**
 * Deterministic timeline replay strictly covering the documented 25–27 September 2026
 * Ramnagra rising-main crisis. Never invents events outside 25–27 Sep 2026 (no 28 Sep frame).
 */
export function getReplayFrames(data: DatasetBundle): ReplayFrame[] {
  const graph = buildDependencyGraph(data);

  const valveIncident =
    data.incidents.find((i) => i.id === RAMNAGRA_VALVE_INCIDENT_ID) ?? null;
  const secondLeakIncident =
    data.incidents.find((i) => i.id === RAMNAGRA_SECOND_LEAK_INCIDENT_ID) ?? null;

  const valveTankIds = valveIncident
    ? valveIncident.affectedTankIds.filter((id) => graph.tanks.has(id))
    : [];
  const secondLeakTankIds = secondLeakIncident
    ? secondLeakIncident.affectedTankIds.filter((id) => graph.tanks.has(id))
    : valveTankIds;

  const zoneByTankId = new Map(data.zones.map((z) => [z.tankId, z]));

  const risingMainEdgeIdsFor = (tankIds: readonly string[]): string[] =>
    tankIds
      .map((tankId) => makeEdgeId('ramnagra', tankId))
      .filter((edgeId) => graph.edges.has(edgeId));

  // Frame 1: 25 Sep 2026 — Announcement (planned repair notice; suspension begins 26 Sep evening)
  const ts1 = '2026-09-25T12:00:00+05:30';
  const statuses1 = buildBaselineStatuses(data);
  const valveStatusAt1 = deriveStatus(valveIncident, ts1);
  if (graph.plants.has('ramnagra')) {
    statuses1['ramnagra'] = valveStatusAt1;
  }
  assignTankAndZoneStatuses(statuses1, data, valveTankIds, valveStatusAt1);

  // Supply has not been shut off yet during the announcement notice, so active outage cascade is empty.
  const cascade1 = runCascade(graph, {});
  const announcedZones = valveTankIds
    .map((tid) => zoneByTankId.get(tid))
    .filter((z): z is NonNullable<typeof z> => Boolean(z));
  const announcedPop = announcedZones.reduce(
    (sum, z) => sum + Math.max(0, z.estimatedPopulation),
    0,
  );
  // Pre-positioning tanker preview for the 19 announced tanks (1 round staging preview).
  const allocation1 = allocateNeedWeighted({
    affectedZones: announcedZones.map((zone) => ({
      zone,
      severity: 1.5,
      deficitFraction: 0.25,
    })),
    tankers: data.tankers,
    tripsPerTanker: 1,
    outageHours: 15,
    targetLitresPerPerson: DEFAULT_TARGET_LITRES_PER_PERSON,
  });

  const frame1: ReplayFrame = {
    id: 'ramnagra-2026-09-25-announcement',
    index: 0,
    phase: 'announcement',
    timestamp: ts1,
    title: {
      en: '25 Sep 2026 — Valve Repair Announced',
      hi: '25 सितंबर 2026 — वाल्व मरम्मत की घोषणा',
    },
    caption: {
      en: `A 1200 mm butterfly valve repair on the Ramnagra rising main was announced on 25 Sep 2026. Supply suspension was scheduled from the evening of 26 Sep until the morning of 27 Sep across ${valveTankIds.length} overhead tanks.`,
      hi: `25 सितंबर 2026 को रमनगरा राइजिंग मेन पर 1200 मिमी बटरफ्लाई वाल्व की मरम्मत की घोषणा की गई। ${valveTankIds.length} टंकियों में 26 सितंबर की शाम से 27 सितंबर की सुबह तक जल आपूर्ति बंद रहने की सूचना जारी की गई।`,
    },
    incidentIds: valveIncident ? [valveIncident.id] : [],
    sources: valveIncident ? dedupeSources([valveIncident]) : [],
    activeNodeStatuses: statuses1,
    referencedTankIds: valveTankIds.slice(),
    cascade: cascade1,
    affectedPopulationEstimate: {
      value: announcedPop,
      provenance: 'MODEL_OUTPUT',
    },
    recommendedAllocation: allocation1,
    factProvenance: 'VERIFIED_PUBLIC',
    provenance: 'MODEL_OUTPUT',
  };

  // Frame 2: 26 Sep 2026 (Evening Outage) — Supply suspended across the 19 documented Ramnagra tanks
  const ts2 = '2026-09-26T18:00:00+05:30';
  const statuses2 = buildBaselineStatuses(data);
  const valveStatusAt2 = deriveStatus(valveIncident, ts2);
  if (graph.plants.has('ramnagra')) {
    statuses2['ramnagra'] = valveStatusAt2;
  }
  assignTankAndZoneStatuses(statuses2, data, valveTankIds, valveStatusAt2);

  // Cut the rising-main links feeding the 19 documented tanks so the replay matches the reported tank set.
  const cascade2 = runCascade(graph, {
    cutEdgeIds: risingMainEdgeIdsFor(valveTankIds),
  });
  const allocation2 = allocateNeedWeighted({
    affectedZones: buildAllocationZoneInputs(data.zones, cascade2),
    tankers: data.tankers,
    tripsPerTanker: 2,
    outageHours: 15,
    targetLitresPerPerson: DEFAULT_TARGET_LITRES_PER_PERSON,
  });

  const frame2: ReplayFrame = {
    id: 'ramnagra-2026-09-26-evening-outage',
    index: 1,
    phase: 'outage',
    timestamp: ts2,
    title: {
      en: '26 Sep 2026 — Evening Outage Begins',
      hi: '26 सितंबर 2026 — शाम को आपूर्ति बंद',
    },
    caption: {
      en: `Ramnagra rising-main supply was suspended in the evening of 26 Sep 2026 for valve work, cascading across ${cascade2.totals.affectedTankCount} linked overhead tanks and ${cascade2.totals.affectedZoneCount} service zones.`,
      hi: `वाल्व मरम्मत के लिए 26 सितंबर 2026 की शाम रमनगरा राइजिंग मेन से आपूर्ति बंद की गई, जिसका असर ${cascade2.totals.affectedTankCount} जुड़ी टंकियों और ${cascade2.totals.affectedZoneCount} क्षेत्रों पर पड़ा।`,
    },
    incidentIds: valveIncident ? [valveIncident.id] : [],
    sources: valveIncident ? dedupeSources([valveIncident]) : [],
    activeNodeStatuses: statuses2,
    referencedTankIds: valveTankIds.slice(),
    cascade: cascade2,
    affectedPopulationEstimate: {
      value: cascade2.totals.estimatedAffectedPopulation,
      provenance: 'MODEL_OUTPUT',
    },
    recommendedAllocation: allocation2,
    factProvenance: 'VERIFIED_PUBLIC',
    provenance: 'MODEL_OUTPUT',
  };

  // Frame 3: 27 Sep 2026 (Morning — Expected Restore Unconfirmed & Second Leak)
  // At 09:30 IST on 27 Sep 2026, the valve repair's expectedRestoreAt (09:00 IST) has passed (`unconfirmed`),
  // and the second leak discovered during testing leaves 19 tanks reported empty (`reported`).
  const ts3 = '2026-09-27T09:30:00+05:30';
  const statuses3 = buildBaselineStatuses(data);
  const valveStatusAt3 = deriveStatus(valveIncident, ts3); // 'unconfirmed'
  if (graph.plants.has('ramnagra')) {
    statuses3['ramnagra'] = valveStatusAt3;
  }
  assignTankAndZoneStatuses(statuses3, data, secondLeakTankIds, valveStatusAt3);

  const cascade3 = runCascade(graph, {
    cutEdgeIds: risingMainEdgeIdsFor(secondLeakTankIds),
  });
  const allocation3 = allocateNeedWeighted({
    affectedZones: buildAllocationZoneInputs(data.zones, cascade3),
    tankers: data.tankers,
    tripsPerTanker: 3,
    outageHours: 24,
    targetLitresPerPerson: DEFAULT_TARGET_LITRES_PER_PERSON,
  });

  const frame3Incidents = [valveIncident, secondLeakIncident].filter(
    (inc): inc is Incident => Boolean(inc),
  );

  const frame3: ReplayFrame = {
    id: 'ramnagra-2026-09-27-unconfirmed-second-leak',
    index: 2,
    phase: 'unconfirmed_second_leak',
    timestamp: ts3,
    title: {
      en: '27 Sep 2026 — Restore Unconfirmed & Second Leak',
      hi: '27 सितंबर 2026 — बहाली अपुष्ट और दूसरा रिसाव',
    },
    caption: {
      en: `The scheduled 27 Sep morning restoration window passed without confirmation. A second leak was detected during line testing on 27 Sep 2026, leaving ${cascade3.totals.affectedTankCount} Ramnagra-fed tanks reported empty.`,
      hi: `27 सितंबर की सुबह बहाली की अपेक्षित समय-सीमा बिना पुष्टि के बीत गई। लाइन परीक्षण के दौरान एक दूसरा रिसाव मिला, जिससे रमनगरा से जुड़ी ${cascade3.totals.affectedTankCount} टंकियां खाली रहीं।`,
    },
    incidentIds: frame3Incidents.map((i) => i.id),
    sources: dedupeSources(frame3Incidents),
    activeNodeStatuses: statuses3,
    referencedTankIds: secondLeakTankIds.slice(),
    cascade: cascade3,
    affectedPopulationEstimate: {
      value: cascade3.totals.estimatedAffectedPopulation,
      provenance: 'MODEL_OUTPUT',
    },
    recommendedAllocation: allocation3,
    factProvenance: 'VERIFIED_PUBLIC',
    provenance: 'MODEL_OUTPUT',
  };

  return [frame1, frame2, frame3];
}

/**
 * Safely retrieve a replay frame at `index` (clamped to `[0, frames.length - 1]`).
 * Returns `null` if `frames` is empty.
 */
export function getReplayFrameAt(
  frames: readonly ReplayFrame[],
  index: number,
): ReplayFrame | null {
  if (frames.length === 0) {
    return null;
  }
  if (!Number.isFinite(index)) {
    return frames[0];
  }
  const clamped = Math.max(0, Math.min(frames.length - 1, Math.floor(index)));
  return frames[clamped];
}
