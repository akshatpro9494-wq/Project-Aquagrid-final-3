import { useCallback, useEffect, useRef, useState } from 'react';
import { Box, Compass, Eye, Layers, RotateCcw } from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { HeatmapIntensityTier, NodeResilienceScore } from '../../engine';
import { useAppStore } from '../../app/store';
import { getDictionary, localize } from '../../i18n';
import { ThreeCanvasHost, type ThreeSceneContext, type ThreeSceneController } from './ThreeCanvasHost';
import {
  damp,
  setupStudioEnvironment,
  usePrefersReducedMotion,
  useResolvedDarkMode,
} from './themeHelper';

interface Resilience3DGridProps {
  nodes: NodeResilienceScore[];
  selectedNodeId: string | null;
  onSelectNode?: (id: string) => void;
  className?: string;
}

interface TowerHover {
  id: string;
  name: string;
  score: number;
  failures: number;
  tier: HeatmapIntensityTier;
  x: number;
  y: number;
}

const TIER_COLORS: Record<HeatmapIntensityTier, number> = {
  critical: 0xdc2626,
  high: 0xd97706,
  moderate: 0x0071e3,
  low: 0x10b981,
};

/**
 * World D2 — Interactive 3D Repeated-Failure & Resilience Relief Matrix for `/admin/analytics`.
 * Taller illuminated glass towers indicate higher modeled disruption vulnerability (100 - score)
 * and historical failure frequency. Clicking any tower expands its factors below.
 */
export function Resilience3DGrid({
  nodes,
  selectedNodeId,
  onSelectNode,
  className = '',
}: Resilience3DGridProps) {
  const language = useAppStore((s) => s.language);
  const t = getDictionary(language);
  const isDark = useResolvedDarkMode();
  const reducedMotion = usePrefersReducedMotion();

  const [autoOrbit, setAutoOrbit] = useState(false);
  const [hoverInfo, setHoverInfo] = useState<TowerHover | null>(null);

  const nodesRef = useRef(nodes);
  const selectedRef = useRef(selectedNodeId);
  const langRef = useRef(language);
  const isDarkRef = useRef(isDark);
  const reducedRef = useRef(reducedMotion);
  const autoOrbitRef = useRef(autoOrbit);
  const selectCbRef = useRef(onSelectNode);
  const presetReqRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);

  useEffect(() => {
    nodesRef.current = nodes;
  }, [nodes]);
  useEffect(() => {
    selectedRef.current = selectedNodeId;
  }, [selectedNodeId]);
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
    selectCbRef.current = onSelectNode;
  }, [onSelectNode]);

  const nodesKey = nodes.map((n) => n.id).join('|');

  const setup = useCallback(
    (ctx: ThreeSceneContext): ThreeSceneController => {
      const { scene, camera, renderer, canvas, isSoftwareGl } = ctx;

      camera.position.set(10.5, 9.2, 12.2);
      const disposeEnv = setupStudioEnvironment(renderer, scene, 0.05);

      const bgLight = new THREE.Color('#eef4fb');
      const bgDark = new THREE.Color('#070b14');
      scene.background = (isDarkRef.current ? bgDark : bgLight).clone();
      const fog = new THREE.Fog(isDarkRef.current ? bgDark : bgLight, 20, 46);
      scene.fog = fog;

      const hemi = new THREE.HemisphereLight(0xf6faff, 0xb8d0ec, 1.15);
      scene.add(hemi);
      const key = new THREE.DirectionalLight(0xfffaf2, 1.55);
      key.position.set(12, 18, 12);
      scene.add(key);
      const rim = new THREE.DirectionalLight(0x38bdf8, 0.9);
      rim.position.set(-10, 8, -10);
      scene.add(rim);

      const floorGeo = new THREE.PlaneGeometry(34, 34);
      floorGeo.rotateX(-Math.PI / 2);
      const floorMat = new THREE.MeshStandardMaterial({
        color: isDarkRef.current ? 0x0b1220 : 0xe3edf8,
        roughness: 0.88,
        metalness: 0.08,
        polygonOffset: true,
        polygonOffsetFactor: 2,
      });
      const floor = new THREE.Mesh(floorGeo, floorMat);
      floor.position.y = -0.03;
      scene.add(floor);

      const grid = new THREE.GridHelper(26, 20, 0x3b82f6, 0x94a3b8);
      const gMats = Array.isArray(grid.material) ? grid.material : [grid.material];
      for (const gm of gMats) {
        gm.transparent = true;
        gm.opacity = 0.16;
      }
      scene.add(grid);

      const controls = new OrbitControls(camera, canvas);
      controls.target.set(0, 1.4, 0);
      controls.enableDamping = !isSoftwareGl;
      controls.dampingFactor = 0.07;
      controls.maxPolarAngle = Math.PI * 0.46;
      controls.minPolarAngle = 0.16;
      controls.minDistance = 6.5;
      controls.maxDistance = 28;
      controls.autoRotateSpeed = 0.5;
      const onStart = () => {
        presetReqRef.current = null;
      };
      controls.addEventListener('start', onStart);

      const list = nodesRef.current.slice(0, 36);
      const cols = Math.max(1, Math.ceil(Math.sqrt(list.length * 1.35)));
      const rows = Math.max(1, Math.ceil(list.length / cols));
      const spacing = 1.95;

      const coreGeo = new THREE.CylinderGeometry(0.46, 0.46, 1, 6);
      coreGeo.translate(0, 0.5, 0);
      const baseGeo = new THREE.CylinderGeometry(0.62, 0.68, 0.12, 6);
      const collarGeo = new THREE.TorusGeometry(0.56, 0.032, 8, 24);

      interface TowerRef {
        id: string;
        tier: HeatmapIntensityTier;
        targetH: number;
        core: THREE.Mesh;
        coreMat: THREE.MeshPhysicalMaterial;
        collar: THREE.Mesh;
        collarMat: THREE.MeshStandardMaterial;
      }

      const towers: TowerRef[] = [];
      const hitMeshes: THREE.Mesh[] = [];

      list.forEach((node, i) => {
        const r = Math.floor(i / cols);
        const c = i % cols;
        const x = (c - (cols - 1) / 2) * spacing;
        const z = (r - (rows - 1) / 2) * spacing;

        const vulnerability = Math.max(0.08, (100 - node.score) / 100);
        const failBoost = Math.min(1.4, node.failureCount * 0.35);
        const targetH = 0.55 + vulnerability * 3.8 + failBoost;
        const hex = TIER_COLORS[node.heatmapTier];

        const baseMat = new THREE.MeshStandardMaterial({
          color: isDarkRef.current ? 0x1e293b : 0xcbd5e1,
          roughness: 0.5,
          metalness: 0.35,
        });
        const base = new THREE.Mesh(baseGeo, baseMat);
        base.position.set(x, 0.06, z);
        scene.add(base);

        const coreMat = new THREE.MeshPhysicalMaterial({
          color: hex,
          emissive: hex,
          emissiveIntensity: 0.28,
          roughness: 0.14,
          metalness: 0.08,
          clearcoat: 1,
          clearcoatRoughness: 0.06,
          transparent: true,
          opacity: 0.86,
        });
        const core = new THREE.Mesh(coreGeo, coreMat);
        core.position.set(x, 0.12, z);
        core.scale.y = 0.08;
        scene.add(core);

        const collarMat = new THREE.MeshStandardMaterial({
          color: hex,
          emissive: hex,
          emissiveIntensity: 0.72,
          roughness: 0.2,
          metalness: 0.25,
        });
        const collar = new THREE.Mesh(collarGeo, collarMat);
        collar.rotation.x = Math.PI / 2;
        collar.position.set(x, 0.18, z);
        scene.add(collar);

        const hitMesh = new THREE.Mesh(
          new THREE.CylinderGeometry(0.68, 0.68, targetH + 0.5, 8),
          new THREE.MeshBasicMaterial({ visible: false }),
        );
        hitMesh.position.set(x, (targetH + 0.5) / 2, z);
        hitMesh.userData = { nodeId: node.id };
        scene.add(hitMesh);
        hitMeshes.push(hitMesh);

        towers.push({
          id: node.id,
          tier: node.heatmapTier,
          targetH,
          core,
          coreMat,
          collar,
          collarMat,
        });
      });

      const raycaster = new THREE.Raycaster();
      const ndc = new THREE.Vector2();
      let hoveredId: string | null = null;
      let lastHover = 0;
      let downX = 0;
      let downY = 0;

      const pick = (clientX: number, clientY: number) => {
        const rect = canvas.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return null;
        ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(ndc, camera);
        const hits = raycaster.intersectObjects(hitMeshes, false);
        if (hits.length === 0) return null;
        const id = hits[0].object.userData.nodeId as string | undefined;
        if (!id) return null;
        return { id, lx: clientX - rect.left, ly: clientY - rect.top };
      };

      const onMove = (e: PointerEvent) => {
        const now = performance.now();
        if (now - lastHover < 48) return;
        lastHover = now;
        const hit = pick(e.clientX, e.clientY);
        if (!hit) {
          if (hoveredId !== null) {
            hoveredId = null;
            canvas.style.cursor = 'grab';
            setHoverInfo(null);
          }
          return;
        }
        hoveredId = hit.id;
        canvas.style.cursor = 'pointer';
        const node = nodesRef.current.find((n) => n.id === hit.id);
        if (!node) return;
        setHoverInfo({
          id: node.id,
          name: localize(node.name, langRef.current),
          score: node.score,
          failures: node.failureCount,
          tier: node.heatmapTier,
          x: hit.lx,
          y: hit.ly,
        });
      };

      const onLeave = () => {
        hoveredId = null;
        canvas.style.cursor = 'grab';
        setHoverInfo(null);
      };

      const onDown = (e: PointerEvent) => {
        downX = e.clientX;
        downY = e.clientY;
      };

      const onUp = (e: PointerEvent) => {
        if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
        const hit = pick(e.clientX, e.clientY);
        if (hit) selectCbRef.current?.(hit.id);
      };

      canvas.style.cursor = 'grab';
      canvas.addEventListener('pointermove', onMove, { passive: true });
      canvas.addEventListener('pointerleave', onLeave);
      canvas.addEventListener('pointerdown', onDown);
      canvas.addEventListener('pointerup', onUp);

      let simTime = 0;

      return {
        onFrame(delta) {
          const dark = isDarkRef.current;
          simTime += delta * (reducedRef.current ? 0.25 : 1);

          const targetBg = dark ? bgDark : bgLight;
          if (scene.background instanceof THREE.Color) {
            scene.background.lerp(targetBg, 1 - Math.exp(-5 * delta));
          }
          fog.color.lerp(targetBg, 1 - Math.exp(-5 * delta));
          floorMat.color.lerp(
            dark ? new THREE.Color('#0b1220') : new THREE.Color('#e3edf8'),
            1 - Math.exp(-5 * delta),
          );

          if (presetReqRef.current) {
            camera.position.lerp(presetReqRef.current.pos, 1 - Math.exp(-6.5 * delta));
            controls.target.lerp(presetReqRef.current.target, 1 - Math.exp(-6.5 * delta));
            if (camera.position.distanceTo(presetReqRef.current.pos) < 0.08) {
              presetReqRef.current = null;
            }
          }

          controls.autoRotate = autoOrbitRef.current && !reducedRef.current;
          controls.update();

          const sel = selectedRef.current;
          const pulse = 0.5 + 0.5 * Math.sin(simTime * 3.6);

          for (let i = 0; i < towers.length; i++) {
            const tw = towers[i];
            const isFocus = sel === tw.id || hoveredId === tw.id;
            const h = damp(tw.core.scale.y, tw.targetH * (isFocus ? 1.07 : 1), 6.2, delta);
            tw.core.scale.y = h;
            tw.collar.position.y = 0.12 + h;
            tw.coreMat.emissiveIntensity =
              (tw.tier === 'critical' ? 0.4 + pulse * 0.35 : 0.25) + (isFocus ? 0.45 : 0);
            tw.collarMat.emissiveIntensity = isFocus ? 1.35 : 0.72;
          }
        },
        onDispose() {
          controls.removeEventListener('start', onStart);
          controls.dispose();
          canvas.removeEventListener('pointermove', onMove);
          canvas.removeEventListener('pointerleave', onLeave);
          canvas.removeEventListener('pointerdown', onDown);
          canvas.removeEventListener('pointerup', onUp);
          disposeEnv();
        },
      };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [nodesKey],
  );

  return (
    <ThreeCanvasHost
      key={nodesKey || 'empty'}
      setup={setup}
      alpha={false}
      fov={42}
      near={0.2}
      far={90}
      ariaLabel={t.three.resilienceTitle}
      className={`rounded-[var(--radius-xl)] border border-hairline select-none ${className}`}
      fallback={
        <div className="p-6 text-center text-sm text-text-secondary">{t.three.webglFallback}</div>
      }
    >
      {/* Top-left legend */}
      <div className="pointer-events-none absolute left-3 top-3 z-10 flex flex-wrap items-center gap-1.5">
        <span className="hud-glass-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold">
          <Layers className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
          <span>{t.three.resilienceTitle}</span>
        </span>
        <span className="hud-glass-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px]">
          <span className="h-2 w-2 rounded-full bg-status-reported" />
          <span>{t.analytics.tierFilter.critical}</span>
          <span className="ml-1 h-2 w-2 rounded-full bg-status-unconfirmed" />
          <span>{t.analytics.tierFilter.high}</span>
          <span className="ml-1 h-2 w-2 rounded-full bg-accent" />
          <span>{t.analytics.tierFilter.moderate}</span>
          <span className="ml-1 h-2 w-2 rounded-full bg-status-restored" />
          <span>{t.analytics.tierFilter.low}</span>
        </span>
      </div>

      {/* Hover tooltip */}
      {hoverInfo && (
        <div
          className="pointer-events-none absolute z-20 max-w-[230px] rounded-xl px-3 py-2 text-xs hud-glass-pill shadow-lg"
          style={{
            left: `clamp(10px, ${hoverInfo.x + 12}px, calc(100% - 240px))`,
            top: `clamp(10px, ${hoverInfo.y - 12}px, calc(100% - 92px))`,
          }}
        >
          <div className="font-semibold leading-tight">{hoverInfo.name}</div>
          <div className="mt-1 flex items-center justify-between gap-3 text-[11px] tabular-nums">
            <span>{hoverInfo.score}/100</span>
            <span className="opacity-80">
              {hoverInfo.failures} {t.analytics.failures}
            </span>
          </div>
          <div className="mt-0.5 text-[10px] uppercase tracking-wider opacity-70">
            MODEL_OUTPUT · {hoverInfo.tier}
          </div>
        </div>
      )}

      {/* Bottom camera dock */}
      <div className="absolute bottom-3 left-1/2 z-10 -translate-x-1/2">
        <div className="hud-glass-pill flex items-center gap-1 rounded-full p-1 text-[11px] font-medium">
          <button
            type="button"
            onClick={() => {
              presetReqRef.current = {
                pos: new THREE.Vector3(10.5, 9.2, 12.2),
                target: new THREE.Vector3(0, 1.4, 0),
              };
            }}
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 hover:bg-accent/15 transition-colors cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>{t.three.resetCamera}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              presetReqRef.current = {
                pos: new THREE.Vector3(0, 20, 1.8),
                target: new THREE.Vector3(0, 0, 0),
              };
            }}
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 hover:bg-accent/15 transition-colors cursor-pointer"
          >
            <Eye className="h-3 w-3" aria-hidden="true" />
            <span>{t.three.topDown}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              presetReqRef.current = {
                pos: new THREE.Vector3(-11.2, 8.4, 11.2),
                target: new THREE.Vector3(0, 1.4, 0),
              };
            }}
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
        </div>
      </div>
    </ThreeCanvasHost>
  );
}

export default Resilience3DGrid;
