import { useCallback, useEffect, useRef, useState } from 'react';
import { Compass, Droplets, RotateCcw } from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { HouseholdReserveStatus } from '../../engine';
import { useAppStore } from '../../app/store';
import { getDictionary } from '../../i18n';
import { ThreeCanvasHost, type ThreeSceneContext, type ThreeSceneController } from './ThreeCanvasHost';
import {
  damp,
  setupStudioEnvironment,
  usePrefersReducedMotion,
  useResolvedDarkMode,
} from './themeHelper';

interface HouseholdTank3DProps {
  storedLitres: number;
  requiredLitres: number;
  recommendedTargetL: number;
  reserveStatus: HouseholdReserveStatus;
  className?: string;
}

/**
 * World C — Interactive 3D Glass Cylindrical Household Water Tank for `/citizen/calculator`.
 * Features a real-time sloshing liquid surface responding to drag & slider edits,
 * calibrated graduation rings, and a glowing Required Emergency Level threshold ring.
 */
export function HouseholdTank3D({
  storedLitres,
  requiredLitres,
  recommendedTargetL,
  reserveStatus,
  className = '',
}: HouseholdTank3DProps) {
  const language = useAppStore((s) => s.language);
  const t = getDictionary(language);
  const isDark = useResolvedDarkMode();
  const reducedMotion = usePrefersReducedMotion();

  const [autoOrbit, setAutoOrbit] = useState(true);

  const storedRef = useRef(storedLitres);
  const requiredRef = useRef(requiredLitres);
  const targetRef = useRef(recommendedTargetL);
  const statusRef = useRef(reserveStatus);
  const isDarkRef = useRef(isDark);
  const reducedRef = useRef(reducedMotion);
  const autoOrbitRef = useRef(autoOrbit);
  const sloshImpulseRef = useRef(0.18);
  const resetReqRef = useRef(false);

  useEffect(() => {
    const diff = Math.abs(storedLitres - storedRef.current);
    if (diff > 0) {
      sloshImpulseRef.current = Math.min(0.45, sloshImpulseRef.current + Math.min(0.28, diff / 220));
    }
    storedRef.current = storedLitres;
  }, [storedLitres]);

  useEffect(() => {
    requiredRef.current = requiredLitres;
  }, [requiredLitres]);

  useEffect(() => {
    targetRef.current = recommendedTargetL;
  }, [recommendedTargetL]);

  useEffect(() => {
    statusRef.current = reserveStatus;
  }, [reserveStatus]);

  useEffect(() => {
    isDarkRef.current = isDark;
  }, [isDark]);

  useEffect(() => {
    reducedRef.current = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    autoOrbitRef.current = autoOrbit;
  }, [autoOrbit]);

  const setup = useCallback((ctx: ThreeSceneContext): ThreeSceneController => {
    const { scene, camera, renderer, canvas, isSoftwareGl } = ctx;

    camera.position.set(0, 2.35, 6.25);
    const disposeEnv = setupStudioEnvironment(renderer, scene, 0.04);

    const hemi = new THREE.HemisphereLight(0xf6faff, 0xbcd4ef, 1.2);
    scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfffaf2, 1.6);
    key.position.set(5, 8, 6);
    scene.add(key);

    const rim = new THREE.DirectionalLight(0x38bdf8, 1.0);
    rim.position.set(-5, 4, -5);
    scene.add(rim);

    const controls = new OrbitControls(camera, canvas);
    controls.target.set(0, 1.45, 0);
    controls.enablePan = false;
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.minDistance = 4.2;
    controls.maxDistance = 9.2;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.minPolarAngle = 0.25;
    controls.autoRotateSpeed = 0.65;

    let lastAzimuth = 0;
    const onControlChange = () => {
      const az = controls.getAzimuthalAngle();
      const deltaAz = Math.abs(az - lastAzimuth);
      if (deltaAz > 0.004 && deltaAz < 1.2) {
        sloshImpulseRef.current = Math.min(0.45, sloshImpulseRef.current + deltaAz * 1.4);
      }
      lastAzimuth = az;
    };
    controls.addEventListener('change', onControlChange);

    // Composite grounded glass cylindrical water tank
    const tankH = 2.9;
    const tankR = 1.18;
    const baseY = 0.22;

    const tankGroup = new THREE.Group();
    scene.add(tankGroup);

    const metalMat = new THREE.MeshStandardMaterial({
      color: isDarkRef.current ? 0x94aec9 : 0xc6d3e1,
      metalness: 0.84,
      roughness: 0.22,
    });
    const darkTrimMat = new THREE.MeshStandardMaterial({
      color: isDarkRef.current ? 0x1e293b : 0x94a3b8,
      metalness: 0.5,
      roughness: 0.4,
    });

    // Subtle reflective ground disc
    const discGeo = new THREE.CircleGeometry(2.35, 40);
    discGeo.rotateX(-Math.PI / 2);
    const discMat = new THREE.MeshStandardMaterial({
      color: isDarkRef.current ? 0x0c1424 : 0xdde8f5,
      roughness: 0.72,
      metalness: 0.14,
      transparent: true,
      opacity: 0.72,
    });
    const disc = new THREE.Mesh(discGeo, discMat);
    disc.position.y = 0;
    tankGroup.add(disc);

    // Heavy machined base collar & 4 rubberized feet
    const basePlate = new THREE.Mesh(
      new THREE.CylinderGeometry(tankR * 1.12, tankR * 1.18, 0.2, 40),
      metalMat,
    );
    basePlate.position.y = 0.12;
    tankGroup.add(basePlate);

    const footGeo = new THREE.CylinderGeometry(0.14, 0.16, 0.06, 12);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const foot = new THREE.Mesh(footGeo, darkTrimMat);
      foot.position.set(Math.cos(a) * (tankR * 0.96), 0.03, Math.sin(a) * (tankR * 0.96));
      tankGroup.add(foot);
    }

    // Calibrated graduation tick rings around glass cylinder (25%, 50%, 75%)
    const tickMat = new THREE.MeshBasicMaterial({
      color: isDarkRef.current ? 0xcbe3ff : 0x334155,
      transparent: true,
      opacity: 0.28,
    });
    for (const frac of [0.25, 0.5, 0.75]) {
      const tick = new THREE.Mesh(
        new THREE.TorusGeometry(tankR + 0.014, 0.008, 6, 48),
        tickMat,
      );
      tick.rotation.x = Math.PI / 2;
      tick.position.y = baseY + tankH * frac;
      tankGroup.add(tick);
    }

    // Inner volumetric liquid column (unit height translated so y=0 is bottom)
    const liquidR = tankR - 0.085;
    const liquidGeo = new THREE.CylinderGeometry(liquidR, liquidR, 1, 36, 1, true);
    liquidGeo.translate(0, 0.5, 0);
    const liquidMat = new THREE.MeshPhysicalMaterial({
      color: 0x0071e3,
      emissive: 0x004da1,
      emissiveIntensity: 0.34,
      roughness: 0.14,
      metalness: 0.05,
      transparent: true,
      opacity: 0.78,
    });
    const liquidBody = new THREE.Mesh(liquidGeo, liquidMat);
    liquidBody.position.y = baseY;
    tankGroup.add(liquidBody);

    // Liquid bottom cap
    const botCapGeo = new THREE.CircleGeometry(liquidR, 36);
    botCapGeo.rotateX(Math.PI / 2);
    const botCap = new THREE.Mesh(botCapGeo, liquidMat);
    botCap.position.y = baseY + 0.004;
    tankGroup.add(botCap);

    // Animated sloshing liquid top surface disc (polar vertex ring waves)
    const surfSegs = isSoftwareGl ? 18 : 28;
    const surfGeo = new THREE.CircleGeometry(liquidR, surfSegs);
    surfGeo.rotateX(-Math.PI / 2);
    const baseSurfPos = (surfGeo.attributes.position as THREE.BufferAttribute).array.slice();
    const surfMat = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.42,
      roughness: 0.08,
      metalness: 0.1,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
    });
    const liquidSurface = new THREE.Mesh(surfGeo, surfMat);
    liquidSurface.position.y = baseY + 0.6;
    tankGroup.add(liquidSurface);

    // Outer translucent glass cylinder shell (depthWrite: false to preserve clean inner liquid)
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: isDarkRef.current ? 0xc8e4ff : 0xf6fbff,
      roughness: isSoftwareGl ? 0.12 : 0.04,
      metalness: 0.03,
      transmission: isSoftwareGl ? 0 : 0.88,
      thickness: isSoftwareGl ? 0 : 0.5,
      ior: 1.46,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: isSoftwareGl ? 0.3 : 0.48,
      depthWrite: false,
    });
    const glassShell = new THREE.Mesh(
      new THREE.CylinderGeometry(tankR, tankR, tankH, 40, 1, true),
      glassMat,
    );
    glassShell.position.y = baseY + tankH / 2;
    tankGroup.add(glassShell);

    // Brushed top rim ring + intake valve cap
    const topRim = new THREE.Mesh(
      new THREE.TorusGeometry(tankR + 0.01, 0.055, 12, 48),
      metalMat,
    );
    topRim.rotation.x = Math.PI / 2;
    topRim.position.y = baseY + tankH;
    tankGroup.add(topRim);

    const lidBridge = new THREE.Mesh(new THREE.BoxGeometry(tankR * 2.02, 0.06, 0.22), metalMat);
    lidBridge.position.y = baseY + tankH + 0.04;
    tankGroup.add(lidBridge);

    const valveCap = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.12, 16), darkTrimMat);
    valveCap.position.y = baseY + tankH + 0.12;
    tankGroup.add(valveCap);

    // Glowing Required Emergency Level Ring around exterior
    const reqRingMat = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.95,
      roughness: 0.16,
      metalness: 0.2,
    });
    const reqRing = new THREE.Mesh(
      new THREE.TorusGeometry(tankR + 0.085, 0.032, 12, 56),
      reqRingMat,
    );
    reqRing.rotation.x = Math.PI / 2;
    reqRing.position.y = baseY + tankH * 0.6;
    tankGroup.add(reqRing);

    // Subtle secondary +15% contingency dashed-feel thin halo ring
    const targetRingMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.42,
    });
    const targetRing = new THREE.Mesh(
      new THREE.TorusGeometry(tankR + 0.06, 0.012, 8, 56),
      targetRingMat,
    );
    targetRing.rotation.x = Math.PI / 2;
    targetRing.position.y = baseY + tankH * 0.7;
    tankGroup.add(targetRing);

    // Status color presets
    const colOk = new THREE.Color('#0071e3');
    const colOkSurf = new THREE.Color('#38bdf8');
    const colTight = new THREE.Color('#d97706');
    const colTightSurf = new THREE.Color('#fbbf24');
    const colDef = new THREE.Color('#dc2626');
    const colDefSurf = new THREE.Color('#f87171');
    const colRingOk = new THREE.Color('#10b981');

    let currentFill = 0.45;
    let currentReqFrac = 0.6;
    let currentTargetFrac = 0.7;
    let simTime = 0;

    return {
      onFrame(delta) {
        const dark = isDarkRef.current;
        const motionScale = reducedRef.current ? 0.25 : 1.0;
        simTime += delta * motionScale;

        if (resetReqRef.current) {
          camera.position.lerp(new THREE.Vector3(0, 2.35, 6.25), 1 - Math.exp(-7 * delta));
          controls.target.lerp(new THREE.Vector3(0, 1.45, 0), 1 - Math.exp(-7 * delta));
          if (camera.position.distanceTo(new THREE.Vector3(0, 2.35, 6.25)) < 0.06) {
            resetReqRef.current = false;
          }
        }

        controls.autoRotate = autoOrbitRef.current && !reducedRef.current && !isSoftwareGl;
        controls.update();

        // Determine calibrated scaleMax so both stored water and required threshold stay readable
        const scaleMax = Math.max(
          50,
          targetRef.current * 1.18,
          storedRef.current * 1.08,
          requiredRef.current * 1.25,
        );
        const targetFill = Math.max(0.02, Math.min(0.97, storedRef.current / scaleMax));
        const targetReq = Math.max(0.04, Math.min(0.96, requiredRef.current / scaleMax));
        const targetRec = Math.max(0.05, Math.min(0.98, targetRef.current / scaleMax));

        currentFill = damp(currentFill, targetFill, 5.2, delta);
        currentReqFrac = damp(currentReqFrac, targetReq, 5.5, delta);
        currentTargetFrac = damp(currentTargetFrac, targetRec, 5.5, delta);

        const liquidH = Math.max(0.04, tankH * currentFill);
        liquidBody.scale.y = liquidH;
        liquidSurface.position.y = baseY + liquidH;
        reqRing.position.y = baseY + tankH * currentReqFrac;
        targetRing.position.y = baseY + tankH * currentTargetFrac;

        // Sloshing surface animation (ambient + damped drag/slider impulse)
        sloshImpulseRef.current = damp(sloshImpulseRef.current, 0.025, 1.8, delta);
        const amp = (reducedRef.current ? 0.012 : sloshImpulseRef.current) * (currentFill < 0.04 ? 0.2 : 1);
        const posAttr = surfGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < posAttr.count; i++) {
          const bx = baseSurfPos[i * 3];
          const bz = baseSurfPos[i * 3 + 2];
          const tilt = (bx * Math.sin(simTime * 3.1) + bz * Math.cos(simTime * 2.5)) * amp * 0.26;
          const ripple = Math.sin(Math.hypot(bx, bz) * 4.5 - simTime * 3.8) * (0.014 + amp * 0.05);
          posAttr.setY(i, tilt + ripple);
        }
        posAttr.needsUpdate = true;
        surfGeo.computeVertexNormals();

        // Status-driven liquid & threshold ring colors
        const st = statusRef.current;
        const bodyCol = st === 'deficit' ? colDef : st === 'tight' ? colTight : colOk;
        const topCol = st === 'deficit' ? colDefSurf : st === 'tight' ? colTightSurf : colOkSurf;
        const ringCol = st === 'deficit' ? colDef : st === 'tight' ? colTight : colRingOk;

        liquidMat.color.lerp(bodyCol, 1 - Math.exp(-6 * delta));
        liquidMat.emissive.lerp(bodyCol, 1 - Math.exp(-6 * delta));
        surfMat.color.lerp(topCol, 1 - Math.exp(-6 * delta));
        surfMat.emissive.lerp(bodyCol, 1 - Math.exp(-6 * delta));

        reqRingMat.color.lerp(ringCol, 1 - Math.exp(-6 * delta));
        reqRingMat.emissive.lerp(ringCol, 1 - Math.exp(-6 * delta));
        reqRingMat.emissiveIntensity =
          st === 'deficit' ? 0.85 + 0.5 * Math.sin(simTime * 4.6) : 0.72;

        discMat.color.lerp(
          dark ? new THREE.Color('#0c1424') : new THREE.Color('#dde8f5'),
          1 - Math.exp(-5 * delta),
        );
        hemi.intensity = dark ? 0.75 : 1.2;
      },
      onDispose() {
        controls.removeEventListener('change', onControlChange);
        controls.dispose();
        disposeEnv();
      },
    };
  }, []);

  const ratioPct = requiredLitres > 0 ? Math.round((storedLitres / requiredLitres) * 100) : 100;

  return (
    <ThreeCanvasHost
      setup={setup}
      alpha
      fov={38}
      near={0.1}
      far={40}
      ariaLabel={t.three.tankAriaLabel}
      className={`rounded-[var(--radius-xl)] border border-hairline select-none ${className}`}
      fallback={
        <div className="p-6 text-center text-sm text-text-secondary">{t.three.webglFallback}</div>
      }
    >
      {/* Top status bar */}
      <div className="pointer-events-none absolute left-3 right-3 top-3 z-10 flex items-center justify-between gap-2">
        <span className="hud-glass-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold">
          <Droplets className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
          <span>{Math.round(storedLitres)} L</span>
        </span>
        <span className="hud-glass-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold">
          <span>
            {t.three.tankTargetRing}: {Math.round(requiredLitres)} L ({ratioPct}%)
          </span>
        </span>
      </div>

      {/* Bottom mini HUD */}
      <div className="absolute bottom-3 left-1/2 z-10 -translate-x-1/2">
        <div className="hud-glass-pill flex items-center gap-1 rounded-full p-1 text-[11px] font-medium">
          <button
            type="button"
            onClick={() => {
              resetReqRef.current = true;
            }}
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 hover:bg-accent/15 transition-colors cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>{t.three.resetCamera}</span>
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

export default HouseholdTank3D;
