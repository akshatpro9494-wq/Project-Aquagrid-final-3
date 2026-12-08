import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  AlertCircle,
  Box,
  Compass,
  Flame,
  GitBranch,
  History,
  Layers,
  MapPinOff,
  Minus,
  Plus,
  Search,
  Table2,
  X,
} from 'lucide-react';
import { useAppStore } from '../../app/store';
import {
  computeForecast,
  computeResilienceScores,
  deriveStatus,
  getReplayFrames,
  type CascadeResult,
  type SimulatedDisplayStatus,
} from '../../engine';
import { DataLoadingState } from '../../components/ui/DataLoadingState';
import { ProvenanceBadge } from '../../components/ui/ProvenanceBadge';
import { StaleDataBanner } from '../../components/ui/StaleDataBanner';
import { StatusPill } from '../../components/ui/StatusPill';
import { ReactiveGlassSurface } from '../../components/ui/useReactiveGlass';
import { getDictionary } from '../../i18n';
import {
  CASCADE_WAVE_DELAYS_MS,
  isReducedMotionPreferred,
  springSnappy,
} from '../../styles/motion';
import { formatNumber } from '../../utils/format';
import {
  BASEMAP_STYLES,
  JABALPUR_CENTER,
  JABALPUR_DEFAULT_ZOOM,
  buildMapGeoJson,
} from './mapGeo';
import { MapInspector } from './MapInspector';
import { ReplayBar } from './ReplayBar';

interface JabalpurMapProps {
  mode: 'citizen' | 'admin';
  /** Compact embedded preview mode (used in `/admin/simulator`). */
  compact?: boolean;
  /** Optional simulated cascade overlay (used in `/admin/simulator` or simulated preview). */
  simulatedCascade?: CascadeResult | null;
  simulatedNodeStatuses?: Record<string, 'simulated'>;
  initialSelectedId?: string | null;
}

function useResolvedDarkTheme(): boolean {
  const theme = useAppStore((s) => s.theme);
  const [systemDark, setSystemDark] = useState<boolean>(() => {
    try {
      return (
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-color-scheme: dark)').matches
      );
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', listener);
    return () => mq.removeEventListener('change', listener);
  }, []);

  return theme === 'dark' || (theme === 'system' && systemDark);
}

const SRC_AREAS = 'aquagrid-areas';
const SRC_LINES = 'aquagrid-lines';
const SRC_NODES = 'aquagrid-nodes';
const SRC_DEPOT = 'aquagrid-depot';

const DEP_LINE_LAYERS = [
  'aq-dep-lines-normal',
  'aq-dep-lines-disrupted',
  'aq-dep-lines-simulated',
] as const;

/**
 * Forward-scrolling dash sequences summing to 7 units (non-negative values)
 * for smooth MapLibre directional water-flow animation without allocating per frame.
 */
const FLOW_DASH_SEQUENCE: readonly number[][] = [
  [0, 4, 3],
  [0.5, 4, 2.5],
  [1, 4, 2],
  [1.5, 4, 1.5],
  [2, 4, 1],
  [2.5, 4, 0.5],
  [3, 4, 0],
  [0, 0.5, 3, 3.5],
  [0, 1, 3, 3],
  [0, 1.5, 3, 2.5],
  [0, 2, 3, 2],
  [0, 2.5, 3, 1.5],
  [0, 3, 3, 1],
  [0, 3.5, 3, 0.5],
];

const SIM_DASH_SEQUENCE: readonly number[][] = [
  [0, 2.5, 2],
  [0.5, 2.5, 1.5],
  [1, 2.5, 1],
  [1.5, 2.5, 0.5],
  [2, 2.5, 0],
  [0, 0.5, 2, 2],
  [0, 1, 2, 1.5],
  [0, 1.5, 2, 1],
  [0, 2, 2, 0.5],
];

export function JabalpurMap({
  mode,
  compact = false,
  simulatedCascade = null,
  simulatedNodeStatuses,
  initialSelectedId = null,
}: JabalpurMapProps) {
  const {
    data,
    language,
    sidebarExpanded,
    referenceNowIso,
    replayActive,
    setReplayActive,
    replayFrameIndex,
    setReplayFrameIndex,
  } = useAppStore();
  const isDark = useResolvedDarkTheme();
  const reducedMotion = useReducedMotion();
  const t = getDictionary(language);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const currentStyleRef = useRef<'light' | 'dark'>(isDark ? 'dark' : 'light');

  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState(false);
  const [tableFallbackOpen, setTableFallbackOpen] = useState(false);
  const [showLines, setShowLines] = useState(true);
  const [showAreas, setShowAreas] = useState(true);
  const [showResilience, setShowResilience] = useState(false);
  const [showLegend, setShowLegend] = useState(!compact);
  const [unlocatedOpen, setUnlocatedOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedId);
  const [cascadeWaveStage, setCascadeWaveStage] = useState<0 | 1 | 2>(2);
  const [is3dTilt, setIs3dTilt] = useState<boolean>(() => {
    if (compact || typeof window === 'undefined') return false;
    return window.innerWidth >= 768 && !isReducedMotionPreferred();
  });
  const is3dTiltRef = useRef(is3dTilt);
  is3dTiltRef.current = is3dTilt;

  const nowIso = useMemo(
    () => referenceNowIso ?? new Date().toISOString(),
    [referenceNowIso],
  );

  useEffect(() => {
    if (initialSelectedId) {
      setSelectedId(initialSelectedId);
    }
  }, [initialSelectedId]);

  const replayFrames = useMemo(
    () => (data ? getReplayFrames(data) : []),
    [data],
  );
  const activeReplayFrame =
    !compact && replayActive ? (replayFrames[replayFrameIndex] ?? replayFrames[0] ?? null) : null;

  const resilience = useMemo(
    () => (data ? computeResilienceScores(data, nowIso) : null),
    [data, nowIso],
  );
  const forecast = useMemo(
    () => (data ? computeForecast(data, nowIso) : null),
    [data, nowIso],
  );

  // Derive active node statuses (replay overrides when active; simulated overrides when passed)
  const nodeStatuses = useMemo<Record<string, SimulatedDisplayStatus>>(() => {
    if (!data) return {};
    const map: Record<string, SimulatedDisplayStatus> = {};

    if (activeReplayFrame) {
      return { ...activeReplayFrame.activeNodeStatuses };
    }

    const incidents = data.incidents;
    const latestFor = (pred: (inc: (typeof incidents)[number]) => boolean) => {
      const list = incidents
        .filter(pred)
        .sort((a, b) => Date.parse(b.lastReportedAt) - Date.parse(a.lastReportedAt));
      return list[0] ?? null;
    };

    for (const p of data.plants) {
      map[p.id] = simulatedNodeStatuses?.[p.id]
        ? 'simulated'
        : deriveStatus(latestFor((i) => i.affectedPlantIds.includes(p.id)), nowIso);
    }
    for (const tk of data.tanks) {
      map[tk.id] = simulatedNodeStatuses?.[tk.id]
        ? 'simulated'
        : deriveStatus(latestFor((i) => i.affectedTankIds.includes(tk.id)), nowIso);
    }
    for (const z of data.zones) {
      map[z.id] = simulatedNodeStatuses?.[z.id]
        ? 'simulated'
        : map[z.tankId] ?? 'no_recent_report';
    }
    return map;
  }, [data, activeReplayFrame, simulatedNodeStatuses, nowIso]);

  const activeCascade = activeReplayFrame ? activeReplayFrame.cascade : simulatedCascade;
  const isSimulatedOverlay = Boolean(!activeReplayFrame && simulatedCascade);

  const hasActiveCascadeNodes = Boolean(
    activeCascade &&
      (activeCascade.totals.affectedPlantCount > 0 ||
        activeCascade.totals.affectedTankCount > 0 ||
        activeCascade.totals.affectedZoneCount > 0),
  );

  // Deterministic signature so the 3-beat cascade wave plays cleanly once per scenario/frame change
  const cascadeSignature = useMemo(() => {
    if (!activeCascade || !hasActiveCascadeNodes) return '';
    return [
      activeReplayFrame?.id ?? 'sim',
      activeCascade.totals.affectedPlantCount,
      activeCascade.totals.affectedTankCount,
      activeCascade.totals.affectedZoneCount,
      activeCascade.activeEdgeIds.join(','),
    ].join('|');
  }, [activeCascade, activeReplayFrame?.id, hasActiveCascadeNodes]);

  useEffect(() => {
    if (!cascadeSignature || reducedMotion || isReducedMotionPreferred()) {
      setCascadeWaveStage(2);
      return;
    }
    setCascadeWaveStage(0);
    const t1 = window.setTimeout(() => {
      setCascadeWaveStage(1);
    }, CASCADE_WAVE_DELAYS_MS.depth1);
    const t2 = window.setTimeout(() => {
      setCascadeWaveStage(2);
    }, CASCADE_WAVE_DELAYS_MS.depth2);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [cascadeSignature, reducedMotion]);

  const geo = useMemo(() => {
    if (!data) return null;
    return buildMapGeoJson({
      data,
      language,
      isDark,
      nodeStatuses,
      resilience,
      activeCascade,
      selectedId,
      cascadeWaveStage,
      isSimulatedOverlay,
    });
  }, [
    data,
    language,
    isDark,
    nodeStatuses,
    resilience,
    activeCascade,
    selectedId,
    cascadeWaveStage,
    isSimulatedOverlay,
  ]);

  const geoRef = useRef(geo);
  geoRef.current = geo;

  const layerStateRef = useRef({
    showAreas,
    showLines,
    showResilience: mode === 'admin' && showResilience,
    isDark,
    mode,
  });
  layerStateRef.current = {
    showAreas,
    showLines,
    showResilience: mode === 'admin' && showResilience,
    isDark,
    mode,
  };

  // Unlocated places list
  const unlocatedItems = useMemo(() => {
    if (!data) return [];
    const list: Array<{
      id: string;
      type: 'plant' | 'tank';
      name: { en: string; hi: string };
      status: SimulatedDisplayStatus;
      provenance: (typeof data.tanks)[number]['provenance'];
    }> = [];
    for (const p of data.plants) {
      if (p.lat === null || p.lng === null) {
        list.push({
          id: p.id,
          type: 'plant',
          name: p.name,
          status: nodeStatuses[p.id] ?? 'no_recent_report',
          provenance: p.provenance,
        });
      }
    }
    for (const tk of data.tanks) {
      if (tk.lat === null || tk.lng === null) {
        list.push({
          id: tk.id,
          type: 'tank',
          name: tk.name,
          status: nodeStatuses[tk.id] ?? 'no_recent_report',
          provenance: tk.provenance,
        });
      }
    }
    return list;
  }, [data, nodeStatuses]);

  const depotMissing = useMemo(
    () =>
      data
        ? data.tankers.every((tk) => tk.depotLat === null || tk.depotLng === null)
        : true,
    [data],
  );

  // Search items (EN + HI)
  const searchResults = useMemo(() => {
    if (!data) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const items: Array<{
      id: string;
      type: 'plant' | 'tank' | 'zone';
      en: string;
      hi: string;
      located: boolean;
      coords: [number, number] | null;
      status: SimulatedDisplayStatus;
    }> = [];

    for (const p of data.plants) {
      if (p.name.en.toLowerCase().includes(q) || p.name.hi.toLowerCase().includes(q)) {
        items.push({
          id: p.id,
          type: 'plant',
          en: p.name.en,
          hi: p.name.hi,
          located: p.lat !== null && p.lng !== null,
          coords: p.lat !== null && p.lng !== null ? [p.lng, p.lat] : null,
          status: nodeStatuses[p.id] ?? 'no_recent_report',
        });
      }
    }
    for (const tk of data.tanks) {
      if (tk.name.en.toLowerCase().includes(q) || tk.name.hi.toLowerCase().includes(q)) {
        items.push({
          id: tk.id,
          type: 'tank',
          en: tk.name.en,
          hi: tk.name.hi,
          located: tk.lat !== null && tk.lng !== null,
          coords: tk.lat !== null && tk.lng !== null ? [tk.lng, tk.lat] : null,
          status: nodeStatuses[tk.id] ?? 'no_recent_report',
        });
      }
    }
    for (const z of data.zones) {
      if (z.name.en.toLowerCase().includes(q) || z.name.hi.toLowerCase().includes(q)) {
        items.push({
          id: z.id,
          type: 'zone',
          en: z.name.en,
          hi: z.name.hi,
          located: z.lat !== null && z.lng !== null,
          coords: z.lat !== null && z.lng !== null ? [z.lng, z.lat] : null,
          status: nodeStatuses[z.id] ?? 'no_recent_report',
        });
      }
    }
    return items.slice(0, 10);
  }, [data, searchQuery, nodeStatuses]);

  const computePadding = useCallback(() => {
    if (compact) {
      return { left: 16, right: 16, top: 16, bottom: 16 };
    }
    const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
    if (isMobile) {
      return {
        left: 16,
        right: 16,
        top: 68,
        bottom: selectedId ? 260 : replayActive ? 220 : 96,
      };
    }
    return {
      left: sidebarExpanded ? 284 : 100,
      right: selectedId ? 400 : 24,
      top: 24,
      bottom: replayActive ? 170 : 24,
    };
  }, [compact, sidebarExpanded, selectedId, replayActive]);

  const syncSourcesAndLayers = useCallback((map: maplibregl.Map) => {
    const currentGeo = geoRef.current;
    if (!currentGeo || !map.isStyleLoaded()) return;
    const cfg = layerStateRef.current;

    const upsertSource = (
      id: string,
      fc: GeoJSON.FeatureCollection,
    ) => {
      const existing = map.getSource(id) as maplibregl.GeoJSONSource | undefined;
      if (existing) {
        existing.setData(fc);
      } else {
        map.addSource(id, { type: 'geojson', data: fc });
      }
    };

    upsertSource(SRC_AREAS, currentGeo.serviceAreas);
    upsertSource(SRC_LINES, currentGeo.dependencyLines);
    upsertSource(SRC_NODES, currentGeo.nodes);
    upsertSource(SRC_DEPOT, currentGeo.depot);

    const fillColorProp = cfg.showResilience ? 'resilienceColor' : 'color';
    const textColor = cfg.isDark ? '#f5f5f7' : '#1d1d1f';
    const haloColor = cfg.isDark ? 'rgba(0,0,0,0.92)' : 'rgba(255,255,255,0.94)';
    const strokeNeutral = cfg.isDark ? '#000000' : '#ffffff';

    const areaFillOpacityExpr: maplibregl.ExpressionSpecification = [
      'case',
      ['==', ['get', 'isSelected'], 1],
      0.36,
      ['all', ['==', ['get', 'inCascade'], 1], ['==', ['get', 'waveVisible'], 0]],
      0.04,
      ['all', ['==', ['get', 'inCascade'], 1], ['==', ['get', 'waveVisible'], 1]],
      cfg.showResilience ? 0.32 : 0.27,
      cfg.showResilience ? 0.3 : 0.17,
    ];

    if (!map.getLayer('aq-area-fill')) {
      map.addLayer({
        id: 'aq-area-fill',
        type: 'fill',
        source: SRC_AREAS,
        paint: {
          'fill-color': ['get', fillColorProp],
          'fill-opacity': areaFillOpacityExpr,
          'fill-opacity-transition': { duration: 220, delay: 0 },
        },
      });
    } else {
      map.setPaintProperty('aq-area-fill', 'fill-color', ['get', fillColorProp]);
      map.setPaintProperty('aq-area-fill', 'fill-opacity', areaFillOpacityExpr);
    }
    map.setLayoutProperty(
      'aq-area-fill',
      'visibility',
      cfg.showAreas || cfg.showResilience ? 'visible' : 'none',
    );

    if (!map.getLayer('aq-area-outline-solid')) {
      map.addLayer({
        id: 'aq-area-outline-solid',
        type: 'line',
        source: SRC_AREAS,
        filter: ['==', ['get', 'isSimulated'], 0],
        paint: {
          'line-color': ['get', fillColorProp],
          'line-width': ['case', ['==', ['get', 'isSelected'], 1], 2.5, 1.2],
          'line-opacity': 0.72,
        },
      });
    } else {
      map.setPaintProperty('aq-area-outline-solid', 'line-color', ['get', fillColorProp]);
    }
    map.setLayoutProperty(
      'aq-area-outline-solid',
      'visibility',
      cfg.showAreas || cfg.showResilience ? 'visible' : 'none',
    );

    if (!map.getLayer('aq-area-outline-sim')) {
      map.addLayer({
        id: 'aq-area-outline-sim',
        type: 'line',
        source: SRC_AREAS,
        filter: ['==', ['get', 'isSimulated'], 1],
        paint: {
          'line-color': ['get', 'color'],
          'line-width': 2.2,
          'line-dasharray': [3, 2],
          'line-opacity': 0.92,
        },
      });
    } else {
      map.setPaintProperty('aq-area-outline-sim', 'line-color', ['get', 'color']);
    }
    map.setLayoutProperty(
      'aq-area-outline-sim',
      'visibility',
      cfg.showAreas ? 'visible' : 'none',
    );

    // Dependency flow lines split into 3 semantic states so directional flow
    // animations distinguish normal/unreported, disrupted cascade, and simulated cuts.
    const lineNormalColor = cfg.isDark ? '#2997ff' : '#0071e3';
    const lineDisruptedColor = cfg.isDark ? '#ff6961' : '#d70015';
    const lineSimulatedColor = cfg.isDark ? '#da8fff' : '#8944ab';
    const linesVisibility = cfg.showLines ? 'visible' : 'none';

    // Remove legacy single layer if present across hot style transitions
    if (map.getLayer('aq-dep-lines')) {
      map.removeLayer('aq-dep-lines');
    }

    if (!map.getLayer('aq-dep-lines-normal')) {
      map.addLayer({
        id: 'aq-dep-lines-normal',
        type: 'line',
        source: SRC_LINES,
        filter: ['==', ['get', 'linkState'], 'normal'],
        paint: {
          'line-color': lineNormalColor,
          'line-width': ['case', ['==', ['get', 'isSelected'], 1], 2.8, 1.5],
          'line-dasharray': [3, 4],
          'line-opacity': ['case', ['==', ['get', 'isSelected'], 1], 0.9, 0.44],
        },
      });
    } else {
      map.setPaintProperty('aq-dep-lines-normal', 'line-color', lineNormalColor);
    }
    map.setLayoutProperty('aq-dep-lines-normal', 'visibility', linesVisibility);

    if (!map.getLayer('aq-dep-lines-disrupted')) {
      map.addLayer({
        id: 'aq-dep-lines-disrupted',
        type: 'line',
        source: SRC_LINES,
        filter: ['==', ['get', 'linkState'], 'disrupted'],
        paint: {
          'line-color': lineDisruptedColor,
          'line-width': ['case', ['==', ['get', 'isSelected'], 1], 3.4, 2.6],
          'line-dasharray': [3, 4],
          'line-opacity': [
            'case',
            ['==', ['get', 'waveVisible'], 0],
            0.08,
            ['==', ['get', 'isSelected'], 1],
            0.96,
            0.86,
          ],
          'line-opacity-transition': { duration: 180, delay: 0 },
        },
      });
    } else {
      map.setPaintProperty('aq-dep-lines-disrupted', 'line-color', lineDisruptedColor);
    }
    map.setLayoutProperty('aq-dep-lines-disrupted', 'visibility', linesVisibility);

    if (!map.getLayer('aq-dep-lines-simulated')) {
      map.addLayer({
        id: 'aq-dep-lines-simulated',
        type: 'line',
        source: SRC_LINES,
        filter: ['==', ['get', 'linkState'], 'simulated'],
        paint: {
          'line-color': lineSimulatedColor,
          'line-width': ['case', ['==', ['get', 'isSelected'], 1], 3.4, 2.5],
          'line-dasharray': [2, 2.5],
          'line-opacity': [
            'case',
            ['==', ['get', 'waveVisible'], 0],
            0.08,
            ['==', ['get', 'isSelected'], 1],
            0.96,
            0.88,
          ],
          'line-opacity-transition': { duration: 180, delay: 0 },
        },
      });
    } else {
      map.setPaintProperty('aq-dep-lines-simulated', 'line-color', lineSimulatedColor);
    }
    map.setLayoutProperty('aq-dep-lines-simulated', 'visibility', linesVisibility);

    // Tank circle markers with staged cascade wave scaling
    const tankRadiusExpr: maplibregl.ExpressionSpecification = [
      'case',
      ['==', ['get', 'isSelected'], 1],
      10,
      ['all', ['==', ['get', 'inCascade'], 1], ['==', ['get', 'waveVisible'], 1]],
      8,
      7,
    ];
    const tankOpacityExpr: maplibregl.ExpressionSpecification = [
      'case',
      ['all', ['==', ['get', 'inCascade'], 1], ['==', ['get', 'waveVisible'], 0]],
      0.35,
      1,
    ];

    // Soft outer glowing halo behind tanks (pulses gently for reported/unconfirmed/simulated)
    if (!map.getLayer('aq-tanks-halo')) {
      map.addLayer({
        id: 'aq-tanks-halo',
        type: 'circle',
        source: SRC_NODES,
        filter: ['==', ['get', 'nodeType'], 'tank'],
        paint: {
          'circle-radius': [
            'case',
            ['==', ['get', 'isSelected'], 1],
            20,
            ['in', ['get', 'status'], ['literal', ['reported', 'unconfirmed', 'simulated']]],
            16,
            12,
          ],
          'circle-color': ['get', fillColorProp],
          'circle-opacity': [
            'case',
            ['==', ['get', 'isSelected'], 1],
            0.34,
            ['in', ['get', 'status'], ['literal', ['reported', 'unconfirmed', 'simulated']]],
            0.28,
            0.14,
          ],
          'circle-blur': 0.72,
        },
      });
    } else {
      map.setPaintProperty('aq-tanks-halo', 'circle-color', ['get', fillColorProp]);
    }

    if (!map.getLayer('aq-tanks')) {
      map.addLayer({
        id: 'aq-tanks',
        type: 'circle',
        source: SRC_NODES,
        filter: ['==', ['get', 'nodeType'], 'tank'],
        paint: {
          'circle-radius': tankRadiusExpr,
          'circle-radius-transition': { duration: 200, delay: 0 },
          'circle-opacity': tankOpacityExpr,
          'circle-opacity-transition': { duration: 180, delay: 0 },
          'circle-color': ['get', fillColorProp],
          'circle-stroke-color': cfg.isDark ? 'rgba(240,248,255,0.88)' : '#ffffff',
          'circle-stroke-width': ['case', ['==', ['get', 'isSelected'], 1], 3.2, 2.2],
        },
      });
    } else {
      map.setPaintProperty('aq-tanks', 'circle-color', ['get', fillColorProp]);
      map.setPaintProperty(
        'aq-tanks',
        'circle-stroke-color',
        cfg.isDark ? 'rgba(240,248,255,0.88)' : '#ffffff',
      );
      map.setPaintProperty('aq-tanks', 'circle-radius', tankRadiusExpr);
      map.setPaintProperty('aq-tanks', 'circle-opacity', tankOpacityExpr);
    }

    // Specular highlight dot inside each tank glass orb
    if (!map.getLayer('aq-tanks-spec')) {
      map.addLayer({
        id: 'aq-tanks-spec',
        type: 'circle',
        source: SRC_NODES,
        filter: ['==', ['get', 'nodeType'], 'tank'],
        paint: {
          'circle-radius': 2.2,
          'circle-color': '#ffffff',
          'circle-opacity': 0.72,
          'circle-translate': [-2.1, -2.1],
        },
      });
    }

    // Plant outer glowing glass halo
    if (!map.getLayer('aq-plants-halo')) {
      map.addLayer({
        id: 'aq-plants-halo',
        type: 'circle',
        source: SRC_NODES,
        filter: ['==', ['get', 'nodeType'], 'plant'],
        paint: {
          'circle-radius': ['case', ['==', ['get', 'isSelected'], 1], 24, 18],
          'circle-color': cfg.isDark ? '#2997ff' : '#0071e3',
          'circle-opacity': cfg.isDark ? 0.34 : 0.24,
          'circle-blur': 0.75,
        },
      });
    } else {
      map.setPaintProperty(
        'aq-plants-halo',
        'circle-color',
        cfg.isDark ? '#2997ff' : '#0071e3',
      );
    }

    // Plant markers (distinct larger glass-orb ring)
    if (!map.getLayer('aq-plants')) {
      map.addLayer({
        id: 'aq-plants',
        type: 'circle',
        source: SRC_NODES,
        filter: ['==', ['get', 'nodeType'], 'plant'],
        paint: {
          'circle-radius': ['case', ['==', ['get', 'isSelected'], 1], 12.5, 10],
          'circle-color': cfg.isDark ? '#2997ff' : '#0071e3',
          'circle-stroke-color': strokeNeutral,
          'circle-stroke-width': 2.6,
        },
      });
    } else {
      map.setPaintProperty(
        'aq-plants',
        'circle-color',
        cfg.isDark ? '#2997ff' : '#0071e3',
      );
      map.setPaintProperty('aq-plants', 'circle-stroke-color', strokeNeutral);
    }

    // Plant glass-orb specular dot
    if (!map.getLayer('aq-plants-spec')) {
      map.addLayer({
        id: 'aq-plants-spec',
        type: 'circle',
        source: SRC_NODES,
        filter: ['==', ['get', 'nodeType'], 'plant'],
        paint: {
          'circle-radius': 3,
          'circle-color': '#ffffff',
          'circle-opacity': 0.8,
          'circle-translate': [-2.8, -2.8],
        },
      });
    }

    // Admin tanker depot marker (when located)
    if (!map.getLayer('aq-depot')) {
      map.addLayer({
        id: 'aq-depot',
        type: 'circle',
        source: SRC_DEPOT,
        paint: {
          'circle-radius': 8,
          'circle-color': '#1d1d1f',
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 2.5,
        },
      });
    }
    map.setLayoutProperty(
      'aq-depot',
      'visibility',
      cfg.mode === 'admin' ? 'visible' : 'none',
    );

    // High-contrast bilingual labels with crisp halo for both Positron light & Dark
    if (!map.getLayer('aq-labels')) {
      map.addLayer({
        id: 'aq-labels',
        type: 'symbol',
        source: SRC_NODES,
        layout: {
          'text-field': ['get', 'label'],
          'text-size': ['case', ['==', ['get', 'nodeType'], 'plant'], 12, 11],
          'text-offset': [0, 1.35],
          'text-anchor': 'top',
          'text-allow-overlap': false,
          'text-optional': true,
          'text-max-width': 12,
        },
        paint: {
          'text-color': textColor,
          'text-halo-color': haloColor,
          'text-halo-width': 1.8,
          'text-halo-blur': 0.4,
        },
      });
    } else {
      map.setPaintProperty('aq-labels', 'text-color', textColor);
      map.setPaintProperty('aq-labels', 'text-halo-color', haloColor);
    }
  }, []);

  // Initialize MapLibre instance
  useEffect(() => {
    if (!containerRef.current || !data || tableFallbackOpen) return;

    let map: maplibregl.Map;
    try {
      const initialStyleKey = isDark ? 'dark' : 'light';
      currentStyleRef.current = initialStyleKey;
      map = new maplibregl.Map({
        container: containerRef.current,
        style: BASEMAP_STYLES[initialStyleKey],
        center: JABALPUR_CENTER,
        zoom: compact ? 10.6 : JABALPUR_DEFAULT_ZOOM,
        pitch: is3dTiltRef.current ? 42 : 0,
        bearing: is3dTiltRef.current ? -14 : 0,
        maxPitch: 64,
        attributionControl: false,
      });

      map.addControl(
        new maplibregl.AttributionControl({
          compact: true,
          customAttribution: 'OpenFreeMap · OpenStreetMap contributors',
        }),
        'bottom-right',
      );
    } catch {
      setMapError(true);
      setMapReady(true);
      return;
    }

    mapRef.current = map;

    const handleLoad = () => {
      setMapReady(true);
      setMapError(false);
      syncSourcesAndLayers(map);
      map.easeTo({ padding: computePadding(), duration: 0 });
    };

    const handleError = () => {
      // Only show fallback banner if style never finished loading
      if (!map.isStyleLoaded()) {
        setMapError(true);
        setMapReady(true);
      }
    };

    const handleNodeClick = (e: maplibregl.MapLayerMouseEvent) => {
      const id = e.features?.[0]?.properties?.id;
      if (typeof id === 'string') {
        setSelectedId(id);
      }
    };

    const setPointer = () => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const clearPointer = () => {
      map.getCanvas().style.cursor = '';
    };

    map.on('style.load', handleLoad);
    map.on('error', handleError);
    for (const layerId of ['aq-tanks', 'aq-plants', 'aq-area-fill']) {
      map.on('click', layerId, handleNodeClick);
      map.on('mouseenter', layerId, setPointer);
      map.on('mouseleave', layerId, clearPointer);
    }

    const safetyTimeout = window.setTimeout(() => {
      if (!map.isStyleLoaded()) {
        setMapReady(true);
      }
    }, 6000);

    return () => {
      window.clearTimeout(safetyTimeout);
      map.remove();
      mapRef.current = null;
    };
    // Intentionally initialize once when dataset is ready / fallback closed; theme handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(data), tableFallbackOpen, compact]);

  // Switch basemap style cleanly on Light/Dark theme change without losing layers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const nextKey = isDark ? 'dark' : 'light';
    if (currentStyleRef.current === nextKey) return;
    currentStyleRef.current = nextKey;
    try {
      map.setStyle(BASEMAP_STYLES[nextKey]);
    } catch {
      setMapError(true);
    }
  }, [isDark]);

  // Sync GeoJSON data & layer toggles when data/language/statuses/toggles change
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (map.isStyleLoaded()) {
      syncSourcesAndLayers(map);
    }
  }, [geo, showAreas, showLines, showResilience, isDark, mode, syncSourcesAndLayers]);

  // Dynamic camera padding as sidebar, inspector, or replay bar opens/closes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || compact) return;
    map.easeTo({
      padding: computePadding(),
      duration: reducedMotion || isReducedMotionPreferred() ? 0 : 240,
    });
  }, [sidebarExpanded, selectedId, replayActive, mapReady, compact, computePadding, reducedMotion]);

  // Smooth directional water-flow animation along GeoJSON dependency edges (~30fps throttled).
  // Automatically pauses when the tab is hidden, lines are off, table view is open, or reduced-motion is set.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !showLines || tableFallbackOpen) return;
    if (reducedMotion || isReducedMotionPreferred()) return;
    if (typeof requestAnimationFrame !== 'function') return;

    let rafId: number | null = null;
    let lastTick = 0;
    let normalStep = -1;
    let disruptedStep = -1;
    let simStep = -1;

    const tick = (now: number) => {
      if (document.hidden) {
        rafId = null;
        return;
      }
      if (now - lastTick >= 33) {
        lastTick = now;
        try {
          if (map.isStyleLoaded()) {
            const nextNormal = Math.floor(now / 120) % FLOW_DASH_SEQUENCE.length;
            if (nextNormal !== normalStep && map.getLayer(DEP_LINE_LAYERS[0])) {
              normalStep = nextNormal;
              map.setPaintProperty(
                DEP_LINE_LAYERS[0],
                'line-dasharray',
                FLOW_DASH_SEQUENCE[normalStep],
              );
            }

            const nextDisrupted = Math.floor(now / 72) % FLOW_DASH_SEQUENCE.length;
            if (nextDisrupted !== disruptedStep && map.getLayer(DEP_LINE_LAYERS[1])) {
              disruptedStep = nextDisrupted;
              map.setPaintProperty(
                DEP_LINE_LAYERS[1],
                'line-dasharray',
                FLOW_DASH_SEQUENCE[disruptedStep],
              );
            }

            const nextSim = Math.floor(now / 80) % SIM_DASH_SEQUENCE.length;
            if (nextSim !== simStep && map.getLayer(DEP_LINE_LAYERS[2])) {
              simStep = nextSim;
              map.setPaintProperty(
                DEP_LINE_LAYERS[2],
                'line-dasharray',
                SIM_DASH_SEQUENCE[simStep],
              );
            }

            // Gentle breathing pulse on outage halo pins
            if (map.getLayer('aq-tanks-halo')) {
              const pulse = 0.5 + 0.5 * Math.sin(now * 0.0042);
              map.setPaintProperty('aq-tanks-halo', 'circle-radius', [
                'case',
                ['==', ['get', 'isSelected'], 1],
                20 + pulse * 4,
                ['in', ['get', 'status'], ['literal', ['reported', 'unconfirmed', 'simulated']]],
                15 + pulse * 6.5,
                12,
              ]);
            }
          }
        } catch {
          // Ignore transient errors while MapLibre swaps basemap style
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    const start = () => {
      if (rafId === null && !document.hidden) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const handleVisibility = () => {
      if (document.hidden && rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      } else {
        start();
      }
    };

    start();
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
      }
    };
  }, [mapReady, showLines, tableFallbackOpen, reducedMotion]);

  // Smooth camera focus across the located Ramnagra tank corridor when stepping through 25–27 Sep 2026 replay
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || compact || tableFallbackOpen || !replayActive || !data) return;

    const locatedRamnagra = data.tanks
      .filter((tk) => tk.plantId === 'ramnagra' && tk.lat !== null && tk.lng !== null)
      .sort((a, b) => (a.lng ?? 0) - (b.lng ?? 0));

    if (locatedRamnagra.length === 0) return;

    const avgLng =
      locatedRamnagra.reduce((sum, tk) => sum + (tk.lng ?? 0), 0) / locatedRamnagra.length;
    const avgLat =
      locatedRamnagra.reduce((sum, tk) => sum + (tk.lat ?? 0), 0) / locatedRamnagra.length;

    const first = locatedRamnagra[0];
    const last = locatedRamnagra[locatedRamnagra.length - 1];

    const targets: readonly { center: [number, number]; zoom: number }[] = [
      // 25 Sep · Notice — overview of the Ramnagra service corridor
      { center: [avgLng, avgLat], zoom: 11.7 },
      // 26 Sep · Outage — focus on core affected corridor tanks
      {
        center: [(avgLng + (last.lng ?? avgLng)) / 2, (avgLat + (last.lat ?? avgLat)) / 2],
        zoom: 12.15,
      },
      // 27 Sep · 2nd Leak — shift smoothly along corridor
      {
        center: [(avgLng + (first.lng ?? avgLng)) / 2, (avgLat + (first.lat ?? avgLat)) / 2],
        zoom: 12.35,
      },
    ];

    const target = targets[replayFrameIndex] ?? targets[0];
    const replayBearings = [-16, -24, -8] as const;
    map.easeTo({
      center: target.center,
      zoom: target.zoom,
      pitch: is3dTiltRef.current ? 48 : 0,
      bearing: is3dTiltRef.current ? (replayBearings[replayFrameIndex] ?? -16) : 0,
      padding: computePadding(),
      duration: reducedMotion || isReducedMotionPreferred() ? 0 : 650,
    });
  }, [
    replayActive,
    replayFrameIndex,
    mapReady,
    compact,
    tableFallbackOpen,
    data,
    computePadding,
    reducedMotion,
  ]);

  const handleToggle3dTilt = () => {
    const next = !is3dTilt;
    setIs3dTilt(next);
    mapRef.current?.easeTo({
      pitch: next ? 52 : 0,
      bearing: next ? -18 : 0,
      duration: reducedMotion || isReducedMotionPreferred() ? 0 : 650,
    });
  };

  const handleResetView = () => {
    mapRef.current?.easeTo({
      center: JABALPUR_CENTER,
      zoom: compact ? 10.6 : JABALPUR_DEFAULT_ZOOM,
      pitch: is3dTilt ? 42 : 0,
      bearing: is3dTilt ? -14 : 0,
      padding: computePadding(),
      duration: 420,
    });
  };

  const handleSelectAndFly = (id: string, coords?: [number, number] | null) => {
    setSelectedId(id);
    setSearchFocused(false);
    setSearchQuery('');
    setUnlocatedOpen(false);
    setTableFallbackOpen(false);

    if (coords && mapRef.current) {
      mapRef.current.flyTo({
        center: coords,
        zoom: 13.2,
        padding: computePadding(),
        duration: 450,
      });
    } else if (data && mapRef.current) {
      const p = data.plants.find((x) => x.id === id);
      const tk = data.tanks.find((x) => x.id === id);
      const z = data.zones.find((x) => x.id === id);
      const target = p ?? tk ?? z;
      if (target && target.lat !== null && target.lng !== null) {
        mapRef.current.flyTo({
          center: [target.lng, target.lat],
          zoom: 13.2,
          padding: computePadding(),
          duration: 450,
        });
      }
    }
  };

  if (!data || !resilience || !forecast) {
    return compact ? (
      <div className="p-4">
        <DataLoadingState />
      </div>
    ) : (
      <DataLoadingState variant="map" />
    );
  }

  // Compact preview mode (embedded inside `/admin/simulator`)
  if (compact) {
    return (
      <div className="relative h-[300px] w-full overflow-hidden rounded-[var(--radius-lg)] border border-hairline bg-bg">
        <div ref={containerRef} className="h-full w-full" />
        {!mapReady && (
          <div className="absolute inset-0 flex items-center justify-center bg-surface/80 text-xs text-text-secondary">
            {t.map.loadingMap}
          </div>
        )}
        {mapError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-surface p-4 text-center text-xs text-text-secondary">
            <AlertCircle className="h-5 w-5 text-status-unconfirmed" />
            <p className="max-w-sm">{t.map.fallbackBanner}</p>
          </div>
        )}
        <div className="absolute bottom-2 left-2 rounded-lg border border-hairline bg-glass-fill-strong px-2.5 py-1 text-[10px] text-text-secondary backdrop-blur-md">
          {t.map.approxDisclaimer}
        </div>
      </div>
    );
  }

  const leftOffsetClass = sidebarExpanded ? 'md:left-[288px]' : 'md:left-[104px]';
  const rightControlOffset = selectedId ? 'md:right-[396px]' : 'md:right-4';

  return (
    <div
      role="region"
      aria-label={t.a11y.mapRegion}
      className="relative h-dvh w-full overflow-hidden bg-bg"
    >
      {/* Keep exactly one semantic h1 on map routes when canvas mode is active */}
      {!tableFallbackOpen && (
        <h1 className="sr-only">
          {mode === 'admin' ? t.pages.adminMap.title : t.pages.citizenMap.title}
        </h1>
      )}

      {/* Full-bleed MapLibre canvas */}
      {!tableFallbackOpen && (
        <div ref={containerRef} className="absolute inset-0 h-full w-full" />
      )}

      {/* Map loading state */}
      {!tableFallbackOpen && !mapReady && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-bg/60 backdrop-blur-xs">
          <div className="liquid-glass rounded-full px-4 py-2 text-xs font-medium text-text">
            {t.map.loadingMap}
          </div>
        </div>
      )}

      {/* Tabular Fallback View (also accessible anytime via toggle button) */}
      {tableFallbackOpen && (
        <div
          className={`absolute inset-0 z-10 overflow-y-auto bg-bg px-4 pb-28 pt-20 md:pt-20 md:pb-10 md:pr-6 transition-[padding-left] duration-200 ${
            sidebarExpanded ? 'md:pl-[292px]' : 'md:pl-[108px]'
          }`}
        >
          <div className="mx-auto max-w-5xl space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h1 className="text-xl font-semibold tracking-tight text-text">
                {mode === 'admin' ? t.pages.adminMap.title : t.pages.citizenMap.title}
              </h1>
              <button
                type="button"
                onClick={() => setTableFallbackOpen(false)}
                className="rounded-full bg-accent px-3.5 py-1.5 text-xs font-medium text-white cursor-pointer"
              >
                {t.map.toggleMap}
              </button>
            </div>
            <div className="overflow-x-auto rounded-[var(--radius-lg)] border border-hairline bg-surface">
              <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-hairline text-text-secondary">
                    <th className="sticky left-0 bg-surface px-3.5 py-2.5 font-medium">
                      {t.map.table.name}
                    </th>
                    <th className="px-3 py-2.5 font-medium">{t.map.table.type}</th>
                    <th className="px-3 py-2.5 font-medium">{t.map.table.status}</th>
                    <th className="px-3 py-2.5 font-medium">{t.map.table.coords}</th>
                    <th className="px-3 py-2.5 font-medium text-right">
                      {t.map.table.resilience}
                    </th>
                    <th className="px-3 py-2.5 font-medium">{t.provenance.label}</th>
                    <th className="px-3 py-2.5 font-medium text-right"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {data.plants.map((p) => (
                    <tr key={p.id} className="hover:bg-bg/60">
                      <td className="sticky left-0 bg-surface px-3.5 py-2.5 font-medium text-text">
                        {p.name[language]}
                      </td>
                      <td className="px-3 py-2.5 text-text-secondary">
                        {t.map.nodeTypes.plant}
                      </td>
                      <td className="px-3 py-2.5">
                        <StatusPill
                          status={nodeStatuses[p.id] ?? 'no_recent_report'}
                          language={language}
                          compact
                        />
                      </td>
                      <td className="px-3 py-2.5 text-text-secondary tabular-nums">
                        {p.lat !== null && p.lng !== null
                          ? `${p.lat.toFixed(3)}, ${p.lng.toFixed(3)}`
                          : t.map.table.unlocated}
                      </td>
                      <td className="px-3 py-2.5 text-right text-text-secondary tabular-nums">
                        —
                      </td>
                      <td className="px-3 py-2.5">
                        <ProvenanceBadge provenance={p.provenance} language={language} />
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedId(p.id)}
                          className="font-medium text-accent hover:underline cursor-pointer"
                        >
                          {t.map.table.inspect}
                        </button>
                      </td>
                    </tr>
                  ))}
                  {data.tanks.map((tk) => {
                    const r = resilience.tankById[tk.id];
                    return (
                      <tr key={tk.id} className="hover:bg-bg/60">
                        <td className="sticky left-0 bg-surface px-3.5 py-2.5 font-medium text-text">
                          {tk.name[language]}
                        </td>
                        <td className="px-3 py-2.5 text-text-secondary">
                          {t.map.nodeTypes.tank}
                        </td>
                        <td className="px-3 py-2.5">
                          <StatusPill
                            status={nodeStatuses[tk.id] ?? 'no_recent_report'}
                            language={language}
                            compact
                          />
                        </td>
                        <td className="px-3 py-2.5 text-text-secondary tabular-nums">
                          {tk.lat !== null && tk.lng !== null
                            ? `${tk.lat.toFixed(3)}, ${tk.lng.toFixed(3)}`
                            : t.map.table.unlocated}
                        </td>
                        <td className="px-3 py-2.5 text-right font-medium text-text tabular-nums">
                          {r ? `${formatNumber(r.score, language)}/100` : '—'}
                        </td>
                        <td className="px-3 py-2.5">
                          <ProvenanceBadge provenance={tk.provenance} language={language} />
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedId(tk.id)}
                            className="font-medium text-accent hover:underline cursor-pointer"
                          >
                            {t.map.table.inspect}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Top-Left Floating Search Bar + Stale Banner + Unlocated Trigger */}
      <div
        className={`fixed left-3 right-16 top-3 z-20 flex flex-col gap-2 transition-all duration-200 md:right-auto md:w-[340px] ${leftOffsetClass}`}
      >
        <div className="relative">
          <ReactiveGlassSurface className="flex h-10 items-center gap-2 rounded-full px-3.5">
            <Search className="h-4 w-4 text-text-secondary shrink-0" aria-hidden="true" />
            <input
              type="search"
              value={searchQuery}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => window.setTimeout(() => setSearchFocused(false), 180)}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setSearchFocused(false);
                  (e.currentTarget as HTMLInputElement).blur();
                } else if (e.key === 'Enter' && searchResults.length > 0) {
                  e.preventDefault();
                  const first = searchResults[0];
                  handleSelectAndFly(first.id, first.coords);
                }
              }}
              placeholder={t.map.searchPlaceholder}
              aria-label={t.map.searchPlaceholder}
              className="w-full min-w-0 bg-transparent text-xs text-text placeholder:text-text-secondary focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label={t.map.dismiss}
                className="text-text-secondary hover:text-text cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </ReactiveGlassSurface>

          {searchFocused && searchQuery.trim().length > 0 && (
            <div
              role="listbox"
              aria-label={t.map.searchPlaceholder}
              className="mt-1.5 max-h-64 overflow-y-auto rounded-2xl border border-hairline bg-surface p-1.5 shadow-xl"
            >
              {searchResults.length === 0 ? (
                <div className="px-3 py-3 space-y-2">
                  <p className="text-xs font-medium text-text">{t.map.noSearchMatches}</p>
                  <p className="text-[11px] leading-relaxed text-text-secondary">
                    {t.empty.mapSearchHint}
                  </p>
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setSearchQuery('');
                      }}
                      className="rounded-full border border-hairline bg-bg px-2.5 py-1 text-[11px] font-medium text-text hover:border-accent cursor-pointer"
                    >
                      {t.empty.clearSearch}
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setSearchFocused(false);
                        setTableFallbackOpen(true);
                      }}
                      className="rounded-full bg-accent px-2.5 py-1 text-[11px] font-medium text-white cursor-pointer"
                    >
                      {t.empty.browseTable}
                    </button>
                  </div>
                </div>
              ) : (
                searchResults.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={selectedId === item.id}
                    onMouseDown={() => handleSelectAndFly(item.id, item.coords)}
                    className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs hover:bg-bg cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-text truncate">
                        {language === 'hi' ? item.hi : item.en}
                      </p>
                      <p className="text-[10px] text-text-secondary truncate">
                        {t.map.nodeTypes[item.type]} ·{' '}
                        {item.located ? t.map.table.located : t.map.table.unlocated}
                      </p>
                    </div>
                    <StatusPill status={item.status} language={language} compact />
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {unlocatedItems.length > 0 && (
            <button
              type="button"
              onClick={() => setUnlocatedOpen((o) => !o)}
              aria-expanded={unlocatedOpen}
              className={`liquid-glass liquid-glass-interactive inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[11px] font-medium cursor-pointer ${
                unlocatedOpen ? '!bg-accent !text-white !border-accent' : 'text-text'
              }`}
            >
              <MapPinOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {t.map.unlocatedButton} ({formatNumber(unlocatedItems.length, language)})
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setReplayActive(!replayActive)}
            aria-pressed={replayActive}
            className={`liquid-glass liquid-glass-interactive inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[11px] font-medium cursor-pointer ${
              replayActive ? '!bg-accent !text-white !border-accent' : 'text-text'
            }`}
          >
            <History className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{t.map.toggleReplay}</span>
          </button>
        </div>

        {/* Subtle staged cascade wave progression indicator when replay/simulation cascade is active */}
        {hasActiveCascadeNodes && !tableFallbackOpen && (
          <div
            aria-live="polite"
            className="liquid-glass inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-medium text-text-secondary"
          >
            <span className="text-text">{t.map.cascadeWave.label}:</span>
            {(
              [
                [0, t.map.cascadeWave.depth0],
                [1, t.map.cascadeWave.depth1],
                [2, t.map.cascadeWave.depth2],
              ] as const
            ).map(([stage, label], idx) => (
              <span key={stage} className="inline-flex items-center gap-1">
                {idx > 0 && <span aria-hidden="true">→</span>}
                <span
                  className={
                    cascadeWaveStage >= stage
                      ? isSimulatedOverlay
                        ? 'font-semibold text-status-simulated'
                        : 'font-semibold text-status-reported'
                      : 'opacity-45'
                  }
                >
                  {label}
                </span>
              </span>
            ))}
          </div>
        )}

        <StaleDataBanner floating />

        {mapError && !tableFallbackOpen && (
          <div className="rounded-2xl border border-status-unconfirmed/40 bg-surface p-3 text-xs shadow-lg space-y-2">
            <div className="flex items-start gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-status-unconfirmed mt-0.5" />
              <p className="text-text-secondary leading-relaxed">{t.map.fallbackBanner}</p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setTableFallbackOpen(true)}
                className="rounded-full bg-accent px-3 py-1 text-[11px] font-medium text-white cursor-pointer"
              >
                {t.map.openTable}
              </button>
              <button
                type="button"
                onClick={() => setMapError(false)}
                className="rounded-full border border-hairline px-3 py-1 text-[11px] text-text-secondary cursor-pointer"
              >
                {t.map.dismiss}
              </button>
            </div>
          </div>
        )}

        {/* Unlocated Places Drawer */}
        <AnimatePresence>
          {unlocatedOpen && (
            <motion.div
              key="unlocated-drawer"
              initial={{ opacity: 0, y: -8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.98 }}
              transition={springSnappy}
              className="max-h-[46dvh] overflow-y-auto rounded-2xl border border-hairline bg-surface p-3.5 shadow-xl space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-xs font-semibold text-text">
                    {t.map.unlocatedTitle} ({formatNumber(unlocatedItems.length, language)})
                  </h2>
                  <p className="mt-0.5 text-[11px] text-text-secondary">
                    {t.map.unlocatedDesc}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setUnlocatedOpen(false)}
                  aria-label={t.map.dismiss}
                  className="text-text-secondary hover:text-text cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              {mode === 'admin' && depotMissing && (
                <p className="rounded-lg border border-dashed border-hairline bg-bg px-2.5 py-1.5 text-[11px] text-text-secondary">
                  {t.map.depotUnlocated}
                </p>
              )}
              <div className="space-y-1">
                {unlocatedItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectAndFly(item.id, null)}
                    className="flex w-full items-center justify-between gap-2 rounded-xl border border-transparent bg-bg px-2.5 py-2 text-left text-xs hover:border-accent cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-text truncate">{item.name[language]}</p>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        <span className="text-[10px] text-text-secondary">
                          {t.map.nodeTypes[item.type]}
                        </span>
                        <ProvenanceBadge provenance={item.provenance} language={language} />
                      </div>
                    </div>
                    <StatusPill status={item.status} language={language} compact />
                  </button>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Top-Right Floating Liquid Glass Map Controls */}
      <div
        className={`fixed right-3 top-[60px] z-20 flex flex-col items-end gap-2 transition-all duration-200 md:top-3 ${rightControlOffset}`}
      >
        <ReactiveGlassSurface className="flex flex-col overflow-hidden rounded-2xl p-1 gap-0.5">
          <button
            type="button"
            onClick={() => mapRef.current?.zoomIn({ duration: 200 })}
            title={t.map.zoomIn}
            aria-label={t.map.zoomIn}
            className="flex h-9 w-9 items-center justify-center rounded-xl text-text hover:bg-text/8 cursor-pointer"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => mapRef.current?.zoomOut({ duration: 200 })}
            title={t.map.zoomOut}
            aria-label={t.map.zoomOut}
            className="flex h-9 w-9 items-center justify-center rounded-xl text-text hover:bg-text/8 cursor-pointer"
          >
            <Minus className="h-4 w-4" aria-hidden="true" />
          </button>
          <span className="mx-1.5 h-px bg-hairline" aria-hidden="true" />
          <button
            type="button"
            onClick={handleResetView}
            title={t.map.resetView}
            aria-label={t.map.resetView}
            className="flex h-9 w-9 items-center justify-center rounded-xl text-text hover:bg-text/8 cursor-pointer"
          >
            <Compass className="h-4 w-4" aria-hidden="true" />
          </button>
          <span className="mx-1.5 h-px bg-hairline" aria-hidden="true" />
          <button
            type="button"
            onClick={handleToggle3dTilt}
            title={t.three.mapTiltLabel}
            aria-label={t.three.mapTiltLabel}
            aria-pressed={is3dTilt}
            className={`flex h-9 w-9 flex-col items-center justify-center rounded-xl text-[10px] font-bold leading-none cursor-pointer transition-colors ${
              is3dTilt ? 'bg-accent text-white' : 'text-text hover:bg-text/8'
            }`}
          >
            <Box className="h-3 w-3 mb-0.5" aria-hidden="true" />
            <span>{is3dTilt ? t.three.map3d : t.three.map2d}</span>
          </button>
        </ReactiveGlassSurface>

        <ReactiveGlassSurface className="flex flex-col overflow-hidden rounded-2xl p-1 gap-0.5">
          <button
            type="button"
            onClick={() => setShowAreas((v) => !v)}
            title={t.map.toggleZones}
            aria-label={t.map.toggleZones}
            aria-pressed={showAreas}
            className={`flex h-9 w-9 items-center justify-center rounded-xl cursor-pointer transition-colors ${
              showAreas ? 'bg-accent text-white' : 'text-text hover:bg-text/8'
            }`}
          >
            <Layers className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setShowLines((v) => !v)}
            title={t.map.toggleLines}
            aria-label={t.map.toggleLines}
            aria-pressed={showLines}
            className={`flex h-9 w-9 items-center justify-center rounded-xl cursor-pointer transition-colors ${
              showLines ? 'bg-accent text-white' : 'text-text hover:bg-text/8'
            }`}
          >
            <GitBranch className="h-4 w-4" aria-hidden="true" />
          </button>
          {mode === 'admin' && (
            <button
              type="button"
              onClick={() => setShowResilience((v) => !v)}
              title={t.map.toggleResilience}
              aria-label={t.map.toggleResilience}
              aria-pressed={showResilience}
              className={`flex h-9 w-9 items-center justify-center rounded-xl cursor-pointer transition-colors ${
                showResilience ? 'bg-accent text-white' : 'text-text hover:bg-text/8'
              }`}
            >
              <Flame className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          <span className="mx-1.5 h-px bg-hairline" aria-hidden="true" />
          <button
            type="button"
            onClick={() => setTableFallbackOpen((v) => !v)}
            title={tableFallbackOpen ? t.map.toggleMap : t.map.toggleTable}
            aria-label={tableFallbackOpen ? t.map.toggleMap : t.map.toggleTable}
            aria-pressed={tableFallbackOpen}
            className={`flex h-9 w-9 items-center justify-center rounded-xl cursor-pointer transition-colors ${
              tableFallbackOpen ? 'bg-accent text-white' : 'text-text hover:bg-text/8'
            }`}
          >
            <Table2 className="h-4 w-4" aria-hidden="true" />
          </button>
        </ReactiveGlassSurface>

        {/* Legend toggle / panel */}
        {!tableFallbackOpen && (
          <div className="hidden sm:flex flex-col items-end gap-1.5">
            {showLegend ? (
              <ReactiveGlassSurface className="w-60 rounded-2xl p-3 text-[11px] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-text">{t.map.legendTitle}</span>
                  <button
                    type="button"
                    onClick={() => setShowLegend(false)}
                    aria-label={t.map.dismiss}
                    className="text-text-secondary hover:text-text cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-status-reported shrink-0" aria-hidden="true" />
                    <span className="text-text">{t.status.reported}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-status-unconfirmed shrink-0" aria-hidden="true" />
                    <span className="text-text">{t.status.unconfirmedShort}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-status-restored shrink-0" aria-hidden="true" />
                    <span className="text-text">{t.status.restored}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-status-no-report shrink-0" aria-hidden="true" />
                    <span className="text-text">{t.status.no_recent_report}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full border border-dashed border-status-simulated bg-status-simulated-bg shrink-0" aria-hidden="true" />
                    <span className="text-text">{t.status.simulated}</span>
                  </div>
                </div>
                {showLines && (
                  <div className="border-t border-hairline pt-2 space-y-1">
                    <span className="block text-[10px] font-semibold text-text-secondary">
                      {t.map.flow.title}
                    </span>
                    <div className="flex items-center gap-2 text-[10px]">
                      <span className="w-5 border-t-2 border-dashed border-accent shrink-0" aria-hidden="true" />
                      <span className="text-text">{t.map.flow.normal}</span>
                    </div>
                    <div className="flex items-center gap-2 text-[10px]">
                      <span className="w-5 border-t-2 border-dashed border-status-reported shrink-0" aria-hidden="true" />
                      <span className="text-text">{t.map.flow.disrupted}</span>
                    </div>
                    <div className="flex items-center gap-2 text-[10px]">
                      <span className="w-5 border-t-2 border-dashed border-status-simulated shrink-0" aria-hidden="true" />
                      <span className="text-text">{t.map.flow.simulated}</span>
                    </div>
                  </div>
                )}
                <p className="border-t border-hairline pt-2 text-[10px] leading-snug text-text-secondary">
                  {t.map.approxDisclaimer}
                </p>
              </ReactiveGlassSurface>
            ) : (
              <button
                type="button"
                onClick={() => setShowLegend(true)}
                className="liquid-glass liquid-glass-interactive rounded-full px-3 py-1.5 text-[11px] font-medium text-text cursor-pointer"
              >
                {t.map.legendTitle}
              </button>
            )}
          </div>
        )}
      </div>

      {/* 25–27 September 2026 Ramnagra Incident Replay Bar */}
      <AnimatePresence>
        {replayActive && replayFrames.length > 0 && (
          <ReplayBar
            key="ramnagra-replay-bar"
            frames={replayFrames}
            activeIndex={replayFrameIndex}
            language={language}
            sidebarExpanded={sidebarExpanded}
            inspectorOpen={Boolean(selectedId)}
            onSelectIndex={setReplayFrameIndex}
            onClose={() => setReplayActive(false)}
          />
        )}
      </AnimatePresence>

      {/* Detail Inspector Sheet */}
      <AnimatePresence>
        {selectedId && (
          <MapInspector
            key={selectedId}
            selectedId={selectedId}
            mode={mode}
            data={data}
            language={language}
            nodeStatuses={nodeStatuses}
            resilience={resilience}
            forecast={forecast}
            activeCascade={activeCascade}
            onSelectNode={(id) => handleSelectAndFly(id)}
            onClose={() => setSelectedId(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
