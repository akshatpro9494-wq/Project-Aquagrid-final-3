import { useEffect, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';

let cachedSoftwareGl: boolean | null = null;

/**
 * Detects software WebGL (SwiftShader, llvmpipe, WARP) from the renderer string,
 * never user-agent. Used strictly to adjust rendering cost (DPR, AA, transmission,
 * frame pacing) — never alters scene content, geometry, or layout.
 */
export function detectSoftwareWebGl(): boolean {
  if (cachedSoftwareGl !== null) return cachedSoftwareGl;
  if (typeof document === 'undefined') {
    cachedSoftwareGl = true;
    return true;
  }
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) {
      cachedSoftwareGl = true;
      return true;
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cachedSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    return cachedSoftwareGl;
  } catch {
    cachedSoftwareGl = true;
    return true;
  }
}

export function disposeThreeObject(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && typeof mesh.geometry.dispose === 'function') {
      mesh.geometry.dispose();
    }
    const material = mesh.material;
    if (Array.isArray(material)) {
      for (const m of material) disposeMaterial(m);
    } else if (material) {
      disposeMaterial(material);
    }
  });
}

function disposeMaterial(mat: THREE.Material): void {
  const record = mat as unknown as Record<string, unknown>;
  for (const value of Object.values(record)) {
    if (value && typeof value === 'object' && 'isTexture' in value) {
      (value as THREE.Texture).dispose();
    }
  }
  mat.dispose();
}

export interface ThreeSceneContext {
  container: HTMLDivElement;
  canvas: HTMLCanvasElement;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  isSoftwareGl: boolean;
  width: number;
  height: number;
}

export interface ThreeSceneController {
  /** Called per frame with clamped delta seconds and elapsed seconds. */
  onFrame: (delta: number, elapsed: number) => void;
  /** Optional resize callback after camera aspect & renderer size are updated. */
  onResize?: (width: number, height: number) => void;
  /** Optional cleanup called BEFORE automatic scene geometry/material/renderer disposal. */
  onDispose?: () => void;
}

interface ThreeCanvasHostProps {
  /** Initializes the Three.js scene once per mount. Use refs for reactive React props! */
  setup: (ctx: ThreeSceneContext) => ThreeSceneController;
  className?: string;
  alpha?: boolean;
  fov?: number;
  near?: number;
  far?: number;
  /** Cap devicePixelRatio on hardware GPUs (default 2). Software WebGL is always 1. */
  maxDpr?: number;
  /** Optional accessibility label for the canvas container. */
  ariaLabel?: string;
  /** True for decorative background canvases hidden from assistive tech. */
  ariaHidden?: boolean;
  /** Pause automatically when scrolled outside viewport (default true). */
  pauseWhenOffscreen?: boolean;
  /** Optional static fallback rendered if WebGL context cannot be created. */
  fallback?: ReactNode;
  /** Optional React HUD overlays rendered as siblings ABOVE the isolated canvas div. */
  children?: ReactNode;
}

/**
 * Shared safe Three.js lifecycle manager.
 * - Isolated `<div ref>` canvas mount outside sibling React HUD overlays.
 * - ResizeObserver + capped DPR (`<= 2` GPU, `1` software WebGL).
 * - Pauses automatically on `document.hidden` or offscreen via `IntersectionObserver`.
 * - Fence-sync `afterDraw` pacing on software WebGL so main thread stays responsive.
 * - Strict disposal of geometries, materials, textures, environment maps, and WebGLRenderer.
 * - `webglcontextlost` / `webglcontextrestored` guards with clean glass fallback.
 */
export function ThreeCanvasHost({
  setup,
  className = '',
  alpha = true,
  fov = 45,
  near = 0.1,
  far = 200,
  maxDpr = 2,
  ariaLabel,
  ariaHidden = false,
  pauseWhenOffscreen = true,
  fallback,
  children,
}: ThreeCanvasHostProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const setupRef = useRef(setup);
  setupRef.current = setup;

  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    const wrapper = wrapperRef.current;
    const mount = mountRef.current;
    if (!wrapper || !mount) return;

    const isSoftwareGl = detectSoftwareWebGl();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha,
        powerPreference: 'high-performance',
        stencil: false,
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, maxDpr),
    );
    renderer.shadowMap.enabled = false;

    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    mount.innerHTML = '';
    mount.appendChild(canvas);

    const initW = Math.max(1, wrapper.clientWidth || 320);
    const initH = Math.max(1, wrapper.clientHeight || 240);
    renderer.setSize(initW, initH, false);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(fov, initW / initH, near, far);

    let controller: ThreeSceneController;
    try {
      controller = setupRef.current({
        container: wrapper,
        canvas,
        renderer,
        scene,
        camera,
        isSoftwareGl,
        width: initW,
        height: initH,
      });
    } catch {
      renderer.dispose();
      mount.innerHTML = '';
      setWebglFailed(true);
      return;
    }

    if (!isSoftwareGl) {
      try {
        renderer.compile(scene, camera);
      } catch {
        // Safe to continue if pre-compile is skipped
      }
    }

    let disposed = false;
    let contextLost = false;
    let isVisible = true;
    let frameId = 0;
    let isTimeoutId = false;
    let lastTime = performance.now();
    let elapsed = 0;

    const cancelPending = () => {
      if (frameId) {
        if (isTimeoutId) window.clearTimeout(frameId);
        else cancelAnimationFrame(frameId);
        frameId = 0;
        isTimeoutId = false;
      }
    };

    const scheduleAfterDraw = (cb: () => void) => {
      if (disposed) return;
      const gl = renderer.getContext();
      if (typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext) {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
          if (state === gl.UNSIGNALED) {
            isTimeoutId = true;
            frameId = window.setTimeout(poll, 8);
          } else {
            if (sync) gl.deleteSync(sync);
            isTimeoutId = true;
            frameId = window.setTimeout(cb, 85);
          }
        };
        isTimeoutId = true;
        frameId = window.setTimeout(poll, 8);
      } else {
        isTimeoutId = true;
        frameId = window.setTimeout(cb, 100);
      }
    };

    const tick = () => {
      if (disposed || contextLost || document.hidden || !isVisible) {
        frameId = 0;
        return;
      }
      const now = performance.now();
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const delta = Math.min(0.1, Math.max(0.001, rawDt));
      elapsed += delta;

      controller.onFrame(delta, elapsed);
      renderer.render(scene, camera);

      if (disposed || contextLost || document.hidden || !isVisible) return;
      if (isSoftwareGl) {
        scheduleAfterDraw(tick);
      } else {
        isTimeoutId = false;
        frameId = requestAnimationFrame(tick);
      }
    };

    const startLoop = () => {
      if (disposed || contextLost || document.hidden || !isVisible || frameId !== 0) return;
      lastTime = performance.now();
      isTimeoutId = false;
      frameId = requestAnimationFrame(tick);
    };

    const handleVisibility = () => {
      if (document.hidden) {
        cancelPending();
      } else {
        startLoop();
      }
    };

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      contextLost = true;
      cancelPending();
    };

    const handleContextRestored = () => {
      contextLost = false;
      startLoop();
    };

    document.addEventListener('visibilitychange', handleVisibility);
    canvas.addEventListener('webglcontextlost', handleContextLost, false);
    canvas.addEventListener('webglcontextrestored', handleContextRestored, false);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver((entries) => {
        if (disposed) return;
        const entry = entries[0];
        if (!entry) return;
        const w = Math.max(1, Math.floor(entry.contentRect.width));
        const h = Math.max(1, Math.floor(entry.contentRect.height));
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
        controller.onResize?.(w, h);
      });
      ro.observe(wrapper);
    }

    let io: IntersectionObserver | null = null;
    if (pauseWhenOffscreen && typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (!entry) return;
          isVisible = entry.isIntersecting;
          if (isVisible) startLoop();
          else cancelPending();
        },
        { threshold: 0.01 },
      );
      io.observe(wrapper);
    }

    startLoop();

    return () => {
      disposed = true;
      cancelPending();
      document.removeEventListener('visibilitychange', handleVisibility);
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);
      ro?.disconnect();
      io?.disconnect();
      try {
        controller.onDispose?.();
      } catch {
        // Ignore user dispose errors during unmount
      }
      if (scene.environment) {
        scene.environment.dispose();
        scene.environment = null;
      }
      disposeThreeObject(scene);
      scene.clear();
      renderer.dispose();
      mount.innerHTML = '';
    };
  }, [alpha, far, fov, maxDpr, near, pauseWhenOffscreen]);

  return (
    <div
      ref={wrapperRef}
      aria-label={ariaHidden ? undefined : ariaLabel}
      aria-hidden={ariaHidden || undefined}
      role={ariaHidden ? undefined : 'region'}
      className={`relative overflow-hidden ${className}`}
    >
      <div ref={mountRef} className="absolute inset-0 h-full w-full" />
      {webglFailed && fallback && (
        <div className="absolute inset-0 flex items-center justify-center">{fallback}</div>
      )}
      {children}
    </div>
  );
}
