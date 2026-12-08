import { useCallback, useEffect, useRef, useState } from 'react';
import { BarChart3, Box, Compass, Eye, RotateCcw } from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { ZoneAllocation } from '../../engine';
import { useAppStore } from '../../app/store';
import { getDictionary, localize } from '../../i18n';
import { ThreeCanvasHost, type ThreeSceneContext, type ThreeSceneController } from './ThreeCanvasHost';
import {
  damp,
  setupStudioEnvironment,
  usePrefersReducedMotion,
  useResolvedDarkMode,
} from './themeHelper';

export type EquityChartMode = 'both' | 'need_weighted' | 'nearest_first';

interface Equity3DChartProps {
  needZones: ZoneAllocation[];
  nearestZones: ZoneAllocation[];
  viewMode: EquityChartMode;
  selectedZoneId: string | null;
  targetLpp: number;
  onSelectZone?: (zoneId: string) => void;
  className?: string;
}

interface BarHoverInfo {
  zoneId: string;
  zoneName: string;
  needLpp: number;
  nearestLpp: number;
  priority: number;
  deltaLpp: number;
  x: number;
  y: number;
}

/**
 * World D1 — Interactive 3D Crystal Bar Landscape for `/admin/allocation`.
 * Compares Need-Weighted vs Nearest-First tanker litres-per-person across Jabalpur zones.
 */
export function Equity3DChart({
  needZones,
  nearestZones,
  viewMode,
  selectedZoneId,
  targetLpp,
  onSelectZone,
  className = '',
}: Equity3DChartProps) {
  const language = useAppStore((s) => s.language);
  const t = getDictionary(language);
  const isDark = useResolvedDarkMode();
  const reducedMotion = usePrefersReducedMotion();

  const [autoOrbit, setAutoOrbit] = useState(false);
  const [hoverInfo, setHoverInfo] = useState<BarHoverInfo | null>(null);

  const needRef = useRef(needZones);
  const nearestRef = useRef(nearestZones);
  const viewModeRef = useRef(viewMode);
  const selectedRef = useRef(selectedZoneId);
  const targetLppRef = useRef(targetLpp);
  const langRef = useRef(language);
  const isDarkRef = useRef(isDark);
  const reducedRef = useRef(reducedMotion);
  const autoOrbitRef = useRef(autoOrbit);
  const selectCbRef = useRef(onSelectZone);
  const presetReqRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);

  useEffect(() => {
    needRef.current = needZones;
  }, [needZones]);
  useEffect(() => {
    nearestRef.current = nearestZones;
  }, [nearestZones]);
  useEffect(() => {
    viewModeRef.current = viewMode;
  }, [viewMode]);
  useEffect(() => {
    selectedRef.current = selectedZoneId;
  }, [selectedZoneId]);
  useEffect(() => {
    targetLppRef.current = targetLpp;
  }, [targetLpp]);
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
    selectCbRef.current = onSelectZone;
  }, [onSelectZone]);

  const zoneIdsKey = needZones.map((z) => z.zoneId).join('|');

  const setup = useCallback(
    (ctx: ThreeSceneContext): ThreeSceneController => {
      const { scene, camera, renderer, canvas, isSoftwareGl } = ctx;

      camera.position.set(0, 7.6, 15.2);
      const disposeEnv = setupStudioEnvironment(renderer, scene, 0.05);

      const bgLight = new THREE.Color('#eef4fb');
      const bgDark = new THREE.Color('#070b14');
      scene.background = (isDarkRef.current ? bgDark : bgLight).clone();
      const fog = new THREE.Fog(isDarkRef.current ? bgDark : bgLight, 20, 48);
      scene.fog = fog;

      const hemi = new THREE.HemisphereLight(0xf6faff, 0xb8d0ec, 1.15);
      scene.add(hemi);
      const key = new THREE.DirectionalLight(0xfffaf2, 1.55);
      key.position.set(10, 16, 12);
      scene.add(key);
      const rim = new THREE.DirectionalLight(0x38bdf8, 0.9);
      rim.position.set(-10, 8, -10);
      scene.add(rim);

      const floorGeo = new THREE.PlaneGeometry(40, 24);
      floorGeo.rotateX(-Math.PI / 2);
      const floorMat = new THREE.MeshStandardMaterial({
        color: isDarkRef.current ? 0x0b1220 : 0xe3edf8,
        roughness: 0.86,
        metalness: 0.08,
        polygonOffset: true,
        polygonOffsetFactor: 2,
      });
      const floor = new THREE.Mesh(floorGeo, floorMat);
      floor.position.y = -0.02;
      scene.add(floor);

      const grid = new THREE.GridHelper(32, 24, 0x3b82f6, 0x94a3b8);
      const gMats = Array.isArray(grid.material) ? grid.material : [grid.material];
      for (const gm of gMats) {
        gm.transparent = true;
        gm.opacity = 0.16;
      }
      scene.add(grid);

      const controls = new OrbitControls(camera, canvas);
      controls.target.set(0, 1.8, 0);
      controls.enableDamping = !isSoftwareGl;
      controls.dampingFactor = 0.07;
      controls.maxPolarAngle = Math.PI * 0.46;
      controls.minPolarAngle = 0.18;
      controls.minDistance = 7;
      controls.maxDistance = 28;
      controls.autoRotateSpeed = 0.5;
      const onStart = () => {
        presetReqRef.current = null;
      };
      controls.addEventListener('start', onStart);

      // Build paired translucent crystal prism bars for up to 24 zones
      const zones = needRef.current.slice(0, 24);
      const count = zones.length;
      const span = Math.min(20, Math.max(6, (count - 1) * 1.12));
      const barW = count > 14 ? 0.34 : 0.44;
      const barGeo = new THREE.BoxGeometry(barW, 1, barW);
      barGeo.translate(0, 0.5, 0);
      const baseGeo = new THREE.BoxGeometry(barW * 2.45, 0.08, barW * 1.5);

      const maxBarH = 5.4;

      // Target L/person reference glass rail
      const refLineGeo = new THREE.BoxGeometry(span + 2.2, 0.035, 0.045);
      const refLineMat = new THREE.MeshBasicMaterial({
        color: 0x10b981,
        transparent: true,
        opacity: 0.65,
      });
      const refLine = new THREE.Mesh(refLineGeo, refLineMat);
      refLine.position.set(0, 2.5, -0.65);
      scene.add(refLine);

      interface ZoneBarRef {
        zoneId: string;
        needBar: THREE.Mesh;
        needMat: THREE.MeshPhysicalMaterial;
        nearestBar: THREE.Mesh;
        nearestMat: THREE.MeshPhysicalMaterial;
        plinthMat: THREE.MeshStandardMaterial;
        x: number;
      }

      const barRefs: ZoneBarRef[] = [];
      const hitMeshes: THREE.Mesh[] = [];

      zones.forEach((z, i) => {
        const x = count <= 1 ? 0 : -span / 2 + (i / (count - 1)) * span;

        const plinthMat = new THREE.MeshStandardMaterial({
          color: 0x94a3b8,
          emissive: 0x0071e3,
          emissiveIntensity: 0,
          roughness: 0.35,
          metalness: 0.3,
        });
        const plinth = new THREE.Mesh(baseGeo, plinthMat);
        plinth.position.set(x, 0.04, 0);
        scene.add(plinth);

        const needMat = new THREE.MeshPhysicalMaterial({
          color: 0x0071e3,
          emissive: 0x0052b3,
          emissiveIntensity: 0.32,
          roughness: 0.14,
          metalness: 0.08,
          clearcoat: 1,
          clearcoatRoughness: 0.06,
          transparent: true,
          opacity: 0.9,
        });
        const needBar = new THREE.Mesh(barGeo, needMat);
        needBar.position.set(x - barW * 0.56, 0.08, 0.14);
        needBar.scale.y = 0.05;
        scene.add(needBar);

        const nearestMat = new THREE.MeshPhysicalMaterial({
          color: 0x64748b,
          emissive: 0x334155,
          emissiveIntensity: 0.15,
          roughness: 0.24,
          metalness: 0.18,
          clearcoat: 0.6,
          transparent: true,
          opacity: 0.78,
        });
        const nearestBar = new THREE.Mesh(barGeo, nearestMat);
        nearestBar.position.set(x + barW * 0.56, 0.08, -0.14);
        nearestBar.scale.y = 0.05;
        scene.add(nearestBar);

        const hitMesh = new THREE.Mesh(
          new THREE.BoxGeometry(barW * 2.5, maxBarH + 0.6, barW * 2.6),
          new THREE.MeshBasicMaterial({ visible: false }),
        );
        hitMesh.position.set(x, (maxBarH + 0.6) / 2, 0);
        hitMesh.userData = { zoneId: z.zoneId };
        scene.add(hitMesh);
        hitMeshes.push(hitMesh);

        barRefs.push({
          zoneId: z.zoneId,
          needBar,
          needMat,
          nearestBar,
          nearestMat,
          plinthMat,
          x,
        });
      });

      // Raycasting hover & click
      const raycaster = new THREE.Raycaster();
      const ndc = new THREE.Vector2();
      let hoveredZoneId: string | null = null;
      let lastHover = 0;
      let downX = 0;
      let downY = 0;

      const pickZone = (clientX: number, clientY: number) => {
        const rect = canvas.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return null;
        ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(ndc, camera);
        const hits = raycaster.intersectObjects(hitMeshes, false);
        if (hits.length === 0) return null;
        const zoneId = hits[0].object.userData.zoneId as string | undefined;
        if (!zoneId) return null;
        return { zoneId, lx: clientX - rect.left, ly: clientY - rect.top };
      };

      const onMove = (e: PointerEvent) => {
        const now = performance.now();
        if (now - lastHover < 48) return;
        lastHover = now;
        const hit = pickZone(e.clientX, e.clientY);
        if (!hit) {
          if (hoveredZoneId !== null) {
            hoveredZoneId = null;
            canvas.style.cursor = 'grab';
            setHoverInfo(null);
          }
          return;
        }
        hoveredZoneId = hit.zoneId;
        canvas.style.cursor = 'pointer';
        const nz = needRef.current.find((r) => r.zoneId === hit.zoneId);
        const fz = nearestRef.current.find((r) => r.zoneId === hit.zoneId);
        if (!nz) return;
        const needLpp = nz.totalReliefLitresPerPerson;
        const nearLpp = fz?.totalReliefLitresPerPerson ?? 0;
        setHoverInfo({
          zoneId: nz.zoneId,
          zoneName: localize(nz.zoneName, langRef.current),
          needLpp,
          nearestLpp: nearLpp,
          priority: nz.initialPriority,
          deltaLpp: needLpp - nearLpp,
          x: hit.lx,
          y: hit.ly,
        });
      };

      const onLeave = () => {
        hoveredZoneId = null;
        canvas.style.cursor = 'grab';
        setHoverInfo(null);
      };

      const onDown = (e: PointerEvent) => {
        downX = e.clientX;
        downY = e.clientY;
      };

      const onUp = (e: PointerEvent) => {
        if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
        const hit = pickZone(e.clientX, e.clientY);
        if (hit) {
          selectCbRef.current?.(hit.zoneId);
        }
      };

      canvas.style.cursor = 'grab';
      canvas.addEventListener('pointermove', onMove, { passive: true });
      canvas.addEventListener('pointerleave', onLeave);
      canvas.addEventListener('pointerdown', onDown);
      canvas.addEventListener('pointerup', onUp);

      const needColLight = new THREE.Color('#0071e3');
      const needColDark = new THREE.Color('#2997ff');
      const nearColLight = new THREE.Color('#64748b');
      const nearColDark = new THREE.Color('#94a3b8');

      return {
        onFrame(delta) {
          const dark = isDarkRef.current;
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

          const needMap = new Map(needRef.current.map((r) => [r.zoneId, r]));
          const nearMap = new Map(nearestRef.current.map((r) => [r.zoneId, r]));

          let peak = Math.max(targetLppRef.current * 1.15, 5);
          for (const r of needRef.current) peak = Math.max(peak, r.totalReliefLitresPerPerson);
          for (const r of nearestRef.current) peak = Math.max(peak, r.totalReliefLitresPerPerson);

          const targetLineY = 0.08 + (targetLppRef.current / peak) * maxBarH;
          refLine.position.y = damp(refLine.position.y, targetLineY, 6, delta);

          const mode = viewModeRef.current;
          const sel = selectedRef.current;

          for (let i = 0; i < barRefs.length; i++) {
            const br = barRefs[i];
            const nz = needMap.get(br.zoneId);
            const fz = nearMap.get(br.zoneId);
            const isFocus = sel === br.zoneId || hoveredZoneId === br.zoneId;

            const nVal = nz?.totalReliefLitresPerPerson ?? 0;
            const fVal = fz?.totalReliefLitresPerPerson ?? 0;

            const nHeight = mode === 'nearest_first' ? 0.04 : Math.max(0.06, (nVal / peak) * maxBarH);
            const fHeight = mode === 'need_weighted' ? 0.04 : Math.max(0.06, (fVal / peak) * maxBarH);

            br.needBar.scale.y = damp(br.needBar.scale.y, nHeight, 6.5, delta);
            br.nearestBar.scale.y = damp(br.nearestBar.scale.y, fHeight, 6.5, delta);

            const nTargetX = mode === 'need_weighted' ? br.x : br.x - barW * 0.56;
            const fTargetX = mode === 'nearest_first' ? br.x : br.x + barW * 0.56;
            br.needBar.position.x = damp(br.needBar.position.x, nTargetX, 7, delta);
            br.nearestBar.position.x = damp(br.nearestBar.position.x, fTargetX, 7, delta);

            br.needMat.color.lerp(dark ? needColDark : needColLight, 1 - Math.exp(-6 * delta));
            br.nearestMat.color.lerp(dark ? nearColDark : nearColLight, 1 - Math.exp(-6 * delta));

            br.needMat.opacity = damp(
              br.needMat.opacity,
              mode === 'nearest_first' ? 0.14 : isFocus ? 0.98 : 0.86,
              7,
              delta,
            );
            br.nearestMat.opacity = damp(
              br.nearestMat.opacity,
              mode === 'need_weighted' ? 0.14 : isFocus ? 0.94 : 0.72,
              7,
              delta,
            );
            br.needMat.emissiveIntensity = isFocus ? 0.78 : 0.28;
            br.plinthMat.emissiveIntensity = isFocus ? 0.85 : 0;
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
    // Rebuild meshes only when zone set changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [zoneIdsKey],
  );

  return (
    <ThreeCanvasHost
      key={zoneIdsKey || 'empty'}
      setup={setup}
      alpha={false}
      fov={40}
      near={0.2}
      far={90}
      ariaLabel={t.three.equityTitle}
      className={`rounded-[var(--radius-xl)] border border-hairline select-none ${className}`}
      fallback={
        <div className="p-6 text-center text-sm text-text-secondary">{t.three.webglFallback}</div>
      }
    >
      {/* Top-left legend */}
      <div className="pointer-events-none absolute left-3 top-3 z-10 flex flex-wrap items-center gap-1.5">
        <span className="hud-glass-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold">
          <BarChart3 className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
          <span>{t.three.equityTitle}</span>
        </span>
        <span className="hud-glass-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px]">
          <span className="h-2 w-2 rounded-full bg-accent" />
          <span>{t.allocation.needWeighted}</span>
          <span className="ml-1 h-2 w-2 rounded-full bg-slate-400" />
          <span>{t.allocation.nearestFirst}</span>
        </span>
      </div>

      {/* Hover tooltip */}
      {hoverInfo && (
        <div
          className="pointer-events-none absolute z-20 max-w-[230px] rounded-xl px-3 py-2 text-xs hud-glass-pill shadow-lg"
          style={{
            left: `clamp(10px, ${hoverInfo.x + 12}px, calc(100% - 240px))`,
            top: `clamp(10px, ${hoverInfo.y - 12}px, calc(100% - 102px))`,
          }}
        >
          <div className="font-semibold leading-tight">{hoverInfo.zoneName}</div>
          <div className="mt-1 space-y-0.5 text-[11px] tabular-nums">
            <div className="flex justify-between gap-3">
              <span className="text-accent">{t.allocation.needWeighted}:</span>
              <span className="font-semibold">{hoverInfo.needLpp.toFixed(1)} L/p</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="opacity-75">{t.allocation.nearestFirst}:</span>
              <span>{hoverInfo.nearestLpp.toFixed(1)} L/p</span>
            </div>
            <div className="flex justify-between gap-3 text-[10px] opacity-80 pt-0.5 border-t border-white/10">
              <span>Δ: {hoverInfo.deltaLpp >= 0 ? '+' : ''}{hoverInfo.deltaLpp.toFixed(1)} L/p</span>
              <span>P: {hoverInfo.priority.toFixed(0)}</span>
            </div>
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
                pos: new THREE.Vector3(0, 7.6, 15.2),
                target: new THREE.Vector3(0, 1.8, 0),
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
                pos: new THREE.Vector3(0, 18.5, 2.2),
                target: new THREE.Vector3(0, 0.5, 0),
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
                pos: new THREE.Vector3(11.5, 8.8, 11.5),
                target: new THREE.Vector3(0, 1.6, 0),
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

export default Equity3DChart;
