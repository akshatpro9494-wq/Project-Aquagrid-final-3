import type {
  DatasetBundle,
  Edge,
  LocalizedText,
  Plant,
  Provenance,
  Tank,
  Zone,
} from '../data/types';

export type NodeType = 'plant' | 'tank' | 'zone';
export type RootCauseType = 'plant' | 'tank' | 'edge';

export interface IndexedEdge {
  id: string;
  from: string;
  to: string;
  fromType: NodeType;
  toType: NodeType;
  provenance: Provenance;
}

export interface DependencyGraph {
  plants: Map<string, Plant>;
  tanks: Map<string, Tank>;
  zones: Map<string, Zone>;
  edges: Map<string, IndexedEdge>;
  outgoing: Map<string, IndexedEdge[]>;
  incoming: Map<string, IndexedEdge[]>;
  tanksByPlant: Map<string, string[]>;
  unlinkedTankIds: string[];
  zonesByTank: Map<string, string[]>;
}

export interface EdgeCutRef {
  from: string;
  to: string;
}

export interface CascadeDisruptions {
  /** Plant IDs completely offline (equivalent to capacityFactor = 0). */
  failedPlantIds?: readonly string[];
  /** Partial or full plant capacity factors keyed by plantId (0 = offline, 1 = normal). */
  plantCapacityFactors?: Readonly<Record<string, number>>;
  /** Tank IDs completely offline (equivalent to capacityFactor = 0). */
  failedTankIds?: readonly string[];
  /** Partial or full tank capacity factors keyed by tankId (0 = offline, 1 = normal). */
  tankCapacityFactors?: Readonly<Record<string, number>>;
  /** Cut edges expressed as canonical IDs (`"${from}->${to}"`). */
  cutEdgeIds?: readonly string[];
  /** Cut edges expressed as `{ from, to }` pairs. */
  cutEdges?: readonly EdgeCutRef[];
}

export interface RootCausePath {
  rootCauseType: RootCauseType;
  rootCauseId: string;
  /** Ordered node IDs along the failure path (from upstream cause to impacted node). */
  nodeIds: string[];
  /** Ordered canonical edge IDs traversed along this path. */
  edgeIds: string[];
  /** Bilingual explanation for why the downstream node is impacted. */
  explanation: LocalizedText;
}

export interface AffectedPlantNode {
  id: string;
  name: LocalizedText;
  capacityMld: number;
  capacityFactor: number;
  capacityLostMld: number;
  deficitFraction: number;
  severity: number;
  depth: 0;
  sourceProvenance: Provenance;
  provenance: 'MODEL_OUTPUT';
}

export interface AffectedTankNode {
  id: string;
  name: LocalizedText;
  plantId: string | null;
  supplyFactor: number;
  deficitFraction: number;
  severity: number;
  /** 0 if directly failed/degraded, 1 if impacted by upstream plant or cut edge. */
  depth: 0 | 1;
  directFailure: boolean;
  upstreamCauseIds: string[];
  explanationPaths: RootCausePath[];
  sourceProvenance: Provenance;
  provenance: 'MODEL_OUTPUT';
}

export interface AffectedZoneNode {
  id: string;
  name: LocalizedText;
  tankId: string;
  estimatedPopulation: number;
  supplyFactor: number;
  deficitFraction: number;
  severity: number;
  /** 1 if caused by direct tank failure or tank->zone cut; 2 if cascaded from plant/plant->tank cut. */
  depth: 1 | 2;
  upstreamCauseIds: string[];
  explanationPaths: RootCausePath[];
  sourceProvenance: Provenance;
  provenance: 'MODEL_OUTPUT';
}

export interface CascadeTotals {
  affectedPlantCount: number;
  affectedTankCount: number;
  affectedZoneCount: number;
  estimatedAffectedPopulation: number;
  deficitWeightedPopulation: number;
  totalPlantCapacityLostMld: number;
  activeAffectedEdgeCount: number;
  provenance: 'MODEL_OUTPUT';
}

export interface CascadeResult {
  affectedPlants: AffectedPlantNode[];
  affectedTanks: AffectedTankNode[];
  affectedZones: AffectedZoneNode[];
  activeEdgeIds: string[];
  cutEdgeIds: string[];
  /** Lookup maps by ID for quick consumer access. */
  plantById: Record<string, AffectedPlantNode>;
  tankById: Record<string, AffectedTankNode>;
  zoneById: Record<string, AffectedZoneNode>;
  totals: CascadeTotals;
  provenance: 'MODEL_OUTPUT';
}

const DEFICIT_EPSILON = 1e-9;

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 1;
  }
  if (value <= 0) {
    return 0;
  }
  if (value >= 1) {
    return 1;
  }
  return value;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Canonical deterministic edge identifier since seed `Edge` records only store `from` and `to`.
 */
export function makeEdgeId(from: string, to: string): string {
  return `${from}->${to}`;
}

/**
 * Deterministic, strictly monotonic severity mapping (`>= 1`) from supply deficit fraction (`0..1`).
 * A full outage (`deficit = 1`) maps to `3.0`; partial outages scale linearly inside `(1, 3)`.
 */
export function computeSeverityFromDeficit(deficitFraction: number): number {
  const d = clamp01(deficitFraction);
  if (d <= DEFICIT_EPSILON) {
    return 1;
  }
  return roundTo(1 + 2 * d, 4);
}

/**
 * Build an indexed plant -> tank -> zone directed graph.
 * Incorporates explicit `edges` plus implicit `tank.plantId -> tank.id` and `zone.tankId -> zone.id` links.
 * Tanks with `plantId: null` (e.g., Cantonment / Sadar area) are indexed cleanly in `unlinkedTankIds`.
 */
export function buildDependencyGraph(
  input: Pick<DatasetBundle, 'plants' | 'tanks' | 'zones' | 'edges'>,
): DependencyGraph {
  const plants = new Map<string, Plant>();
  const tanks = new Map<string, Tank>();
  const zones = new Map<string, Zone>();
  const edges = new Map<string, IndexedEdge>();
  const outgoing = new Map<string, IndexedEdge[]>();
  const incoming = new Map<string, IndexedEdge[]>();
  const tanksByPlant = new Map<string, string[]>();
  const zonesByTank = new Map<string, string[]>();

  const getNodeType = (id: string): NodeType | null => {
    if (plants.has(id)) return 'plant';
    if (tanks.has(id)) return 'tank';
    if (zones.has(id)) return 'zone';
    return null;
  };

  for (const plant of input.plants) {
    plants.set(plant.id, plant);
    outgoing.set(plant.id, []);
    incoming.set(plant.id, []);
    tanksByPlant.set(plant.id, []);
  }

  for (const tank of input.tanks) {
    tanks.set(tank.id, tank);
    outgoing.set(tank.id, []);
    incoming.set(tank.id, []);
    zonesByTank.set(tank.id, []);
  }

  for (const zone of input.zones) {
    zones.set(zone.id, zone);
    outgoing.set(zone.id, []);
    incoming.set(zone.id, []);
  }

  const addEdge = (edge: Edge): void => {
    const fromType = getNodeType(edge.from);
    const toType = getNodeType(edge.to);
    if (!fromType || !toType) {
      return;
    }
    const id = makeEdgeId(edge.from, edge.to);
    if (edges.has(id)) {
      return;
    }
    const indexed: IndexedEdge = {
      id,
      from: edge.from,
      to: edge.to,
      fromType,
      toType,
      provenance: edge.provenance,
    };
    edges.set(id, indexed);
    outgoing.get(edge.from)?.push(indexed);
    incoming.get(edge.to)?.push(indexed);
  };

  for (const edge of input.edges) {
    addEdge(edge);
  }

  // Supplement implicit links from tank.plantId and zone.tankId without duplicating explicit edges.
  for (const tank of input.tanks) {
    if (tank.plantId !== null && plants.has(tank.plantId)) {
      addEdge({ from: tank.plantId, to: tank.id, provenance: 'SYNTHETIC' });
    }
  }

  for (const zone of input.zones) {
    if (tanks.has(zone.tankId)) {
      addEdge({ from: zone.tankId, to: zone.id, provenance: 'SYNTHETIC' });
    }
  }

  // Sort adjacency lists deterministically and populate convenience lookup indices.
  for (const list of outgoing.values()) {
    list.sort((a, b) => compareAscii(a.to, b.to) || compareAscii(a.id, b.id));
  }
  for (const list of incoming.values()) {
    list.sort((a, b) => compareAscii(a.from, b.from) || compareAscii(a.id, b.id));
  }

  const unlinkedTankIds: string[] = [];
  for (const tank of input.tanks) {
    const incomingPlants = (incoming.get(tank.id) ?? []).filter((e) => e.fromType === 'plant');
    if (incomingPlants.length === 0) {
      unlinkedTankIds.push(tank.id);
    } else {
      for (const edge of incomingPlants) {
        const list = tanksByPlant.get(edge.from);
        if (list && !list.includes(tank.id)) {
          list.push(tank.id);
        }
      }
    }
  }
  unlinkedTankIds.sort(compareAscii);

  for (const list of tanksByPlant.values()) {
    list.sort(compareAscii);
  }

  for (const zone of input.zones) {
    const incomingTanks = (incoming.get(zone.id) ?? []).filter((e) => e.fromType === 'tank');
    for (const edge of incomingTanks) {
      const list = zonesByTank.get(edge.from);
      if (list && !list.includes(zone.id)) {
        list.push(zone.id);
      }
    }
  }

  for (const list of zonesByTank.values()) {
    list.sort(compareAscii);
  }

  return {
    plants,
    tanks,
    zones,
    edges,
    outgoing,
    incoming,
    tanksByPlant,
    unlinkedTankIds,
    zonesByTank,
  };
}

function dedupeAndSortPaths(paths: RootCausePath[]): RootCausePath[] {
  const seen = new Set<string>();
  const unique: RootCausePath[] = [];
  for (const p of paths) {
    const key = `${p.rootCauseType}|${p.rootCauseId}|${p.nodeIds.join('>')}|${p.edgeIds.join(',')}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(p);
    }
  }
  unique.sort(
    (a, b) =>
      compareAscii(a.rootCauseType, b.rootCauseType) ||
      compareAscii(a.rootCauseId, b.rootCauseId) ||
      compareAscii(a.nodeIds.join('>'), b.nodeIds.join('>')),
  );
  return unique;
}

/**
 * Trace downstream supply disruption propagation across plant -> tank -> zone links.
 * Completely deterministic and safe for tanks with `plantId: null`.
 */
export function runCascade(
  graph: DependencyGraph,
  disruptions: CascadeDisruptions = {},
): CascadeResult {
  const failedPlantSet = new Set(disruptions.failedPlantIds ?? []);
  const failedTankSet = new Set(disruptions.failedTankIds ?? []);
  const cutEdgeSet = new Set<string>(disruptions.cutEdgeIds ?? []);

  for (const ref of disruptions.cutEdges ?? []) {
    cutEdgeSet.add(makeEdgeId(ref.from, ref.to));
  }

  // Keep only cut edges that actually exist in the graph for reporting.
  const activeCutEdgeIds = Array.from(cutEdgeSet)
    .filter((id) => graph.edges.has(id))
    .sort(compareAscii);
  const activeEdgeSet = new Set<string>();

  // Step 0: Plants (depth = 0)
  const plantSupplyFactor = new Map<string, number>();
  const affectedPlants: AffectedPlantNode[] = [];
  const plantById: Record<string, AffectedPlantNode> = {};

  const sortedPlantIds = Array.from(graph.plants.keys()).sort(compareAscii);
  for (const plantId of sortedPlantIds) {
    const plant = graph.plants.get(plantId)!;
    let factor = 1;
    if (
      disruptions.plantCapacityFactors &&
      Object.prototype.hasOwnProperty.call(disruptions.plantCapacityFactors, plantId)
    ) {
      factor = clamp01(disruptions.plantCapacityFactors[plantId]);
    }
    if (failedPlantSet.has(plantId)) {
      factor = 0;
    }
    plantSupplyFactor.set(plantId, factor);

    const deficit = roundTo(1 - factor, 6);
    if (deficit > DEFICIT_EPSILON) {
      const node: AffectedPlantNode = {
        id: plant.id,
        name: plant.name,
        capacityMld: plant.capacityMld,
        capacityFactor: roundTo(factor, 6),
        capacityLostMld: roundTo(plant.capacityMld * deficit, 4),
        deficitFraction: deficit,
        severity: computeSeverityFromDeficit(deficit),
        depth: 0,
        sourceProvenance: plant.provenance,
        provenance: 'MODEL_OUTPUT',
      };
      affectedPlants.push(node);
      plantById[plant.id] = node;
    }
  }

  // Step 1: Tanks (depth = 0 if directly disrupted, depth = 1 if upstream-disrupted)
  const tankSupplyFactor = new Map<string, number>();
  const affectedTanks: AffectedTankNode[] = [];
  const tankById: Record<string, AffectedTankNode> = {};

  const sortedTankIds = Array.from(graph.tanks.keys()).sort(compareAscii);
  for (const tankId of sortedTankIds) {
    const tank = graph.tanks.get(tankId)!;
    let directFactor = 1;
    if (
      disruptions.tankCapacityFactors &&
      Object.prototype.hasOwnProperty.call(disruptions.tankCapacityFactors, tankId)
    ) {
      directFactor = clamp01(disruptions.tankCapacityFactors[tankId]);
    }
    if (failedTankSet.has(tankId)) {
      directFactor = 0;
    }
    const directFailure = 1 - directFactor > DEFICIT_EPSILON;

    const incomingPlantEdges = (graph.incoming.get(tankId) ?? []).filter(
      (e) => e.fromType === 'plant',
    );

    const paths: RootCausePath[] = [];
    let upstreamFactor = 1;

    if (incomingPlantEdges.length > 0) {
      const weights = incomingPlantEdges.map((edge) => {
        const plant = graph.plants.get(edge.from);
        return plant && plant.capacityMld > 0 ? plant.capacityMld : 1;
      });
      const totalWeight = weights.reduce((acc, w) => acc + w, 0);
      let deliveredWeight = 0;

      incomingPlantEdges.forEach((edge, idx) => {
        const weight = weights[idx];
        const plant = graph.plants.get(edge.from)!;
        if (cutEdgeSet.has(edge.id)) {
          activeEdgeSet.add(edge.id);
          paths.push({
            rootCauseType: 'edge',
            rootCauseId: edge.id,
            nodeIds: [edge.from, tank.id],
            edgeIds: [edge.id],
            explanation: {
              en: `Supply line from ${plant.name.en} to ${tank.name.en} tank is disrupted.`,
              hi: `${plant.name.hi} से ${tank.name.hi} टंकी की आपूर्ति लाइन बाधित है।`,
            },
          });
        } else {
          const pFactor = plantSupplyFactor.get(edge.from) ?? 1;
          deliveredWeight += weight * pFactor;
          if (1 - pFactor > DEFICIT_EPSILON) {
            activeEdgeSet.add(edge.id);
            const pctLoss = Math.round((1 - pFactor) * 100);
            paths.push({
              rootCauseType: 'plant',
              rootCauseId: plant.id,
              nodeIds: [plant.id, tank.id],
              edgeIds: [edge.id],
              explanation: {
                en:
                  pctLoss >= 100
                    ? `${plant.name.en} treatment plant is offline, affecting ${tank.name.en} tank.`
                    : `${plant.name.en} treatment plant capacity reduced by ${pctLoss}%, affecting ${tank.name.en} tank.`,
                hi:
                  pctLoss >= 100
                    ? `${plant.name.hi} जल संयंत्र बंद है, जिससे ${tank.name.hi} टंकी प्रभावित है।`
                    : `${plant.name.hi} जल संयंत्र की क्षमता ${pctLoss}% कम है, जिससे ${tank.name.hi} टंकी प्रभावित है।`,
              },
            });
          }
        }
      });

      upstreamFactor = totalWeight > 0 ? deliveredWeight / totalWeight : 1;
    }

    if (directFailure) {
      const pctLoss = Math.round((1 - directFactor) * 100);
      paths.push({
        rootCauseType: 'tank',
        rootCauseId: tank.id,
        nodeIds: [tank.id],
        edgeIds: [],
        explanation: {
          en:
            pctLoss >= 100
              ? `${tank.name.en} overhead tank is reported offline.`
              : `${tank.name.en} overhead tank output reduced by ${pctLoss}%.`,
          hi:
            pctLoss >= 100
              ? `${tank.name.hi} टंकी बंद है।`
              : `${tank.name.hi} टंकी का प्रवाह ${pctLoss}% कम है।`,
        },
      });
    }

    const effectiveFactor = clamp01(upstreamFactor * directFactor);
    tankSupplyFactor.set(tankId, effectiveFactor);

    const deficit = roundTo(1 - effectiveFactor, 6);
    if (deficit > DEFICIT_EPSILON) {
      const sortedPaths = dedupeAndSortPaths(paths);
      const upstreamCauseIds = Array.from(
        new Set(sortedPaths.map((p) => p.rootCauseId)),
      ).sort(compareAscii);

      const node: AffectedTankNode = {
        id: tank.id,
        name: tank.name,
        plantId: tank.plantId,
        supplyFactor: roundTo(effectiveFactor, 6),
        deficitFraction: deficit,
        severity: computeSeverityFromDeficit(deficit),
        depth: directFailure ? 0 : 1,
        directFailure,
        upstreamCauseIds,
        explanationPaths: sortedPaths,
        sourceProvenance: tank.provenance,
        provenance: 'MODEL_OUTPUT',
      };
      affectedTanks.push(node);
      tankById[tank.id] = node;
    }
  }

  // Step 2: Zones (depth = 1 if tank direct failure or tank->zone cut; depth = 2 if cascaded from plant/plant->tank cut)
  const affectedZones: AffectedZoneNode[] = [];
  const zoneById: Record<string, AffectedZoneNode> = {};

  const sortedZoneIds = Array.from(graph.zones.keys()).sort(compareAscii);
  for (const zoneId of sortedZoneIds) {
    const zone = graph.zones.get(zoneId)!;
    const incomingTankEdges = (graph.incoming.get(zoneId) ?? []).filter(
      (e) => e.fromType === 'tank',
    );
    if (incomingTankEdges.length === 0) {
      continue;
    }

    const weights = incomingTankEdges.map((edge) => {
      const tank = graph.tanks.get(edge.from);
      return tank && tank.syntheticCapacityMl > 0 ? tank.syntheticCapacityMl : 1;
    });
    const totalWeight = weights.reduce((acc, w) => acc + w, 0);
    let deliveredWeight = 0;

    const zonePaths: RootCausePath[] = [];
    let minDepth: 1 | 2 = 2;

    incomingTankEdges.forEach((edge, idx) => {
      const weight = weights[idx];
      const tank = graph.tanks.get(edge.from)!;

      if (cutEdgeSet.has(edge.id)) {
        activeEdgeSet.add(edge.id);
        minDepth = 1;
        zonePaths.push({
          rootCauseType: 'edge',
          rootCauseId: edge.id,
          nodeIds: [tank.id, zone.id],
          edgeIds: [edge.id],
          explanation: {
            en: `Distribution link from ${tank.name.en} tank to ${zone.name.en} is disrupted.`,
            hi: `${tank.name.hi} टंकी से ${zone.name.hi} की वितरण लाइन बाधित है।`,
          },
        });
      } else {
        const tFactor = tankSupplyFactor.get(edge.from) ?? 1;
        deliveredWeight += weight * tFactor;
        const affectedTank = tankById[edge.from];
        if (affectedTank && 1 - tFactor > DEFICIT_EPSILON) {
          activeEdgeSet.add(edge.id);
          const candidateDepth: 1 | 2 = affectedTank.depth === 0 ? 1 : 2;
          if (candidateDepth < minDepth) {
            minDepth = candidateDepth;
          }
          for (const parentPath of affectedTank.explanationPaths) {
            zonePaths.push({
              rootCauseType: parentPath.rootCauseType,
              rootCauseId: parentPath.rootCauseId,
              nodeIds: [...parentPath.nodeIds, zone.id],
              edgeIds: [...parentPath.edgeIds, edge.id],
              explanation: {
                en: `${parentPath.explanation.en} This tank supplies ${zone.name.en}.`,
                hi: `${parentPath.explanation.hi} यह टंकी ${zone.name.hi} को पानी पहुंचाती है।`,
              },
            });
          }
        }
      }
    });

    const effectiveFactor = totalWeight > 0 ? clamp01(deliveredWeight / totalWeight) : 1;
    const deficit = roundTo(1 - effectiveFactor, 6);

    if (deficit > DEFICIT_EPSILON) {
      const sortedPaths = dedupeAndSortPaths(zonePaths);
      const upstreamCauseIds = Array.from(
        new Set(sortedPaths.map((p) => p.rootCauseId)),
      ).sort(compareAscii);

      const node: AffectedZoneNode = {
        id: zone.id,
        name: zone.name,
        tankId: zone.tankId,
        estimatedPopulation: zone.estimatedPopulation,
        supplyFactor: roundTo(effectiveFactor, 6),
        deficitFraction: deficit,
        severity: computeSeverityFromDeficit(deficit),
        depth: minDepth,
        upstreamCauseIds,
        explanationPaths: sortedPaths,
        sourceProvenance: zone.provenance,
        provenance: 'MODEL_OUTPUT',
      };
      affectedZones.push(node);
      zoneById[zone.id] = node;
    }
  }

  const activeEdgeIds = Array.from(activeEdgeSet).sort(compareAscii);
  const estimatedAffectedPopulation = affectedZones.reduce(
    (sum, z) => sum + Math.max(0, z.estimatedPopulation),
    0,
  );
  const deficitWeightedPopulation = Math.round(
    affectedZones.reduce(
      (sum, z) => sum + Math.max(0, z.estimatedPopulation) * z.deficitFraction,
      0,
    ),
  );
  const totalPlantCapacityLostMld = roundTo(
    affectedPlants.reduce((sum, p) => sum + p.capacityLostMld, 0),
    4,
  );

  return {
    affectedPlants,
    affectedTanks,
    affectedZones,
    activeEdgeIds,
    cutEdgeIds: activeCutEdgeIds,
    plantById,
    tankById,
    zoneById,
    totals: {
      affectedPlantCount: affectedPlants.length,
      affectedTankCount: affectedTanks.length,
      affectedZoneCount: affectedZones.length,
      estimatedAffectedPopulation,
      deficitWeightedPopulation,
      totalPlantCapacityLostMld,
      activeAffectedEdgeCount: activeEdgeIds.length,
      provenance: 'MODEL_OUTPUT',
    },
    provenance: 'MODEL_OUTPUT',
  };
}
