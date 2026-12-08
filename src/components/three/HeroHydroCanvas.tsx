import { useCallback, useEffect, useRef } from 'react';
import * as THREE from 'three';
import type { Plant } from '../../data/types';
import { ThreeCanvasHost, type ThreeSceneContext, type ThreeSceneController } from './ThreeCanvasHost';
import {
  damp,
  setupStudioEnvironment,
  usePrefersReducedMotion,
  useResolvedDarkMode,
} from './themeHelper';

interface HeroHydroCanvasProps {
  plants?: Plant[];
  className?: string;
}

const DEFAULT_WTP_SPECS = [
  { id: 'ramnagra', capacity: 120, angle: -2.25, radius: 5.8, yOffset: 1.45, scale: 1.18 },
  { id: 'lalpur-02', capacity: 55, angle: -1.12, radius: 4.9, yOffset: 1.15, scale: 0.92 },
  { id: 'ranjhi', capacity: 54, angle: 0.08, radius: 5.6, yOffset: 1.32, scale: 0.91 },
  { id: 'lalpur-01', capacity: 42, angle: 1.25, radius: 4.7, yOffset: 1.05, scale: 0.84 },
  { id: 'bhongadwar', capacity: 27, angle: 2.38, radius: 5.4, yOffset: 0.95, scale: 0.76 },
];

const WATER_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec2 uPointer;
  uniform float uPointerStrength;
  uniform vec4 uRipples[6];

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vHeight;
  varying float vRippleEnergy;

  float waveHeight(vec2 p, float t, out float rippleOut) {
    float h = 0.0;
    // Layered architectural hydro waves
    h += sin(p.x * 0.42 + t * 0.75 + p.y * 0.18) * 0.16;
    h += cos(p.y * 0.52 - t * 0.62 + p.x * 0.24) * 0.12;
    h += sin((p.x * 0.28 - p.y * 0.46) + t * 0.92) * 0.08;
    h += cos((p.x * 0.85 + p.y * 0.72) - t * 1.15) * 0.032;

    // Live pointer wake ripple
    float pd = length(p - uPointer);
    float wake = sin(pd * 3.1 - t * 4.8) * exp(-pd * 0.42) * uPointerStrength * 0.18;
    h += wake;

    // Expanding click shockwave rings
    float rEnergy = abs(wake) * 2.4;
    for (int i = 0; i < 6; i++) {
      vec4 rp = uRipples[i];
      if (rp.w > 0.001) {
        float age = max(0.0, t - rp.z);
        float radius = age * 4.6;
        float dist = length(p - rp.xy);
        float band = exp(-pow((dist - radius) * 1.15, 2.0));
        float decay = exp(-age * 0.95) * rp.w;
        float ring = sin((dist - radius) * 5.2) * band * decay * 0.34;
        h += ring;
        rEnergy += band * decay;
      }
    }

    rippleOut = clamp(rEnergy, 0.0, 1.5);
    return h;
  }

  void main() {
    vec3 pos = position;
    vec4 worldBase = modelMatrix * vec4(pos, 1.0);
    vec2 p = worldBase.xz;

    float rEnergy = 0.0;
    float h = waveHeight(p, uTime, rEnergy);

    // Finite-difference analytical normal for crisp Fresnel & specular glints
    float eps = 0.14;
    float dummy = 0.0;
    float hx = waveHeight(p + vec2(eps, 0.0), uTime, dummy);
    float hz = waveHeight(p + vec2(0.0, eps), uTime, dummy);
    vec3 n = normalize(vec3(h - hx, eps, h - hz));

    vec4 displaced = worldBase;
    displaced.y += h;

    vWorldPos = displaced.xyz;
    vNormal = n;
    vHeight = h;
    vRippleEnergy = rEnergy;

    gl_Position = projectionMatrix * viewMatrix * displaced;
  }
`;

const WATER_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uDeepColor;
  uniform vec3 uShallowColor;
  uniform vec3 uSkyColor;
  uniform vec3 uAccentColor;
  uniform vec3 uSpecularColor;
  uniform vec3 uFogColor;
  uniform vec3 uLightDir;
  uniform float uDarkMix;

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vHeight;
  varying float vRippleEnergy;

  void main() {
    vec3 N = normalize(vNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uLightDir);

    float ndotv = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = pow(1.0 - ndotv, 3.1);

    float crest = smoothstep(-0.26, 0.28, vHeight);
    vec3 baseWater = mix(uDeepColor, uShallowColor, crest * 0.78);

    // Subtle caustic grid refraction shimmer across crests
    float caustic = pow(clamp(dot(N, normalize(vec3(0.25, 1.0, -0.35))), 0.0, 1.0), 10.0);
    baseWater += uAccentColor * caustic * mix(0.14, 0.26, uDarkMix);

    // Sky reflection via Fresnel
    vec3 color = mix(baseWater, uSkyColor, fresnel * mix(0.76, 0.62, uDarkMix));

    // Crisp sun/studio specular glints
    vec3 H = normalize(L + V);
    float specWide = pow(max(dot(N, H), 0.0), 42.0) * 0.35;
    float specSharp = pow(max(dot(N, H), 0.0), 220.0) * 1.15;
    color += uSpecularColor * (specWide + specSharp);

    // Secondary cool rim glint
    vec3 L2 = normalize(vec3(-0.6, 0.45, -0.6));
    vec3 H2 = normalize(L2 + V);
    color += uAccentColor * pow(max(dot(N, H2), 0.0), 90.0) * 0.38;

    // Shockwave crest luminescence
    color += mix(vec3(0.95, 0.99, 1.0), uAccentColor, 0.55) * vRippleEnergy * 0.24;

    // Smooth atmospheric horizon fade
    float dist = length(vWorldPos.xz - vec2(0.0, 2.0));
    float fogFactor = smoothstep(7.5, 19.5, dist);
    color = mix(color, uFogColor, fogFactor);

    float edgeAlpha = 1.0 - smoothstep(14.5, 20.5, dist);
    gl_FragColor = vec4(color, clamp(edgeAlpha * 0.96, 0.0, 0.96));
  }
`;

/**
 * World A — Interactive Narmada Hydro-Surface & 5 Floating WTP Glass Prisms on `/`.
 * Responds to pointer hover with live wake ripples & parallax tilt, and emits
 * expanding circular shockwaves on pointer click.
 */
export function HeroHydroCanvas({ plants, className = '' }: HeroHydroCanvasProps) {
  const isDark = useResolvedDarkMode();
  const reducedMotion = usePrefersReducedMotion();

  const isDarkRef = useRef(isDark);
  const reducedRef = useRef(reducedMotion);
  const plantsRef = useRef(plants);

  useEffect(() => {
    isDarkRef.current = isDark;
  }, [isDark]);

  useEffect(() => {
    reducedRef.current = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    plantsRef.current = plants;
  }, [plants]);

  const setup = useCallback((ctx: ThreeSceneContext): ThreeSceneController => {
    const { scene, camera, renderer, container, isSoftwareGl } = ctx;

    camera.position.set(0, 4.35, 10.6);
    camera.lookAt(0, 0.45, 0);

    const disposeEnv = setupStudioEnvironment(renderer, scene, 0.04);

    // Scene lighting: cool hemisphere + warm key + crisp back sapphire rim
    const hemiLight = new THREE.HemisphereLight(0xf1f7ff, 0xbfd9f8, 1.2);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfffaf2, 1.65);
    keyLight.position.set(8, 13, 9);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.95);
    rimLight.position.set(-9, 6, -8);
    scene.add(rimLight);

    // Horizon fog
    const fog = new THREE.Fog(0xeaf2fc, 9.5, 23);
    scene.fog = fog;

    // Color palettes for smooth Light <-> Dark interpolation
    const lightDeep = new THREE.Color('#c8dff5');
    const lightShallow = new THREE.Color('#e8f2fc');
    const lightSky = new THREE.Color('#f7fbff');
    const lightAccent = new THREE.Color('#0071e3');
    const lightSpec = new THREE.Color('#ffffff');
    const lightFog = new THREE.Color('#edf3fa');

    const darkDeep = new THREE.Color('#030916');
    const darkShallow = new THREE.Color('#0b2242');
    const darkSky = new THREE.Color('#132f57');
    const darkAccent = new THREE.Color('#2997ff');
    const darkSpec = new THREE.Color('#d8eeff');
    const darkFog = new THREE.Color('#060911');

    // Water surface shader mesh
    const ripples: THREE.Vector4[] = Array.from(
      { length: 6 },
      () => new THREE.Vector4(0, 0, -20, 0),
    );
    let nextRippleIdx = 0;

    const waterUniforms = {
      uTime: { value: 0 },
      uPointer: { value: new THREE.Vector2(0, 0) },
      uPointerStrength: { value: 0 },
      uRipples: { value: ripples },
      uDeepColor: { value: (isDarkRef.current ? darkDeep : lightDeep).clone() },
      uShallowColor: { value: (isDarkRef.current ? darkShallow : lightShallow).clone() },
      uSkyColor: { value: (isDarkRef.current ? darkSky : lightSky).clone() },
      uAccentColor: { value: (isDarkRef.current ? darkAccent : lightAccent).clone() },
      uSpecularColor: { value: (isDarkRef.current ? darkSpec : lightSpec).clone() },
      uFogColor: { value: (isDarkRef.current ? darkFog : lightFog).clone() },
      uLightDir: { value: new THREE.Vector3(0.45, 0.78, 0.42).normalize() },
      uDarkMix: { value: isDarkRef.current ? 1 : 0 },
    };

    const segX = isSoftwareGl ? 48 : 96;
    const segZ = isSoftwareGl ? 32 : 64;
    const waterGeo = new THREE.PlaneGeometry(36, 26, segX, segZ);
    waterGeo.rotateX(-Math.PI / 2);

    const waterMat = new THREE.ShaderMaterial({
      vertexShader: WATER_VERTEX_SHADER,
      fragmentShader: WATER_FRAGMENT_SHADER,
      uniforms: waterUniforms,
      transparent: true,
      depthWrite: true,
    });

    const waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.position.y = -0.35;
    scene.add(waterMesh);

    // 5 Composite Translucent Glass Hydro-Prisms symbolizing Jabalpur's 5 WTPs
    const prismGroup = new THREE.Group();
    scene.add(prismGroup);

    const glassMat = new THREE.MeshPhysicalMaterial({
      color: isDarkRef.current ? 0xbce3ff : 0xf4f9ff,
      metalness: 0.04,
      roughness: isSoftwareGl ? 0.14 : 0.06,
      transmission: isSoftwareGl ? 0 : 0.86,
      thickness: isSoftwareGl ? 0 : 0.9,
      ior: 1.44,
      reflectivity: 0.9,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      transparent: true,
      opacity: isSoftwareGl ? 0.44 : 0.95,
      depthWrite: !isSoftwareGl,
    });

    const metalMat = new THREE.MeshStandardMaterial({
      color: isDarkRef.current ? 0x9ab4cf : 0xcad6e4,
      metalness: 0.82,
      roughness: 0.24,
    });

    const ringMat = new THREE.MeshStandardMaterial({
      color: isDarkRef.current ? 0x38bdf8 : 0x0071e3,
      emissive: isDarkRef.current ? 0x2997ff : 0x0071e3,
      emissiveIntensity: isDarkRef.current ? 0.9 : 0.42,
      metalness: 0.35,
      roughness: 0.18,
      transparent: true,
      opacity: 0.9,
    });

    const coreMat = new THREE.MeshPhysicalMaterial({
      color: isDarkRef.current ? 0x1d8cf8 : 0x0071e3,
      emissive: isDarkRef.current ? 0x0d5bb5 : 0x0055b3,
      emissiveIntensity: 0.45,
      metalness: 0.08,
      roughness: 0.18,
      transparent: true,
      opacity: 0.72,
    });

    const plantData = plantsRef.current;
    const specs = DEFAULT_WTP_SPECS.map((def, i) => {
      const cap = plantData?.[i]?.capacityMld ?? def.capacity;
      const scale = 0.72 + Math.min(1, cap / 120) * 0.48;
      return { ...def, capacity: cap, scale };
    });

    interface FloatingPrism {
      group: THREE.Group;
      ring: THREE.Mesh;
      baseAngle: number;
      radius: number;
      yOffset: number;
      phase: number;
    }

    const prisms: FloatingPrism[] = [];
    const hexBodyGeo = new THREE.CylinderGeometry(0.46, 0.46, 1.25, 6);
    const collarGeo = new THREE.CylinderGeometry(0.51, 0.51, 0.08, 6);
    const coreGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.78, 12);
    const torusGeo = new THREE.TorusGeometry(0.76, 0.028, 12, 48);
    const finialGeo = new THREE.OctahedronGeometry(0.11, 0);

    for (let i = 0; i < specs.length; i++) {
      const sp = specs[i];
      const g = new THREE.Group();
      g.scale.setScalar(sp.scale);

      const body = new THREE.Mesh(hexBodyGeo, glassMat);
      g.add(body);

      const topCollar = new THREE.Mesh(collarGeo, metalMat);
      topCollar.position.y = 0.64;
      g.add(topCollar);

      const botCollar = new THREE.Mesh(collarGeo, metalMat);
      botCollar.position.y = -0.64;
      g.add(botCollar);

      const core = new THREE.Mesh(coreGeo, coreMat);
      core.position.y = -0.14;
      g.add(core);

      const finial = new THREE.Mesh(finialGeo, metalMat);
      finial.position.y = 0.84;
      g.add(finial);

      const ring = new THREE.Mesh(torusGeo, ringMat);
      ring.rotation.x = Math.PI * 0.42 + (i % 2 === 0 ? 0.14 : -0.14);
      ring.rotation.y = i * 0.55;
      g.add(ring);

      prismGroup.add(g);
      prisms.push({
        group: g,
        ring,
        baseAngle: sp.angle,
        radius: sp.radius,
        yOffset: sp.yOffset,
        phase: i * 1.28,
      });
    }

    // Subtle rising shimmer hydro-droplets around prisms
    const dropletCount = isSoftwareGl ? 32 : 70;
    const dropGeo = new THREE.SphereGeometry(0.036, 8, 8);
    const dropMat = new THREE.MeshBasicMaterial({
      color: isDarkRef.current ? 0x7dd3fc : 0x0071e3,
      transparent: true,
      opacity: isDarkRef.current ? 0.48 : 0.28,
    });
    const droplets = new THREE.InstancedMesh(dropGeo, dropMat, dropletCount);
    droplets.frustumCulled = false;
    scene.add(droplets);

    const dropSeeds = Array.from({ length: dropletCount }, (_, i) => {
      const t = (i * 1.6180339) % 1;
      const a = i * 2.39996;
      const r = 1.6 + ((i * 0.37) % 1) * 7.2;
      return {
        x: Math.cos(a) * r,
        z: Math.sin(a) * r * 0.72,
        yPhase: t * 3.8,
        speed: 0.18 + ((i * 0.19) % 1) * 0.22,
        scale: 0.55 + ((i * 0.53) % 1) * 0.9,
      };
    });

    // Pointer projection onto water plane y = -0.35
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2(0, 0);
    const waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.35);
    const hitPoint = new THREE.Vector3();
    const targetPointer = new THREE.Vector2(0, 0);
    let pointerActive = 0;
    let parallaxX = 0;
    let parallaxY = 0;
    let targetParallaxX = 0;
    let targetParallaxY = 0;
    let simTime = 0;

    const triggerShockwave = (clientX: number, clientY: number, strength = 1.0) => {
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(ndc, camera);
      if (raycaster.ray.intersectPlane(waterPlane, hitPoint)) {
        ripples[nextRippleIdx].set(hitPoint.x, hitPoint.z, simTime, strength);
        nextRippleIdx = (nextRippleIdx + 1) % ripples.length;
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const rect = container.getBoundingClientRect();
      if (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      ) {
        pointerActive = 0;
        return;
      }
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      targetParallaxX = nx * 0.85;
      targetParallaxY = ny * 0.35;
      ndc.set(nx, ny);
      raycaster.setFromCamera(ndc, camera);
      if (raycaster.ray.intersectPlane(waterPlane, hitPoint)) {
        targetPointer.set(hitPoint.x, hitPoint.z);
        pointerActive = 1;
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      ) {
        return;
      }
      triggerShockwave(e.clientX, e.clientY, 1.0);
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });

    // Pre-allocated temp objects for zero-GC animation loop
    const tempMatrix = new THREE.Matrix4();
    const tempPos = new THREE.Vector3();
    const tempQuat = new THREE.Quaternion();
    const tempScale = new THREE.Vector3();
    const targetGlassDark = new THREE.Color(0xbce3ff);
    const targetGlassLight = new THREE.Color(0xf4f9ff);
    const targetRingDark = new THREE.Color(0x38bdf8);
    const targetRingLight = new THREE.Color(0x0071e3);
    const targetDropDark = new THREE.Color(0x7dd3fc);
    const targetDropLight = new THREE.Color(0x0071e3);

    // Seed one gentle initial ripple across the center
    ripples[0].set(0, 0.8, 0, 0.72);
    nextRippleIdx = 1;

    let darkMix = isDarkRef.current ? 1 : 0;

    return {
      onFrame(delta) {
        const motionScale = reducedRef.current ? 0.22 : 1.0;
        simTime += delta * motionScale;
        waterUniforms.uTime.value = simTime;

        // Smooth Light <-> Dark theme blend
        darkMix = damp(darkMix, isDarkRef.current ? 1 : 0, 4.5, delta);
        waterUniforms.uDarkMix.value = darkMix;
        waterUniforms.uDeepColor.value.copy(lightDeep).lerp(darkDeep, darkMix);
        waterUniforms.uShallowColor.value.copy(lightShallow).lerp(darkShallow, darkMix);
        waterUniforms.uSkyColor.value.copy(lightSky).lerp(darkSky, darkMix);
        waterUniforms.uAccentColor.value.copy(lightAccent).lerp(darkAccent, darkMix);
        waterUniforms.uSpecularColor.value.copy(lightSpec).lerp(darkSpec, darkMix);
        waterUniforms.uFogColor.value.copy(lightFog).lerp(darkFog, darkMix);
        fog.color.copy(lightFog).lerp(darkFog, darkMix);

        hemiLight.intensity = 1.2 - darkMix * 0.45;
        keyLight.intensity = 1.65 - darkMix * 0.25;
        rimLight.intensity = 0.8 + darkMix * 0.9;

        glassMat.color.copy(targetGlassLight).lerp(targetGlassDark, darkMix);
        ringMat.color.copy(targetRingLight).lerp(targetRingDark, darkMix);
        ringMat.emissive.copy(targetRingLight).lerp(targetRingDark, darkMix);
        ringMat.emissiveIntensity = 0.38 + darkMix * 0.65;
        dropMat.color.copy(targetDropLight).lerp(targetDropDark, darkMix);
        dropMat.opacity = 0.24 + darkMix * 0.28;

        // Smooth pointer wake & camera parallax
        waterUniforms.uPointer.value.x = damp(
          waterUniforms.uPointer.value.x,
          targetPointer.x,
          6,
          delta,
        );
        waterUniforms.uPointer.value.y = damp(
          waterUniforms.uPointer.value.y,
          targetPointer.y,
          6,
          delta,
        );
        waterUniforms.uPointerStrength.value = damp(
          waterUniforms.uPointerStrength.value,
          pointerActive * (reducedRef.current ? 0.35 : 1),
          4.5,
          delta,
        );

        parallaxX = damp(parallaxX, targetParallaxX * motionScale, 3.2, delta);
        parallaxY = damp(parallaxY, targetParallaxY * motionScale, 3.2, delta);
        camera.position.x = parallaxX;
        camera.position.y = 4.25 + parallaxY;
        camera.position.z = 10.6;
        camera.lookAt(0, 0.35, -0.4);

        // Orbit & float the 5 WTP glass prism chambers
        for (let i = 0; i < prisms.length; i++) {
          const p = prisms[i];
          const a = p.baseAngle + simTime * 0.085;
          p.group.position.x = Math.cos(a) * p.radius;
          p.group.position.z = Math.sin(a) * p.radius * 0.52 - 1.35;
          p.group.position.y = p.yOffset + Math.sin(simTime * 0.85 + p.phase) * 0.24;
          p.group.rotation.y = simTime * 0.22 + p.phase;
          p.ring.rotation.z = simTime * 0.38 * (i % 2 === 0 ? 1 : -1);
        }

        // Gentle ascending droplets
        for (let i = 0; i < dropletCount; i++) {
          const s = dropSeeds[i];
          const y = ((s.yPhase + simTime * s.speed) % 3.8) - 0.15;
          const fade = Math.sin(Math.min(1, Math.max(0, (y + 0.15) / 3.8)) * Math.PI);
          tempPos.set(s.x, y, s.z - 0.8);
          tempScale.setScalar(s.scale * (0.35 + fade * 0.65));
          tempMatrix.compose(tempPos, tempQuat, tempScale);
          droplets.setMatrixAt(i, tempMatrix);
        }
        droplets.instanceMatrix.needsUpdate = true;
      },
      onDispose() {
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerdown', handlePointerDown);
        disposeEnv();
      },
    };
  }, []);

  return (
    <ThreeCanvasHost
      setup={setup}
      alpha
      fov={42}
      near={0.2}
      far={60}
      ariaHidden
      className={className}
      fallback={
        <div className="h-full w-full bg-gradient-to-br from-accent/15 via-surface/60 to-sky-400/15" />
      }
    />
  );
}

export default HeroHydroCanvas;
