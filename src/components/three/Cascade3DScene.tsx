import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Compass,
  Eye,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { DatasetBundle, Provenance } from '../../data/types';
import type { CascadeResult, SimulationScenario } from '../../engine';
import { useAppStore } from '../../app/store';
import { getDictionary, localize } from '../../i18n';
import { ThreeCanvasHost, type ThreeSceneContext, type ThreeSceneController } from './ThreeCanvasHost';
import {
  damp,
  setupStudioEnvironment,
  usePrefersReducedMotion,
  useResolvedDarkMode,
} from './themeHelper';

interface Cascade3DSceneProps {
  data: DatasetBundle;
  scenario: SimulationScenario;
  cascade: CascadeResult;
  onTogglePlant?: (plantId: string) => void;
  onToggleTank?: (tankId: string) => void;
  className?: string;
}

type CameraPreset = 'iso' | 'top' | 'reset';

interface HoverNodeInfo {
  id: string;
  kind: 'plant' | 'tank' | 'zone';
  title: string;
  subtitle: string;
  deficitPct: number;
  provenance: Provenance;
  isFailed: boolean;
  canToggle: boolean;
  x: number;
  y: number;
}

interface InteractiveRef {
  id: string;
  kind: 'plant' | 'tank' | 'zone';
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  liquidMesh?: THREE.Mesh;
  liquidBaseY?: number;
  liquidMaxH?: number;
  liquidMat?: THREE.MeshStandardMaterial;
  haloMat: THREE.MeshStandardMaterial;
  shellMat?: THREE.MeshPhysicalMaterial;
  capMat?: THREE.MeshStandardMaterial;
}

interface PipeRef {
  from: string;
  to: string;
  curve: THREE.CatmullRomCurve3;
  mat: THREE.MeshStandardMaterial;
  isCut: boolean;
  isDisrupted: boolean;
}

const CAMERA_PRESETS: Record<CameraPreset, { pos: [number, number, number]; target: [number, number, number] }> = {
  reset: { pos: [0, 12.2, 21.5], target: [0, 0.5, 0.2] },
  iso: { pos: [16.5, 13.8, 16.5], target: [0, 0.4, 0.2] },
  top: { pos: [0, 26.5, 2.2], target: [0, 0, 0.2] },
};

/**
 * World B — Interactive 3D Plant -> Overhead Tank -> Locality Cascade Digital Twin.
 * Clicking any 3D Treatment Plant or Overhead Tank toggles a live simulated outage.
 */
export function Cascade3DScene({
  data,
  scenario,
  cascade,
  onTogglePlant,
  onToggleTank,
  className = '',
}: Cascade3DSceneProps) {
  const language = useAppStore((s) => s.language);
  const t = getDictionary(language);
  const isDark = useResolvedDarkMode();
  const reducedMotion = usePrefersReducedMotion();

  const [autoOrbit, setAutoOrbit] = useState(false);
  const [controlsOpen, setControlsOpen] = useState(true);
  const [hoverInfo, setHoverInfo] = useState<HoverNodeInfo | null>(null);

  const dataRef = useRef(data);
  const scenarioRef = useRef(scenario);
  const cascadeRef = useRef(cascade);
  const langRef = useRef(language);
  const isDarkRef = useRef(isDark);
  const reducedRef = useRef(reducedMotion);
  const autoOrbitRef = useRef(autoOrbit);
  const togglePlantRef = useRef(onTogglePlant);
  const toggleTankRef = useRef(onToggleTank);

  const presetRequestRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);

  useEffect(() => {
    dataRef.current = data;
  }, [data]);
  useEffect(() => {
    scenarioRef.current = scenario;
  }, [scenario]);
  useEffect(() => {
    cascadeRef.current = cascade;
  }, [cascade]);
  useEffect(() => {
    langRef.current = language;
  }, [language]);
  useEffect(() => {
    isDarkRef.current = isDark;
  }, [isDark]);
  useEffect(() => {
    reducedRef.current = reducedMotion;
  }, [reducedMotion]);
  useEffect(() => {
    autoOrbitRef.current = autoOrbit;
  }, [autoOrbit]);
  useEffect(() => {
    togglePlantRef.current = onTogglePlant;
  }, [onTogglePlant]);
  useEffect(() => {
    toggleTankRef.current = onToggleTank;
  }, [onToggleTank]);

  const applyPreset = useCallback((preset: CameraPreset) => {
    const cfg = CAMERA_PRESETS[preset];
    presetRequestRef.current = {
      pos: new THREE.Vector3(...cfg.pos),
      target: new THREE.Vector3(...cfg.target),
    };
  }, []);

  const summaryStats = useMemo(
    () => ({
      plantsAffected: cascade.totals.affectedPlantCount,
      tanksAffected: cascade.totals.affectedTankCount,
      zonesAffected: cascade.totals.affectedZoneCount,
    }),
    [cascade.totals],
  );

  const setup = useCallback((ctx: ThreeSceneContext): ThreeSceneController => {
    const { scene, camera, renderer, canvas, container, isSoftwareGl } = ctx;

    camera.position.set(...CAMERA_PRESETS.reset.pos);
    const disposeEnv = setupStudioEnvironment(renderer, scene, 0.05);

    const bgLight = new THREE.Color('#eef4fb');
    const bgDark = new THREE.Color('#070b14');
    const fog = new THREE.Fog(isDarkRef.current ? bgDark : bgLight, 24, 58);
    scene.fog = fog;
    scene.background = (isDarkRef.current ? bgDark : bgLight).clone();

    const hemi = new THREE.HemisphereLight(0xf6faff, 0xb8d0ec, isDarkRef.current ? 0.65 : 1.15);
    scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfffaf0, isDarkRef.current ? 1.4 : 1.6);
    key.position.set(14, 22, 14);
    scene.add(key);

    const rim = new THREE.DirectionalLight(0x38bdf8, isDarkRef.current ? 1.2 : 0.7);
    rim.position.set(-16, 10, -14);
    scene.add(rim);

    // Subtle architectural floor plane + grid (offset cleanly to avoid z-fighting)
    const floorGeo = new THREE.PlaneGeometry(54, 42);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({
      color: isDarkRef.current ? 0x0b1220 : 0xe4edf7,
      roughness: 0.88,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: 2,
      polygonOffsetUnits: 2,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.y = -0.04;
    scene.add(floor);

    const grid = new THREE.GridHelper(44, 28, 0x3b82f6, 0x94a3b8);
    grid.position.y = 0.0;
    const gridMats = Array.isArray(grid.material) ? grid.material : [grid.material];
    for (const gm of gridMats) {
      gm.transparent = true;
      gm.opacity = isDarkRef.current ? 0.2 : 0.16;
    }
    scene.add(grid);

    // OrbitControls
    const controls = new OrbitControls(camera, canvas);
    controls.target.set(...CAMERA_PRESETS.reset.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI * 0.46;
    controls.minPolarAngle = 0.16;
    controls.minDistance = 8.5;
    controls.maxDistance = 38;
    controls.autoRotateSpeed = 0.55;
    const onControlStart = () => {
      presetRequestRef.current = null;
    };
    controls.addEventListener('start', onControlStart);

    // Shared reusable metallic & structural materials
    const steelMat = new THREE.MeshStandardMaterial({
      color: isDarkRef.current ? 0x8ea7c4 : 0xb8c7d9,
      metalness: 0.76,
      roughness: 0.28,
    });
    const plinthMat = new THREE.MeshStandardMaterial({
      color: isDarkRef.current ? 0x1e293b : 0xd0dce9,
      metalness: 0.25,
      roughness: 0.6,
    });

    const bundle = dataRef.current;
    const nodePos = new Map<string, THREE.Vector3>();
    const interactiveRefs: InteractiveRef[] = [];
    const hitMeshes: THREE.Mesh[] = [];

    // 1. Back Tier: Water Treatment Plants (z = -7.6)
    const plantCount = bundle.plants.length;
    const plantSpan = Math.min(20, Math.max(10, (plantCount - 1) * 4.4));
    const maxCap = Math.max(1, ...bundle.plants.map((p) => p.capacityMld));

    bundle.plants.forEach((plant, i) => {
      const x = plantCount <= 1 ? 0 : -plantSpan / 2 + (i / (plantCount - 1)) * plantSpan;
      const z = -7.6;
      const capRatio = Math.max(0.35, plant.capacityMld / maxCap);
      const chamberH = 1.65 + capRatio * 1.9;
      const chamberR = 0.78 + capRatio * 0.36;

      const g = new THREE.Group();
      g.position.set(x, 0, z);

      // Base plinth (bottom-center grounded at y=0)
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(chamberR * 1.24, chamberR * 1.32, 0.24, 8),
        plinthMat,
      );
      base.position.y = 0.12;
      g.add(base);

      // Glowing capacity halo ring
      const haloMat = new THREE.MeshStandardMaterial({
        color: 0x0071e3,
        emissive: 0x0071e3,
        emissiveIntensity: 0.75,
        roughness: 0.25,
        metalness: 0.3,
      });
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(chamberR * 1.38, 0.055, 10, 36),
        haloMat,
      );
      halo.rotation.x = Math.PI / 2;
      halo.position.y = 0.08;
      g.add(halo);

      // Internal animated water volume
      const liquidMaxH = chamberH - 0.3;
      const liquidMat = new THREE.MeshStandardMaterial({
        color: 0x0284c7,
        emissive: 0x0071e3,
        emissiveIntensity: 0.35,
        roughness: 0.18,
        metalness: 0.08,
        transparent: true,
        opacity: 0.84,
      });
      const liquidGeo = new THREE.CylinderGeometry(chamberR * 0.82, chamberR * 0.82, 1, 20);
      liquidGeo.translate(0, 0.5, 0);
      const liquidMesh = new THREE.Mesh(liquidGeo, liquidMat);
      liquidMesh.position.y = 0.26;
      liquidMesh.scale.y = liquidMaxH;
      g.add(liquidMesh);

      // Translucent outer glass treatment chamber
      const shellMat = new THREE.MeshPhysicalMaterial({
        color: 0xe6f3ff,
        roughness: isSoftwareGl ? 0.14 : 0.07,
        metalness: 0.04,
        transmission: isSoftwareGl ? 0 : 0.72,
        thickness: isSoftwareGl ? 0 : 0.6,
        ior: 1.42,
        transparent: true,
        opacity: isSoftwareGl ? 0.36 : 0.58,
        depthWrite: false,
      });
      const shell = new THREE.Mesh(
        new THREE.CylinderGeometry(chamberR, chamberR, chamberH, 24),
        shellMat,
      );
      shell.position.y = 0.24 + chamberH / 2;
      g.add(shell);

      // Metallic top collar + roof fin
      const topCap = new THREE.Mesh(
        new THREE.CylinderGeometry(chamberR * 1.08, chamberR * 1.08, 0.14, 8),
        steelMat,
      );
      topCap.position.y = 0.24 + chamberH + 0.07;
      g.add(topCap);

      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 0.42, 8), steelMat);
      mast.position.y = 0.24 + chamberH + 0.35;
      g.add(mast);

      // Invisible generous raycast collider
      const hitMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(chamberR * 1.35, chamberR * 1.35, chamberH + 0.8, 12),
        new THREE.MeshBasicMaterial({ visible: false }),
      );
      hitMesh.position.y = (chamberH + 0.8) / 2;
      hitMesh.userData = { nodeId: plant.id, kind: 'plant' };
      g.add(hitMesh);
      hitMeshes.push(hitMesh);

      scene.add(g);
      nodePos.set(plant.id, new THREE.Vector3(x, 0.9, z));
      interactiveRefs.push({
        id: plant.id,
        kind: 'plant',
        group: g,
        hitMesh,
        liquidMesh,
        liquidBaseY: 0.26,
        liquidMaxH,
        liquidMat,
        haloMat,
        shellMat,
      });
    });

    // 2. Middle Tier: Overhead Tanks (staggered 2-row architectural arc around z = 0)
    const tanksSorted = [...bundle.tanks].sort((a, b) => {
      const pa = a.plantId ?? 'zzz';
      const pb = b.plantId ?? 'zzz';
      return pa < pb ? -1 : pa > pb ? 1 : a.id.localeCompare(b.id);
    });
    const tanksCount = tanksSorted.length;
    const colsPerRow = Math.ceil(tanksCount / 2);
    const tankSpan = Math.min(24, Math.max(12, (colsPerRow - 1) * 2.55));

    const strutGeo = new THREE.CylinderGeometry(0.045, 0.055, 1.05, 6);
    const tankBaseGeo = new THREE.CylinderGeometry(0.56, 0.62, 0.14, 12);
    const tankCollarGeo = new THREE.CylinderGeometry(0.54, 0.54, 0.09, 16);
    const tankShellGeo = new THREE.CylinderGeometry(0.49, 0.49, 1.35, 18);
    const tankLiquidGeo = new THREE.CylinderGeometry(0.41, 0.41, 1, 16);
    tankLiquidGeo.translate(0, 0.5, 0);
    const tankHaloGeo = new THREE.TorusGeometry(0.62, 0.036, 8, 28);

    tanksSorted.forEach((tank, i) => {
      const row = i % 2;
      const col = Math.floor(i / 2);
      const countInRow = row === 0 ? Math.ceil(tanksCount / 2) : Math.floor(tanksCount / 2);
      const x =
        countInRow <= 1
          ? 0
          : -tankSpan / 2 + (col / Math.max(1, countInRow - 1)) * tankSpan + (row === 1 ? 0.55 : 0);
      const z = row === 0 ? -1.45 : 1.55;

      const g = new THREE.Group();
      g.position.set(x, 0, z);

      // Plinth
      const base = new THREE.Mesh(tankBaseGeo, plinthMat);
      base.position.y = 0.07;
      g.add(base);

      // Halo ring
      const haloMat = new THREE.MeshStandardMaterial({
        color: tank.plantId === null ? 0x64748b : 0x0ea5e9,
        emissive: tank.plantId === null ? 0x475569 : 0x0284c7,
        emissiveIntensity: 0.55,
        roughness: 0.25,
        metalness: 0.2,
      });
      const halo = new THREE.Mesh(tankHaloGeo, haloMat);
      halo.rotation.x = Math.PI / 2;
      halo.position.y = 0.06;
      g.add(halo);

      // 4 elevated tower struts
      for (let s = 0; s < 4; s++) {
        const ang = (s * Math.PI) / 2 + Math.PI / 4;
        const strut = new THREE.Mesh(strutGeo, steelMat);
        strut.position.set(Math.cos(ang) * 0.34, 0.64, Math.sin(ang) * 0.34);
        g.add(strut);
      }

      // Platform collar
      const lowerCollar = new THREE.Mesh(tankCollarGeo, steelMat);
      lowerCollar.position.y = 1.18;
      g.add(lowerCollar);

      // Animated volumetric water column (height scales by 1 - deficitFraction)
      const liquidMaxH = 1.24;
      const liquidMat = new THREE.MeshStandardMaterial({
        color: 0x0ea5e9,
        emissive: 0x0071e3,
        emissiveIntensity: 0.32,
        roughness: 0.18,
        metalness: 0.06,
        transparent: true,
        opacity: 0.88,
      });
      const liquidMesh = new THREE.Mesh(tankLiquidGeo, liquidMat);
      liquidMesh.position.y = 1.23;
      liquidMesh.scale.y = liquidMaxH;
      g.add(liquidMesh);

      // Glass cylinder shell
      const shellMat = new THREE.MeshPhysicalMaterial({
        color: 0xeaf4ff,
        roughness: isSoftwareGl ? 0.14 : 0.07,
        metalness: 0.04,
        transmission: isSoftwareGl ? 0 : 0.68,
        thickness: isSoftwareGl ? 0 : 0.35,
        ior: 1.4,
        transparent: true,
        opacity: isSoftwareGl ? 0.34 : 0.52,
        depthWrite: false,
      });
      const shell = new THREE.Mesh(tankShellGeo, shellMat);
      shell.position.y = 1.88;
      g.add(shell);

      // Cap collar
      const capMat = new THREE.MeshStandardMaterial({
        color: isDarkRef.current ? 0x9ab4cf : 0xc2d0e0,
        metalness: 0.72,
        roughness: 0.28,
      });
      const upperCollar = new THREE.Mesh(tankCollarGeo, capMat);
      upperCollar.position.y = 2.58;
      g.add(upperCollar);

      const hitMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.72, 0.72, 2.75, 10),
        new THREE.MeshBasicMaterial({ visible: false }),
      );
      hitMesh.position.y = 1.38;
      hitMesh.userData = { nodeId: tank.id, kind: 'tank' };
      g.add(hitMesh);
      hitMeshes.push(hitMesh);

      scene.add(g);
      nodePos.set(tank.id, new THREE.Vector3(x, 1.3, z));
      interactiveRefs.push({
        id: tank.id,
        kind: 'tank',
        group: g,
        hitMesh,
        liquidMesh,
        liquidBaseY: 1.23,
        liquidMaxH,
        liquidMat,
        haloMat,
        shellMat,
        capMat,
      });
    });

    // 3. Front Tier: Locality / Zone Glass Pads (z = +7.4)
    const tankOrder = new Map(tanksSorted.map((tk, idx) => [tk.id, idx]));
    const zonesSorted = [...bundle.zones].sort((a, b) => {
      const ia = tankOrder.get(a.tankId) ?? 999;
      const ib = tankOrder.get(b.tankId) ?? 999;
      return ia - ib || a.id.localeCompare(b.id);
    });
    const zoneCount = zonesSorted.length;
    const zoneCols = Math.ceil(zoneCount / 2);
    const zoneSpan = Math.min(25, Math.max(12, (zoneCols - 1) * 2.35));
    const padGeo = new THREE.BoxGeometry(1.18, 0.24, 0.88);
    const padRimGeo = new THREE.BoxGeometry(1.28, 0.08, 0.98);

    zonesSorted.forEach((zone, i) => {
      const row = i % 2;
      const col = Math.floor(i / 2);
      const countInRow = row === 0 ? Math.ceil(zoneCount / 2) : Math.floor(zoneCount / 2);
      const x =
        countInRow <= 1
          ? 0
          : -zoneSpan / 2 + (col / Math.max(1, countInRow - 1)) * zoneSpan + (row === 1 ? 0.4 : 0);
      const z = row === 0 ? 6.5 : 8.5;

      const g = new THREE.Group();
      g.position.set(x, 0, z);

      const haloMat = new THREE.MeshStandardMaterial({
        color: 0x0284c7,
        emissive: 0x0071e3,
        emissiveIntensity: 0.42,
        roughness: 0.24,
        metalness: 0.22,
      });
      const rimPad = new THREE.Mesh(padRimGeo, haloMat);
      rimPad.position.y = 0.04;
      g.add(rimPad);

      const shellMat = new THREE.MeshPhysicalMaterial({
        color: isDarkRef.current ? 0x26354a : 0xf2f7fd,
        roughness: 0.16,
        metalness: 0.1,
        transparent: true,
        opacity: 0.86,
      });
      const popH = 0.9 + Math.min(1.6, zone.estimatedPopulation / 22000);
      const pad = new THREE.Mesh(padGeo, shellMat);
      pad.scale.y = popH;
      pad.position.y = 0.08 + (0.24 * popH) / 2;
      g.add(pad);

      const hitMesh = new THREE.Mesh(
        new THREE.BoxGeometry(1.4, 1.0, 1.15),
        new THREE.MeshBasicMaterial({ visible: false }),
      );
      hitMesh.position.y = 0.5;
      hitMesh.userData = { nodeId: zone.id, kind: 'zone' };
      g.add(hitMesh);
      hitMeshes.push(hitMesh);

      scene.add(g);
      nodePos.set(zone.id, new THREE.Vector3(x, 0.26, z));
      interactiveRefs.push({
        id: zone.id,
        kind: 'zone',
        group: g,
        hitMesh,
        haloMat,
        shellMat,
      });
    });

    // 4. Curved 3D Translucent Pipes (`TubeGeometry`) along dependency edges
    const pipes: PipeRef[] = [];
    const seenEdges = new Set<string>();
    const addPipe = (from: string, to: string, isPrimary: boolean) => {
      const keyStr = `${from}->${to}`;
      if (seenEdges.has(keyStr)) return;
      const p0 = nodePos.get(from);
      const p1 = nodePos.get(to);
      if (!p0 || !p1) return;
      seenEdges.add(keyStr);

      const midX = (p0.x + p1.x) * 0.5;
      const midZ = (p0.z + p1.z) * 0.5;
      const archY = Math.max(p0.y, p1.y) + (isPrimary ? 0.55 : 0.22);
      const curve = new THREE.CatmullRomCurve3([
        p0.clone(),
        new THREE.Vector3(THREE.MathUtils.lerp(p0.x, midX, 0.65), archY * 0.72, THREE.MathUtils.lerp(p0.z, midZ, 0.65)),
        new THREE.Vector3(THREE.MathUtils.lerp(p1.x, midX, 0.65), archY * 0.58, THREE.MathUtils.lerp(p1.z, midZ, 0.65)),
        p1.clone(),
      ]);

      const tubeGeo = new THREE.TubeGeometry(
        curve,
        isSoftwareGl ? 10 : 18,
        isPrimary ? 0.055 : 0.036,
        isSoftwareGl ? 5 : 7,
        false,
      );
      const mat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0284c7,
        emissiveIntensity: 0.28,
        roughness: 0.22,
        metalness: 0.12,
        transparent: true,
        opacity: isPrimary ? 0.55 : 0.4,
      });
      const mesh = new THREE.Mesh(tubeGeo, mat);
      scene.add(mesh);
      pipes.push({ from, to, curve, mat, isCut: false, isDisrupted: false });
    };

    for (const edge of bundle.edges) {
      const isPlantEdge = bundle.plants.some((p) => p.id === edge.from);
      addPipe(edge.from, edge.to, isPlantEdge);
    }
    // Also connect any zone directly to its tank if not present in edges
    for (const zone of bundle.zones) {
      addPipe(zone.tankId, zone.id, false);
    }

    // 5. InstancedMesh flowing water particles streaming along active pipes
    const dropletsPerPipe = isSoftwareGl ? 2 : 4;
    const totalDroplets = Math.max(1, pipes.length * dropletsPerPipe);
    const dropletGeo = new THREE.SphereGeometry(0.068, 6, 6);
    const dropletMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
    });
    const dropletMesh = new THREE.InstancedMesh(dropletGeo, dropletMat, totalDroplets);
    dropletMesh.frustumCulled = false;
    scene.add(dropletMesh);

    const dropAssignments = Array.from({ length: totalDroplets }, (_, idx) => ({
      pipeIdx: pipes.length > 0 ? idx % pipes.length : 0,
      offset: (Math.floor(idx / Math.max(1, pipes.length)) + (idx % 3) * 0.17) / dropletsPerPipe,
      speed: 0.26 + ((idx * 0.13) % 0.14),
    }));

    // Raycaster for hover tooltip & click-to-toggle outage (drag > 6px ignored)
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let downX = 0;
    let downY = 0;
    let lastHoverTime = 0;
    let hoveredId: string | null = null;

    const buildHoverInfo = (
      id: string,
      kind: 'plant' | 'tank' | 'zone',
      x: number,
      y: number,
    ): HoverNodeInfo | null => {
      const b = dataRef.current;
      const c = cascadeRef.current;
      const sc = scenarioRef.current;
      const lang = langRef.current;
      const dict = getDictionary(lang);

      if (kind === 'plant') {
        const plant = b.plants.find((p) => p.id === id);
        if (!plant) return null;
        const aff = c.plantById[id];
        const failed = (sc.failedPlantIds ?? []).includes(id);
        return {
          id,
          kind,
          title: localize(plant.name, lang),
          subtitle: `${plant.capacityMld} MLD · ${dict.three.clickToSimulate}`,
          deficitPct: Math.round((aff?.deficitFraction ?? 0) * 100),
          provenance: plant.provenance,
          isFailed: failed,
          canToggle: Boolean(togglePlantRef.current),
          x,
          y,
        };
      }
      if (kind === 'tank') {
        const tank = b.tanks.find((tk) => tk.id === id);
        if (!tank) return null;
        const aff = c.tankById[id];
        const failed = (sc.failedTankIds ?? []).includes(id);
        return {
          id,
          kind,
          title: localize(tank.name, lang),
          subtitle: `${tank.syntheticCapacityMl} ML · ${dict.three.clickToSimulate}`,
          deficitPct: Math.round((aff?.deficitFraction ?? 0) * 100),
          provenance: tank.provenance,
          isFailed: failed,
          canToggle: Boolean(toggleTankRef.current),
          x,
          y,
        };
      }
      const zone = b.zones.find((z) => z.id === id);
      if (!zone) return null;
      const aff = c.zoneById[id];
      return {
        id,
        kind,
        title: localize(zone.name, lang),
        subtitle: `~${zone.estimatedPopulation.toLocaleString()} pop`,
        deficitPct: Math.round((aff?.deficitFraction ?? 0) * 100),
        provenance: zone.provenance,
        isFailed: false,
        canToggle: false,
        x,
        y,
      };
    };

    const pickNode = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(hitMeshes, false);
      if (hits.length === 0) return null;
      const ud = hits[0].object.userData as { nodeId?: string; kind?: 'plant' | 'tank' | 'zone' };
      if (!ud.nodeId || !ud.kind) return null;
      return {
        nodeId: ud.nodeId,
        kind: ud.kind,
        localX: clientX - rect.left,
        localY: clientY - rect.top,
      };
    };

    const handlePointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverTime < 48) return; // ~20fps throttle
      lastHoverTime = now;
      const picked = pickNode(e.clientX, e.clientY);
      if (!picked) {
        if (hoveredId !== null) {
          hoveredId = null;
          canvas.style.cursor = 'grab';
          setHoverInfo(null);
        }
        return;
      }
      hoveredId = picked.nodeId;
      canvas.style.cursor = picked.kind === 'zone' ? 'default' : 'pointer';
      const info = buildHoverInfo(picked.nodeId, picked.kind, picked.localX, picked.localY);
      setHoverInfo(info);
    };

    const handlePointerLeave = () => {
      hoveredId = null;
      canvas.style.cursor = 'grab';
      setHoverInfo(null);
    };

    const handlePointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
      const picked = pickNode(e.clientX, e.clientY);
      if (!picked) return;
      if (picked.kind === 'plant') {
        togglePlantRef.current?.(picked.nodeId);
      } else if (picked.kind === 'tank') {
        toggleTankRef.current?.(picked.nodeId);
      }
    };

    canvas.style.cursor = 'grab';
    canvas.addEventListener('pointermove', handlePointerMove, { passive: true });
    canvas.addEventListener('pointerleave', handlePointerLeave);
    canvas.addEventListener('pointerdown', handlePointerDown);
    canvas.addEventListener('pointerup', handlePointerUp);

    // Pre-allocated temp colors & transforms
    const colNormal = new THREE.Color('#0071e3');
    const colNormalDark = new THREE.Color('#2997ff');
    const colAmber = new THREE.Color('#d97706');
    const colCrimson = new THREE.Color('#dc2626');
    const colMuted = new THREE.Color('#64748b');
    const colDropOk = new THREE.Color('#bae6fd');
    const colDropWarn = new THREE.Color('#fca5a5');
    const tempColor = new THREE.Color();
    const tempPos = new THREE.Vector3();
    const tempScale = new THREE.Vector3();
    const tempQuat = new THREE.Quaternion();
    const tempMat = new THREE.Matrix4();

    let simTime = 0;

    return {
      onFrame(delta) {
        const dark = isDarkRef.current;
        const motionScale = reducedRef.current ? 0.25 : 1.0;
        simTime += delta * motionScale;

        // Smooth camera background / fog tint
        const targetBg = dark ? bgDark : bgLight;
        if (scene.background instanceof THREE.Color) {
          scene.background.lerp(targetBg, 1 - Math.exp(-5 * delta));
        }
        fog.color.lerp(targetBg, 1 - Math.exp(-5 * delta));
        floorMat.color.lerp(dark ? new THREE.Color('#0b1220') : new THREE.Color('#e2ecf7'), 1 - Math.exp(-5 * delta));

        // Smooth preset transition
        if (presetRequestRef.current) {
          camera.position.lerp(presetRequestRef.current.pos, 1 - Math.exp(-6.5 * delta));
          controls.target.lerp(presetRequestRef.current.target, 1 - Math.exp(-6.5 * delta));
          if (
            camera.position.distanceTo(presetRequestRef.current.pos) < 0.08 &&
            controls.target.distanceTo(presetRequestRef.current.target) < 0.08
          ) {
            presetRequestRef.current = null;
          }
        }

        controls.autoRotate = autoOrbitRef.current && !reducedRef.current;
        controls.update();

        const c = cascadeRef.current;
        const sc = scenarioRef.current;
        const failedPlants = sc.failedPlantIds ?? [];
        const failedTanks = sc.failedTankIds ?? [];
        const activeEdges = new Set(c.activeEdgeIds);
        const cutEdges = new Set(c.cutEdgeIds);
        const pulse = 0.5 + 0.5 * Math.sin(simTime * 4.2);

        // Update plant, tank, and zone animated fill heights & halo colors
        for (let i = 0; i < interactiveRefs.length; i++) {
          const ref = interactiveRefs[i];
          const isHovered = hoveredId === ref.id;
          let deficit = 0;
          let directFail = false;

          if (ref.kind === 'plant') {
            deficit = c.plantById[ref.id]?.deficitFraction ?? 0;
            directFail = failedPlants.includes(ref.id);
          } else if (ref.kind === 'tank') {
            deficit = c.tankById[ref.id]?.deficitFraction ?? 0;
            directFail = failedTanks.includes(ref.id);
          } else {
            deficit = c.zoneById[ref.id]?.deficitFraction ?? 0;
          }

          const targetColor =
            directFail || deficit >= 0.8
              ? colCrimson
              : deficit > 0.05
                ? colAmber
                : dark
                  ? colNormalDark
                  : colNormal;

          ref.haloMat.color.lerp(targetColor, 1 - Math.exp(-7 * delta));
          ref.haloMat.emissive.lerp(targetColor, 1 - Math.exp(-7 * delta));
          ref.haloMat.emissiveIntensity =
            (deficit > 0.05 || directFail ? 0.75 + pulse * 0.75 : 0.42) + (isHovered ? 0.55 : 0);

          const hoverLift = isHovered ? 0.18 : 0;
          ref.group.position.y = damp(ref.group.position.y, hoverLift, 10, delta);

          if (ref.liquidMesh && ref.liquidMaxH && ref.liquidMat) {
            const fillFraction = Math.max(0.06, 1 - deficit);
            const targetH = ref.liquidMaxH * fillFraction;
            ref.liquidMesh.scale.y = damp(ref.liquidMesh.scale.y, targetH, 5.5, delta);
            ref.liquidMat.color.lerp(targetColor, 1 - Math.exp(-6 * delta));
            ref.liquidMat.emissive.lerp(targetColor, 1 - Math.exp(-6 * delta));
            ref.liquidMat.emissiveIntensity = deficit > 0.05 ? 0.45 + pulse * 0.35 : 0.25;
          }
        }

        // Update pipes
        for (let i = 0; i < pipes.length; i++) {
          const pipe = pipes[i];
          const eid = `${pipe.from}->${pipe.to}`;
          const isCut = cutEdges.has(eid);
          const fromDef =
            c.plantById[pipe.from]?.deficitFraction ??
            c.tankById[pipe.from]?.deficitFraction ??
            0;
          const isDisrupted = isCut || activeEdges.has(eid) || fromDef > 0.05;
          pipe.isCut = isCut;
          pipe.isDisrupted = isDisrupted;

          tempColor.copy(
            isCut
              ? colMuted
              : fromDef >= 0.8
                ? colCrimson
                : isDisrupted
                  ? colAmber
                  : dark
                    ? colNormalDark
                    : colNormal,
          );
          pipe.mat.color.lerp(tempColor, 1 - Math.exp(-6 * delta));
          pipe.mat.emissive.lerp(tempColor, 1 - Math.exp(-6 * delta));
          pipe.mat.opacity = isCut ? 0.16 : isDisrupted ? 0.55 + pulse * 0.22 : 0.44;
        }

        // Update flowing droplets along curves
        for (let i = 0; i < dropAssignments.length; i++) {
          const da = dropAssignments[i];
          const pipe = pipes[da.pipeIdx];
          if (!pipe || pipe.isCut) {
            tempScale.setScalar(0.0001);
            tempMat.compose(tempPos.set(0, -10, 0), tempQuat, tempScale);
            dropletMesh.setMatrixAt(i, tempMat);
            continue;
          }
          const speedMult = pipe.isDisrupted ? 0.32 : 1.0;
          const u = (da.offset + simTime * da.speed * speedMult) % 1;
          pipe.curve.getPointAt(u, tempPos);
          const scVal = pipe.isDisrupted ? 0.72 + pulse * 0.35 : 0.92;
          tempScale.setScalar(scVal);
          tempMat.compose(tempPos, tempQuat, tempScale);
          dropletMesh.setMatrixAt(i, tempMat);
          dropletMesh.setColorAt(i, pipe.isDisrupted ? colDropWarn : colDropOk);
        }
        dropletMesh.instanceMatrix.needsUpdate = true;
        if (dropletMesh.instanceColor) dropletMesh.instanceColor.needsUpdate = true;
      },
      onResize() {
        setHoverInfo(null);
      },
      onDispose() {
        controls.removeEventListener('start', onControlStart);
        controls.dispose();
        canvas.removeEventListener('pointermove', handlePointerMove);
        canvas.removeEventListener('pointerleave', handlePointerLeave);
        canvas.removeEventListener('pointerdown', handlePointerDown);
        canvas.removeEventListener('pointerup', handlePointerUp);
        disposeEnv();
        void container;
      },
    };
  }, []);

  return (
    <ThreeCanvasHost
      setup={setup}
      alpha={false}
      fov={44}
      near={0.2}
      far={120}
      ariaLabel={t.three.cascadeTitle}
      className={`rounded-[var(--radius-xl)] border border-hairline select-none ${className}`}
      fallback={
        <div className="p-6 text-center text-sm text-text-secondary">{t.three.webglFallback}</div>
      }
    >
      {/* Top-left subtle legend & provenance indicator */}
      <div className="pointer-events-none absolute left-3 top-3 z-10 flex flex-wrap items-center gap-1.5">
        <span className="hud-glass-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold">
          <Box className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
          <span>{t.three.cascadeTitle}</span>
        </span>
        <span className="hud-glass-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-medium opacity-90">
          <span>
            {summaryStats.plantsAffected}P · {summaryStats.tanksAffected}T · {summaryStats.zonesAffected}Z
          </span>
        </span>
      </div>

      {/* Hover Tooltip */}
      {hoverInfo && (
        <div
          className="pointer-events-none absolute z-20 max-w-[230px] rounded-xl px-3 py-2 text-xs hud-glass-pill shadow-lg"
          style={{
            left: `clamp(10px, ${hoverInfo.x + 14}px, calc(100% - 240px))`,
            top: `clamp(10px, ${hoverInfo.y - 14}px, calc(100% - 92px))`,
          }}
        >
          <div className="font-semibold leading-tight">{hoverInfo.title}</div>
          <div className="mt-0.5 text-[11px] opacity-80">{hoverInfo.subtitle}</div>
          <div className="mt-1 flex items-center justify-between gap-2 text-[10px]">
            <span
              className={
                hoverInfo.deficitPct >= 80
                  ? 'font-semibold text-status-reported'
                  : hoverInfo.deficitPct > 0
                    ? 'font-semibold text-status-unconfirmed'
                    : 'opacity-80'
              }
            >
              {hoverInfo.deficitPct > 0
                ? `${t.three.deficitLabel}: ${hoverInfo.deficitPct}%`
                : t.three.nominalFlow}
            </span>
            <span className="uppercase tracking-wider opacity-70">MODEL</span>
          </div>
        </div>
      )}

      {/* Compact Collapsible Bottom-Center Camera HUD */}
      <div className="absolute bottom-3 left-1/2 z-10 -translate-x-1/2 flex items-center gap-1.5">
        {controlsOpen ? (
          <div className="hud-glass-pill flex flex-wrap items-center justify-center gap-1 rounded-full p-1 text-[11px] font-medium">
            <button
              type="button"
              onClick={() => applyPreset('reset')}
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 hover:bg-accent/15 transition-colors cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>{t.three.resetCamera}</span>
            </button>
            <button
              type="button"
              onClick={() => applyPreset('top')}
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 hover:bg-accent/15 transition-colors cursor-pointer"
            >
              <Eye className="h-3 w-3" aria-hidden="true" />
              <span>{t.three.topDown}</span>
            </button>
            <button
              type="button"
              onClick={() => applyPreset('iso')}
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 hover:bg-accent/15 transition-colors cursor-pointer"
            >
              <Box className="h-3 w-3" aria-hidden="true" />
              <span>{t.three.isometric}</span>
            </button>
            <button
              type="button"
              onClick={() => setAutoOrbit((v) => !v)}
              aria-pressed={autoOrbit}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 transition-colors cursor-pointer ${
                autoOrbit ? 'bg-accent text-white' : 'hover:bg-accent/15'
              }`}
            >
              <Compass className="h-3 w-3" aria-hidden="true" />
              <span>{t.three.autoOrbit}</span>
            </button>
            <button
              type="button"
              onClick={() => setControlsOpen(false)}
              aria-label={t.three.hideControls}
              className="inline-flex h-6 w-6 items-center justify-center rounded-full hover:bg-accent/15 transition-colors cursor-pointer"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setControlsOpen(true)}
            aria-label={t.three.showControls}
            className="hud-glass-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-medium cursor-pointer"
          >
            <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
            <span>{t.three.showControls}</span>
          </button>
        )}
      </div>
    </ThreeCanvasHost>
  );
}

export default Cascade3DScene;
