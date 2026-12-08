import type { DatasetBundle } from '../../data/types';
import {
  makeEdgeId,
  type CascadeResult,
  type HeatmapIntensityTier,
  type ResilienceReport,
  type SimulatedDisplayStatus,
} from '../../engine';
import type { Language } from '../../i18n';

export const JABALPUR_CENTER: [number, number] = [79.9339, 23.1815];
export const JABALPUR_DEFAULT_ZOOM = 11.4;

export const BASEMAP_STYLES = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
} as const;

export function getStatusHex(status: SimulatedDisplayStatus, isDark: boolean): string {
  switch (status) {
    case 'reported':
      return isDark ? '#ff6961' : '#d70015';
    case 'unconfirmed':
      return isDark ? '#ffb340' : '#d97706';
    case 'restored':
      return isDark ? '#4cd964' : '#1a7f37';
    case 'simulated':
      return isDark ? '#da8fff' : '#8944ab';
    case 'no_recent_report':
    default:
      return isDark ? '#98989d' : '#6e6e73';
  }
}

export function getTierHex(tier: HeatmapIntensityTier, isDark: boolean): string {
  switch (tier) {
    case 'critical':
      return isDark ? '#ff453a' : '#d70015';
    case 'high':
      return isDark ? '#ff9f0a' : '#d97706';
    case 'moderate':
      return isDark ? '#ffd60a' : '#b58900';
    case 'low':
    default:
      return isDark ? '#30d158' : '#1a7f37';
  }
}

/**
 * Generates an approximate circular polygon around `[lng, lat]` in GeoJSON coordinates.
 * Used purely for illustrative service-area halos (NOT official ward boundaries).
 */
function buildCircleRing(
  lng: number,
  lat: number,
  radiusKm: number,
  steps = 40,
): [number, number][] {
  const ring: [number, number][] = [];
  const latRad = (lat * Math.PI) / 180;
  const dLat = radiusKm / 111.32;
  const dLng = radiusKm / (111.32 * Math.max(0.2, Math.cos(latRad)));

  for (let i = 0; i <= steps; i += 1) {
    const theta = (i / steps) * 2 * Math.PI;
    ring.push([lng + dLng * Math.cos(theta), lat + dLat * Math.sin(theta)]);
  }
  return ring;
}

export type LinkFlowState = 'normal' | 'disrupted' | 'simulated';

export interface MapGeoBundle {
  serviceAreas: GeoJSON.FeatureCollection<GeoJSON.Polygon>;
  dependencyLines: GeoJSON.FeatureCollection<GeoJSON.LineString>;
  nodes: GeoJSON.FeatureCollection<GeoJSON.Point>;
  depot: GeoJSON.FeatureCollection<GeoJSON.Point>;
}

export function buildMapGeoJson(params: {
  data: DatasetBundle;
  language: Language;
  isDark: boolean;
  nodeStatuses: Record<string, SimulatedDisplayStatus>;
  resilience: ResilienceReport | null;
  activeCascade: CascadeResult | null;
  selectedId: string | null;
  /** Staged cascade wave stage (0 = root cause, 1 = tanks & links, 2 = downstream zones). */
  cascadeWaveStage?: 0 | 1 | 2;
  /** True when activeCascade represents a hypothetical admin simulation overlay. */
  isSimulatedOverlay?: boolean;
}): MapGeoBundle {
  const {
    data,
    language,
    isDark,
    nodeStatuses,
    resilience,
    activeCascade,
    selectedId,
    cascadeWaveStage = 2,
    isSimulatedOverlay = false,
  } = params;

  const coordById = new Map<string, [number, number]>();
  for (const p of data.plants) {
    if (p.lat !== null && p.lng !== null) coordById.set(p.id, [p.lng, p.lat]);
  }
  for (const t of data.tanks) {
    if (t.lat !== null && t.lng !== null) coordById.set(t.id, [t.lng, t.lat]);
  }
  for (const z of data.zones) {
    if (z.lat !== null && z.lng !== null) coordById.set(z.id, [z.lng, z.lat]);
  }

  const activeEdgeSet = new Set(activeCascade?.activeEdgeIds ?? []);
  const selectedHighlightEdges = new Set<string>();
  if (selectedId) {
    for (const e of data.edges) {
      if (e.from === selectedId || e.to === selectedId) {
        selectedHighlightEdges.add(makeEdgeId(e.from, e.to));
      }
    }
    const zone = data.zones.find((z) => z.id === selectedId);
    if (zone) {
      const tank = data.tanks.find((t) => t.id === zone.tankId);
      if (tank?.plantId) {
        selectedHighlightEdges.add(makeEdgeId(tank.plantId, tank.id));
      }
    }
  }

  // Approximate shaded service areas around geocoded tanks (radius scales modestly with population).
  const zoneByTank = new Map(data.zones.map((z) => [z.tankId, z]));
  const serviceAreaFeatures: GeoJSON.Feature<GeoJSON.Polygon>[] = [];

  for (const tank of data.tanks) {
    if (tank.lat === null || tank.lng === null) continue;
    const zone = zoneByTank.get(tank.id);
    const status = nodeStatuses[tank.id] ?? 'no_recent_report';
    const isSimulated = status === 'simulated';
    const pop = zone?.estimatedPopulation ?? 15000;
    const radiusKm = Math.max(0.65, Math.min(1.25, 0.55 + pop / 42000));
    const resRecord = resilience?.tankById[tank.id];
    const isSelected = selectedId === tank.id || (zone ? selectedId === zone.id : false);

    const cascadeZone = zone ? activeCascade?.zoneById[zone.id] : undefined;
    const cascadeTank = activeCascade?.tankById[tank.id];
    const inCascade = Boolean(cascadeZone || cascadeTank);
    const waveDepth = cascadeZone
      ? Math.min(2, cascadeZone.depth)
      : cascadeTank
        ? Math.min(2, cascadeTank.depth + 1)
        : -1;
    const waveVisible = !inCascade || waveDepth <= cascadeWaveStage;

    serviceAreaFeatures.push({
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [buildCircleRing(tank.lng, tank.lat, radiusKm)],
      },
      properties: {
        id: tank.id,
        zoneId: zone?.id ?? '',
        nodeType: 'tank',
        status,
        isSimulated: isSimulated ? 1 : 0,
        isSelected: isSelected ? 1 : 0,
        inCascade: inCascade ? 1 : 0,
        waveDepth,
        waveVisible: waveVisible ? 1 : 0,
        color: getStatusHex(status, isDark),
        resilienceColor: resRecord
          ? getTierHex(resRecord.heatmapTier, isDark)
          : getStatusHex('no_recent_report', isDark),
        resilienceScore: resRecord?.score ?? 50,
      },
    });
  }

  // Dependency lines connecting located endpoints.
  // Because Ramnagra's exact plant coords are null, avoid inventing plant coords;
  // draw real edge lines where both ends have resolved coordinates.
  const lineFeatures: GeoJSON.Feature<GeoJSON.LineString>[] = [];
  for (const edge of data.edges) {
    const a = coordById.get(edge.from);
    const b = coordById.get(edge.to);
    if (!a || !b) continue;
    if (a[0] === b[0] && a[1] === b[1]) continue;
    const id = makeEdgeId(edge.from, edge.to);
    const isDisrupted = activeEdgeSet.has(id);
    const isSelectedEdge = selectedHighlightEdges.has(id);
    const linkState: LinkFlowState = isDisrupted
      ? isSimulatedOverlay
        ? 'simulated'
        : 'disrupted'
      : 'normal';
    const waveVisible = !isDisrupted || cascadeWaveStage >= 1;

    lineFeatures.push({
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: [a, b],
      },
      properties: {
        id,
        from: edge.from,
        to: edge.to,
        isDisrupted: isDisrupted ? 1 : 0,
        isSelected: isSelectedEdge ? 1 : 0,
        linkState,
        waveVisible: waveVisible ? 1 : 0,
      },
    });
  }

  // Also add clean visual cluster spine among located Ramnagra-fed tanks only if no plant->tank line exists
  // so Admin/Citizen can toggle dependency network awareness without guessing Ramnagra's coordinates.
  const locatedRamnagraTanks = data.tanks
    .filter((t) => t.plantId === 'ramnagra' && t.lat !== null && t.lng !== null)
    .sort((a, b) => (a.lng ?? 0) - (b.lng ?? 0));
  if (locatedRamnagraTanks.length >= 2 && !coordById.has('ramnagra')) {
    const anyRamnagraAffected =
      Boolean(activeCascade?.plantById['ramnagra']) ||
      locatedRamnagraTanks.some((t) => Boolean(activeCascade?.tankById[t.id]));
    const anyRamnagraSelected =
      selectedId === 'ramnagra' ||
      locatedRamnagraTanks.some(
        (t) => t.id === selectedId || zoneByTank.get(t.id)?.id === selectedId,
      );
    const corridorState: LinkFlowState = anyRamnagraAffected
      ? isSimulatedOverlay
        ? 'simulated'
        : 'disrupted'
      : 'normal';
    const corridorWaveVisible = !anyRamnagraAffected || cascadeWaveStage >= 1;
    for (let i = 0; i < locatedRamnagraTanks.length - 1; i += 1) {
      const curr = locatedRamnagraTanks[i];
      const next = locatedRamnagraTanks[i + 1];
      lineFeatures.push({
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: [
            [curr.lng!, curr.lat!],
            [next.lng!, next.lat!],
          ],
        },
        properties: {
          id: `ramnagra-corridor:${curr.id}->${next.id}`,
          from: curr.id,
          to: next.id,
          isDisrupted: anyRamnagraAffected ? 1 : 0,
          isSelected: anyRamnagraSelected ? 1 : 0,
          isSharedCorridor: 1,
          linkState: corridorState,
          waveVisible: corridorWaveVisible ? 1 : 0,
        },
      });
    }
  }

  // Nodes (plants + tanks with localized labels)
  const nodeFeatures: GeoJSON.Feature<GeoJSON.Point>[] = [];

  for (const plant of data.plants) {
    if (plant.lat === null || plant.lng === null) continue;
    const status = nodeStatuses[plant.id] ?? 'no_recent_report';
    const cascadePlant = activeCascade?.plantById[plant.id];
    const inCascade = Boolean(cascadePlant);
    const waveDepth = cascadePlant ? Math.min(2, cascadePlant.depth) : -1;
    const waveVisible = !inCascade || waveDepth <= cascadeWaveStage;
    nodeFeatures.push({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [plant.lng, plant.lat],
      },
      properties: {
        id: plant.id,
        nodeType: 'plant',
        label: `${plant.name[language]} (${plant.capacityMld} MLD)`,
        status,
        color: getStatusHex(status, isDark),
        isSelected: selectedId === plant.id ? 1 : 0,
        isSimulated: status === 'simulated' ? 1 : 0,
        inCascade: inCascade ? 1 : 0,
        waveDepth,
        waveVisible: waveVisible ? 1 : 0,
      },
    });
  }

  for (const tank of data.tanks) {
    if (tank.lat === null || tank.lng === null) continue;
    const status = nodeStatuses[tank.id] ?? 'no_recent_report';
    const zone = zoneByTank.get(tank.id);
    const resRecord = resilience?.tankById[tank.id];
    const isSelected = selectedId === tank.id || (zone ? selectedId === zone.id : false);
    const cascadeTank = activeCascade?.tankById[tank.id];
    const inCascade = Boolean(cascadeTank);
    const waveDepth = cascadeTank ? Math.min(2, cascadeTank.depth) : -1;
    const waveVisible = !inCascade || waveDepth <= cascadeWaveStage;
    nodeFeatures.push({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [tank.lng, tank.lat],
      },
      properties: {
        id: tank.id,
        zoneId: zone?.id ?? '',
        nodeType: 'tank',
        label: tank.name[language],
        status,
        color: getStatusHex(status, isDark),
        resilienceColor: resRecord
          ? getTierHex(resRecord.heatmapTier, isDark)
          : getStatusHex('no_recent_report', isDark),
        resilienceScore: resRecord?.score ?? 50,
        isSelected: isSelected ? 1 : 0,
        isSimulated: status === 'simulated' ? 1 : 0,
        inCascade: inCascade ? 1 : 0,
        waveDepth,
        waveVisible: waveVisible ? 1 : 0,
      },
    });
  }

  // Tanker depot marker if geocoded
  const depotFeatures: GeoJSON.Feature<GeoJSON.Point>[] = [];
  const depotTanker = data.tankers.find(
    (tk) => tk.depotLat !== null && tk.depotLng !== null,
  );
  if (depotTanker) {
    depotFeatures.push({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [depotTanker.depotLng!, depotTanker.depotLat!],
      },
      properties: {
        id: 'tanker-depot',
        label: language === 'hi' ? 'टैंकर डिपो' : 'Tanker Depot',
      },
    });
  }

  return {
    serviceAreas: { type: 'FeatureCollection', features: serviceAreaFeatures },
    dependencyLines: { type: 'FeatureCollection', features: lineFeatures },
    nodes: { type: 'FeatureCollection', features: nodeFeatures },
    depot: { type: 'FeatureCollection', features: depotFeatures },
  };
}
