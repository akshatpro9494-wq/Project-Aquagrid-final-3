import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useAppStore } from '../../app/store';
import { isReducedMotionPreferred } from '../../styles/motion';
import { ThreeCanvasHost } from './ThreeCanvasHost';

function resolveIsDark(theme: 'light' | 'dark' | 'system'): boolean {
  if (theme === 'dark') return true;
  if (theme === 'light') return false;
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

const VERTEX_SHADER = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const FRAGMENT_SHADER = `
  precision highp float;
  varying vec2 vUv;
  uniform float uTime;
  uniform float uDark;
  uniform vec2 uPointer;
  uniform float uScroll;
  uniform vec2 uResolution;

  float causticLayer(vec2 uv, float t) {
    vec2 p = mod(uv * 6.2831853, 6.2831853) - 250.0;
    vec2 i = p;
    float c = 1.0;
    float inten = 0.0055;
    for (int n = 0; n < 4; n++) {
      float fn = float(n + 1);
      float nt = t * (1.0 - (2.8 / fn));
      i = p + vec2(
        cos(nt - i.x) + sin(nt + i.y),
        sin(nt - i.y) + cos(nt + i.x)
      );
      c += 1.0 / length(vec2(
        p.x / (sin(i.x + nt) / inten),
        p.y / (cos(i.y + nt) / inten)
      ));
    }
    c /= 4.0;
    c = 1.16 - pow(c, 1.42);
    return clamp(pow(abs(c), 7.0), 0.0, 1.0);
  }

  void main() {
    vec2 aspect = vec2(uResolution.x / max(uResolution.y, 1.0), 1.0);
    vec2 uv = vUv * aspect;

    // Gentle scroll drift & subtle pointer warp
    vec2 pointerWorld = uPointer * aspect;
    vec2 delta = uv - pointerWorld;
    float dist = length(delta);
    vec2 warp = delta * exp(-dist * 2.8) * 0.09;

    vec2 p1 = uv * 0.48 + vec2(uTime * 0.015, uScroll * 0.14) - warp;
    vec2 p2 = uv * 0.72 - vec2(uTime * 0.012, -uScroll * 0.09) + warp * 0.6;

    float c1 = causticLayer(p1, uTime * 0.34);
    float c2 = causticLayer(p2, uTime * 0.27 + 4.1);
    float caustic = clamp(c1 * 0.68 + c2 * 0.52, 0.0, 1.0);

    // Soft architectural diagonal gradient sweep
    float sweep = smoothstep(0.0, 1.0, vUv.x * 0.45 + vUv.y * 0.55);

    // Light theme: Arctic Silver / Ice White / Apple Blue (#0071E3)
    vec3 lightBase = mix(vec3(0.925, 0.955, 0.992), vec3(0.985, 0.992, 1.0), sweep);
    vec3 lightRibbon = vec3(0.0, 0.443, 0.89); // #0071E3
    vec3 lightSky = vec3(0.55, 0.78, 0.98);
    vec3 lightColor = mix(lightBase, lightSky, caustic * 0.34);
    lightColor += lightRibbon * pow(caustic, 2.0) * 0.24;

    // Dark theme: Obsidian / Midnight Sapphire (#2997FF)
    vec3 darkBase = mix(vec3(0.012, 0.022, 0.048), vec3(0.032, 0.062, 0.125), sweep);
    vec3 darkRibbon = vec3(0.161, 0.592, 1.0); // #2997FF
    vec3 darkDeep = vec3(0.055, 0.24, 0.52);
    vec3 darkColor = mix(darkBase, darkDeep, caustic * 0.46);
    darkColor += darkRibbon * pow(caustic, 1.9) * 0.34;

    // Subtle pointer glow under liquid glass cards
    float pGlow = exp(-dist * 3.1);
    lightColor += vec3(0.0, 0.443, 0.89) * pGlow * 0.06;
    darkColor += vec3(0.161, 0.592, 1.0) * pGlow * 0.12;

    vec3 finalCol = mix(lightColor, darkColor, uDark);
    gl_FragColor = vec4(finalCol, 1.0);
  }
`;

/**
 * Full-viewport fixed WebGL water-caustic shader backdrop mounted behind all
 * non-map pages so every Liquid Glass surface refracts living underwater light.
 * Occupies zero document flow (`position: fixed; inset: 0; z-index: 0; pointer-events: none`).
 */
export function AmbientCausticsBg() {
  const theme = useAppStore((s) => s.theme);
  const darkTargetRef = useRef<number>(resolveIsDark(theme) ? 1 : 0);
  const pointerRef = useRef<{ x: number; y: number }>({ x: 0.5, y: 0.5 });
  const scrollRef = useRef<number>(0);

  useEffect(() => {
    const update = () => {
      darkTargetRef.current = resolveIsDark(theme) ? 1 : 0;
    };
    update();
    if (theme === 'system' && typeof window !== 'undefined' && window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener('change', update);
      return () => mq.removeEventListener('change', update);
    }
    return undefined;
  }, [theme]);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      pointerRef.current.x = e.clientX / w;
      pointerRef.current.y = 1 - e.clientY / h;
    };
    const onScroll = () => {
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      scrollRef.current = window.scrollY / maxScroll;
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className="no-print pointer-events-none fixed inset-0 z-0 h-dvh w-screen overflow-hidden"
    >
      <ThreeCanvasHost
        ariaHidden
        alpha={false}
        maxDpr={1.25}
        pauseWhenOffscreen={false}
        className="h-full w-full"
        fallback={
          <div className="h-full w-full bg-gradient-to-br from-accent/10 via-bg to-accent/5" />
        }
        setup={({ scene, width, height }) => {
          const uniforms = {
            uTime: { value: 0 },
            uDark: { value: darkTargetRef.current },
            uPointer: { value: new THREE.Vector2(0.5, 0.5) },
            uScroll: { value: scrollRef.current },
            uResolution: { value: new THREE.Vector2(width, height) },
          };

          const geom = new THREE.PlaneGeometry(2, 2);
          const mat = new THREE.ShaderMaterial({
            vertexShader: VERTEX_SHADER,
            fragmentShader: FRAGMENT_SHADER,
            uniforms,
            depthWrite: false,
            depthTest: false,
          });
          const quad = new THREE.Mesh(geom, mat);
          quad.frustumCulled = false;
          scene.add(quad);

          let smoothTime = 0;

          return {
            onFrame(delta) {
              const reduced = isReducedMotionPreferred();
              smoothTime += delta * (reduced ? 0.14 : 0.72);
              uniforms.uTime.value = smoothTime;
              uniforms.uDark.value = THREE.MathUtils.damp(
                uniforms.uDark.value,
                darkTargetRef.current,
                4.5,
                delta,
              );
              uniforms.uPointer.value.x = THREE.MathUtils.damp(
                uniforms.uPointer.value.x,
                pointerRef.current.x,
                3.2,
                delta,
              );
              uniforms.uPointer.value.y = THREE.MathUtils.damp(
                uniforms.uPointer.value.y,
                pointerRef.current.y,
                3.2,
                delta,
              );
              uniforms.uScroll.value = THREE.MathUtils.damp(
                uniforms.uScroll.value,
                scrollRef.current,
                3.5,
                delta,
              );
            },
            onResize(w, h) {
              uniforms.uResolution.value.set(w, h);
            },
          };
        }}
      />
    </div>
  );
}

export default AmbientCausticsBg;
