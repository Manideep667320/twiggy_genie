import React, {
  Component,
  type ErrorInfo,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Environment, Lightformer, Float, Sparkles } from '@react-three/drei';
import * as THREE from 'three';

export interface HeroPlateSceneProps {
  className?: string;
}

interface BoundaryProps {
  fallback: ReactNode;
  children: ReactNode;
}

interface BoundaryState {
  hasError: boolean;
}

class SceneErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  public state: BoundaryState = { hasError: false };

  public static getDerivedStateFromError(): BoundaryState {
    return { hasError: true };
  }

  public componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Fallback UI handles WebGL / shader runtime errors gracefully.
  }

  public render(): ReactNode {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

function detectWebGLSupport(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext('webgl2') ||
          canvas.getContext('webgl') ||
          canvas.getContext('experimental-webgl')),
    );
  } catch {
    return false;
  }
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
    setReduced(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  return reduced;
}

function easeOutCubic(t: number): number {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  return 1 - Math.pow(1 - x, 3);
}

function easeInOutCubic(t: number): number {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function segmentProgress(elapsed: number, start: number, end: number): number {
  if (elapsed <= start) return 0;
  if (elapsed >= end) return 1;
  return easeOutCubic((elapsed - start) / (end - start));
}

function createBasilLeafGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.bezierCurveTo(0.11, 0.06, 0.14, 0.24, 0, 0.38);
  shape.bezierCurveTo(-0.14, 0.24, -0.11, 0.06, 0, 0);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.012,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.006,
    bevelThickness: 0.005,
  });
  geo.center();
  return geo;
}

function createPlatterLatheGeometry(): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.0, -0.16),
    new THREE.Vector2(0.86, -0.16),
    new THREE.Vector2(0.92, -0.22),
    new THREE.Vector2(0.98, -0.22),
    new THREE.Vector2(1.04, -0.14),
    new THREE.Vector2(1.42, -0.02),
    new THREE.Vector2(1.64, 0.12),
    new THREE.Vector2(1.67, 0.165),
    new THREE.Vector2(1.61, 0.18),
    new THREE.Vector2(1.36, 0.07),
    new THREE.Vector2(1.12, -0.03),
    new THREE.Vector2(0.85, -0.095),
    new THREE.Vector2(0.0, -0.105),
  ];
  return new THREE.LatheGeometry(pts, 72);
}

interface StarAniseProps {
  position: [number, number, number];
  rotation?: [number, number, number];
  scale?: number;
}

function StarAnisePod({ position, rotation = [0, 0, 0], scale = 1 }: StarAniseProps) {
  const petals = useMemo(() => Array.from({ length: 8 }, (_, idx) => (idx * Math.PI) / 4), []);

  return (
    <group position={position} rotation={rotation} scale={scale}>
      <mesh castShadow>
        <cylinderGeometry args={[0.045, 0.052, 0.034, 12]} />
        <meshStandardMaterial color="#5A2C12" roughness={0.55} metalness={0.08} />
      </mesh>
      {petals.map((angle, idx) => (
        <group key={idx} rotation={[0, angle, 0]}>
          <mesh position={[0.085, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
            <coneGeometry args={[0.032, 0.12, 8]} />
            <meshStandardMaterial color="#6A3416" roughness={0.52} metalness={0.06} />
          </mesh>
          <mesh position={[0.075, 0.014, 0]}>
            <sphereGeometry args={[0.015, 8, 8]} />
            <meshStandardMaterial color="#3B1A09" roughness={0.28} metalness={0.12} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

interface CherryTomatoProps {
  position: [number, number, number];
  rotation?: [number, number, number];
  scale?: number;
}

function CherryTomato({ position, rotation = [0, 0, 0], scale = 1 }: CherryTomatoProps) {
  return (
    <group position={position} rotation={rotation} scale={scale}>
      <mesh castShadow receiveShadow>
        <sphereGeometry args={[0.125, 24, 24]} />
        <meshPhysicalMaterial
          color="#D92E20"
          roughness={0.14}
          metalness={0.02}
          clearcoat={0.92}
          clearcoatRoughness={0.08}
        />
      </mesh>
      <mesh position={[0, 0.122, 0]}>
        <cylinderGeometry args={[0.01, 0.016, 0.03, 6]} />
        <meshStandardMaterial color="#3C7A33" roughness={0.55} />
      </mesh>
      {[0, 1.25, 2.5, 3.75, 5.0].map((ang, i) => (
        <mesh
          key={i}
          position={[Math.cos(ang) * 0.024, 0.12, Math.sin(ang) * 0.024]}
          rotation={[0.45, ang, 0]}
        >
          <boxGeometry args={[0.012, 0.005, 0.042]} />
          <meshStandardMaterial color="#4D8C3E" roughness={0.5} />
        </mesh>
      ))}
    </group>
  );
}

interface CardamomPodProps {
  position: [number, number, number];
  rotation?: [number, number, number];
  scale?: number;
}

function CardamomPod({ position, rotation = [0, 0, 0], scale = 1 }: CardamomPodProps) {
  return (
    <group position={position} rotation={rotation} scale={scale}>
      <mesh scale={[1.55, 0.85, 0.85]} castShadow>
        <sphereGeometry args={[0.055, 16, 14]} />
        <meshStandardMaterial color="#7B9B4D" roughness={0.58} metalness={0.04} />
      </mesh>
      <mesh position={[0.075, 0, 0]} rotation={[0, 0, -Math.PI / 2]}>
        <coneGeometry args={[0.016, 0.035, 8]} />
        <meshStandardMaterial color="#9BB46B" roughness={0.62} />
      </mesh>
    </group>
  );
}

interface RiceGrainSpec {
  pos: [number, number, number];
  rot: [number, number, number];
  isSaffron: boolean;
}

interface TikkaPieceSpec {
  pos: [number, number, number];
  rot: [number, number, number];
  scale: [number, number, number];
  start: number;
  end: number;
}

interface SteamParticleSpec {
  x: number;
  z: number;
  speed: number;
  phase: number;
  size: number;
  isEmber: boolean;
}

const BUILD_DURATION = 4.2;

interface PlatterContentProps {
  pointerRef: React.MutableRefObject<{ x: number; y: number }>;
  scrollProgressRef: React.MutableRefObject<number>;
  invalidateRef: React.MutableRefObject<(() => void) | null>;
  prefersReducedMotion: boolean;
  isVisible: boolean;
}

function PlatterContent({
  pointerRef,
  scrollProgressRef,
  invalidateRef,
  prefersReducedMotion,
  isVisible,
}: PlatterContentProps) {
  const plateGroupRef = useRef<THREE.Group>(null);
  const platterBaseRef = useRef<THREE.Group>(null);
  const riceBaseRef = useRef<THREE.Group>(null);
  const tikkaRefs = useRef<(THREE.Group | null)[]>([]);
  const garnishRefs = useRef<(THREE.Group | null)[]>([]);
  const haloRef = useRef<THREE.Group>(null);
  const burstLightRef = useRef<THREE.PointLight>(null);
  const steamRefs = useRef<(THREE.Mesh | null)[]>([]);

  // Plays once on initial load / first viewport entry; never replays when scrolling back.
  const hasStartedRef = useRef<boolean>(prefersReducedMotion || isVisible);
  const buildElapsedRef = useRef<number>(prefersReducedMotion ? BUILD_DURATION : 0);
  const idleClockRef = useRef<number>(0);
  const ambientSpinRef = useRef<number>(0);
  const smoothScrollRef = useRef<number>(scrollProgressRef.current);

  const { camera, invalidate } = useThree();

  useEffect(() => {
    invalidateRef.current = invalidate;
    return () => {
      invalidateRef.current = null;
    };
  }, [invalidate, invalidateRef]);

  useEffect(() => {
    if (isVisible) {
      if (!hasStartedRef.current) {
        hasStartedRef.current = true;
      }
      invalidate();
    }
  }, [isVisible, prefersReducedMotion, invalidate]);

  const platterGeo = useMemo(() => createPlatterLatheGeometry(), []);
  const basilGeo = useMemo(() => createBasilLeafGeometry(), []);

  useEffect(() => {
    if (prefersReducedMotion) {
      hasStartedRef.current = true;
      buildElapsedRef.current = BUILD_DURATION;
      ambientSpinRef.current = 0;
      invalidate();
    }
  }, [prefersReducedMotion, invalidate]);

  useEffect(() => {
    return () => {
      platterGeo.dispose();
      basilGeo.dispose();
    };
  }, [platterGeo, basilGeo]);

  const riceGrains = useMemo<RiceGrainSpec[]>(() => {
    const items: RiceGrainSpec[] = [];
    for (let i = 0; i < 44; i++) {
      const goldenAngle = i * 2.3999632;
      const radius = 0.08 + Math.sqrt(i / 44) * 0.72;
      const height = 0.145 * Math.cos((radius / 0.85) * (Math.PI / 2)) + 0.03;
      items.push({
        pos: [
          Math.cos(goldenAngle) * radius,
          Math.max(0.025, height),
          Math.sin(goldenAngle) * radius,
        ],
        rot: [
          ((i * 17) % 10) * 0.08 - 0.35,
          goldenAngle + 0.5,
          ((i * 23) % 10) * 0.06 - 0.3,
        ],
        isSaffron: i % 3 === 0,
      });
    }
    return items;
  }, []);

  const tikkaPieces = useMemo<TikkaPieceSpec[]>(
    () => [
      { pos: [-0.26, 0.21, 0.14], rot: [0.18, 0.4, -0.12], scale: [1.05, 0.82, 0.95], start: 0.4, end: 0.8 },
      { pos: [0.22, 0.22, 0.2], rot: [-0.14, 1.1, 0.2], scale: [0.95, 0.85, 1.05], start: 0.5, end: 0.92 },
      { pos: [0.06, 0.25, -0.24], rot: [0.22, -0.6, 0.1], scale: [1.08, 0.8, 0.9], start: 0.62, end: 1.02 },
      { pos: [-0.34, 0.16, -0.22], rot: [-0.2, 0.9, -0.15], scale: [0.88, 0.76, 0.92], start: 0.72, end: 1.12 },
      { pos: [0.36, 0.17, -0.12], rot: [0.12, 2.0, 0.16], scale: [0.9, 0.78, 0.88], start: 0.82, end: 1.2 },
    ],
    [],
  );

  const garnishDrops = useMemo(
    () => [
      { kind: 'tomato' as const, pos: [0.56, 0.09, 0.38] as [number, number, number], rot: [0.2, 0.4, -0.15] as [number, number, number], scale: 0.95, start: 1.2, end: 1.55 },
      { kind: 'tomato' as const, pos: [-0.58, 0.08, 0.28] as [number, number, number], rot: [-0.18, 1.2, 0.2] as [number, number, number], scale: 0.86, start: 1.26, end: 1.62 },
      { kind: 'tomato' as const, pos: [0.12, 0.14, 0.62] as [number, number, number], rot: [0.15, -0.5, 0.1] as [number, number, number], scale: 0.82, start: 1.32, end: 1.68 },
      { kind: 'basil' as const, pos: [0.04, 0.29, 0.02] as [number, number, number], rot: [-1.12, 0.3, 0.4] as [number, number, number], scale: 0.92, color: '#6E9E44', start: 1.36, end: 1.72 },
      { kind: 'basil' as const, pos: [-0.14, 0.26, -0.06] as [number, number, number], rot: [-1.24, -0.75, -0.5] as [number, number, number], scale: 0.82, color: '#1B6644', start: 1.42, end: 1.76 },
      { kind: 'basil' as const, pos: [0.45, 0.12, -0.44] as [number, number, number], rot: [-1.32, 0.9, 0.15] as [number, number, number], scale: 0.78, color: '#83A95B', start: 1.48, end: 1.8 },
      { kind: 'anise' as const, pos: [-0.64, 0.08, -0.34] as [number, number, number], rot: [0.25, 0.6, 0.1] as [number, number, number], scale: 0.86, start: 1.35, end: 1.74 },
      { kind: 'cardamom' as const, pos: [0.68, 0.07, -0.18] as [number, number, number], rot: [0.15, 0.8, 0.2] as [number, number, number], scale: 0.95, start: 1.44, end: 1.78 },
      { kind: 'cardamom' as const, pos: [-0.28, 0.11, 0.64] as [number, number, number], rot: [-0.1, -0.4, 0.1] as [number, number, number], scale: 0.9, start: 1.5, end: 1.82 },
    ],
    [],
  );

  const steamParticles = useMemo<SteamParticleSpec[]>(
    () => [
      { x: -0.32, z: 0.18, speed: 0.48, phase: 0.0, size: 0.055, isEmber: false },
      { x: 0.24, z: -0.16, speed: 0.56, phase: 1.1, size: 0.048, isEmber: false },
      { x: 0.06, z: 0.28, speed: 0.44, phase: 2.3, size: 0.062, isEmber: false },
      { x: -0.12, z: -0.3, speed: 0.52, phase: 3.4, size: 0.045, isEmber: false },
      { x: 0.38, z: 0.14, speed: 0.64, phase: 0.7, size: 0.024, isEmber: true },
      { x: -0.42, z: -0.08, speed: 0.7, phase: 1.9, size: 0.022, isEmber: true },
      { x: 0.14, z: -0.36, speed: 0.62, phase: 2.8, size: 0.025, isEmber: true },
      { x: -0.18, z: 0.36, speed: 0.68, phase: 4.1, size: 0.02, isEmber: true },
    ],
    [],
  );

  useFrame((_, delta) => {
    const safeDelta = Math.min(delta, 0.05);

    if (!prefersReducedMotion && hasStartedRef.current) {
      if (buildElapsedRef.current < BUILD_DURATION) {
        buildElapsedRef.current = Math.min(buildElapsedRef.current + safeDelta, BUILD_DURATION);
      }
      idleClockRef.current += safeDelta;
      smoothScrollRef.current = THREE.MathUtils.lerp(
        smoothScrollRef.current,
        scrollProgressRef.current,
        safeDelta * 7,
      );
    } else {
      // Under prefers-reduced-motion (frameloop="demand"), snap immediately to user scroll value
      smoothScrollRef.current = scrollProgressRef.current;
    }

    const t = prefersReducedMotion ? BUILD_DURATION : buildElapsedRef.current;
    const s = smoothScrollRef.current;
    const lerpFactor = prefersReducedMotion ? 1 : safeDelta * 5;

    // 0.0 - 0.4s: Ceramic platter settles softly into centre
    const platterP = segmentProgress(t, 0.0, 0.4);
    if (platterBaseRef.current) {
      platterBaseRef.current.position.y = THREE.MathUtils.lerp(-0.42, 0, platterP);
      platterBaseRef.current.scale.setScalar(THREE.MathUtils.lerp(0.86, 1, platterP));
    }

    // 0.06 - 0.44s: Base saffron rice & curry settle gently from above
    const riceP = segmentProgress(t, 0.06, 0.44);
    if (riceBaseRef.current) {
      riceBaseRef.current.position.y = THREE.MathUtils.lerp(0.88, 0, riceP) + s * 0.06;
      riceBaseRef.current.scale.setScalar(THREE.MathUtils.lerp(0.75, 1, riceP));
      riceBaseRef.current.visible = riceP > 0.01;
    }

    // 0.4 - 1.2s: Grilled tikka pieces drop sequentially (+ scroll lift)
    tikkaPieces.forEach((spec, idx) => {
      const grp = tikkaRefs.current[idx];
      if (!grp) return;
      const p = segmentProgress(t, spec.start, spec.end);
      grp.visible = p > 0.01;
      const scrollLift = p * s * 0.14;
      grp.position.set(
        spec.pos[0] * (1 + s * 0.06),
        THREE.MathUtils.lerp(spec.pos[1] + 1.45, spec.pos[1], p) + scrollLift,
        spec.pos[2] * (1 + s * 0.06),
      );
      grp.rotation.set(
        spec.rot[0] + (1 - p) * 0.45,
        spec.rot[1] + (1 - p) * 0.6 + s * 0.25,
        spec.rot[2],
      );
      grp.scale.set(
        spec.scale[0] * THREE.MathUtils.lerp(0.7, 1, p),
        spec.scale[1] * THREE.MathUtils.lerp(0.7, 1, p),
        spec.scale[2] * THREE.MathUtils.lerp(0.7, 1, p),
      );
    });

    // 1.2 - 1.8s: Cherry tomatoes, crisp basil leaves, star anise, cardamom rain in (+ scroll lift)
    garnishDrops.forEach((spec, idx) => {
      const grp = garnishRefs.current[idx];
      if (!grp) return;
      const p = segmentProgress(t, spec.start, spec.end);
      grp.visible = p > 0.01;
      const scrollLift = p * s * 0.25;
      const radialSpread = 1 + p * s * 0.12;
      grp.position.set(
        spec.pos[0] * radialSpread,
        THREE.MathUtils.lerp(spec.pos[1] + 1.55, spec.pos[1], p) + scrollLift,
        spec.pos[2] * radialSpread,
      );
      grp.rotation.set(
        spec.rot[0] + (1 - p) * 0.5,
        spec.rot[1] + (1 - p) * 0.8 + s * 0.35,
        spec.rot[2],
      );
      grp.scale.setScalar(THREE.MathUtils.lerp(0.55, 1, p));
    });

    // Halo herbs & spices appear cleanly with garnish phase + scroll-driven exploded garland lift
    const haloP = segmentProgress(t, 1.4, 2.0);
    if (haloRef.current) {
      const haloBase = THREE.MathUtils.lerp(0.4, 1, haloP);
      const radialScale = haloBase * (1 + s * 0.24);
      haloRef.current.scale.set(radialScale, haloBase * (1 + s * 0.12), radialScale);
      haloRef.current.position.y = s * 0.55;
      haloRef.current.rotation.y = s * 0.45;
      haloRef.current.visible = haloP > 0.02;
    }

    // 1.8 - 3.0s: Warm golden-amber flame/steam burst peaking at ~2.25s - 2.45s + gentle scroll glow
    const burstWindow =
      t >= 1.8 && t <= 3.2 ? Math.sin(THREE.MathUtils.clamp((t - 1.8) / 1.4, 0, 1) * Math.PI) : 0;
    const burstEnergy = prefersReducedMotion ? 0 : Math.pow(Math.max(0, burstWindow), 0.75);
    const scrollGlow = Math.sin(s * Math.PI) * 1.1;

    if (burstLightRef.current) {
      burstLightRef.current.intensity = burstEnergy * 3.8 + scrollGlow;
    }

    // Rising steam & ember particles (disabled under prefers-reduced-motion)
    steamParticles.forEach((sp, idx) => {
      const mesh = steamRefs.current[idx];
      if (!mesh) return;
      if (prefersReducedMotion || t < 1.8) {
        mesh.visible = false;
        return;
      }
      mesh.visible = true;
      const cycle = ((idleClockRef.current * sp.speed + sp.phase) % 1.8) / 1.8;
      const yLift = 0.22 + cycle * (1.25 + burstEnergy * 0.55 + s * 0.35);
      const sway = Math.sin(idleClockRef.current * 1.4 + sp.phase) * 0.08;
      mesh.position.set(sp.x + sway, yLift, sp.z + Math.cos(idleClockRef.current + sp.phase) * 0.05);

      const fade = Math.sin(cycle * Math.PI);
      const scaleMult = sp.isEmber
        ? (0.65 + burstEnergy * 0.85 + s * 0.35) * fade
        : (0.7 + cycle * 0.9 + burstEnergy * 0.45) * fade;
      mesh.scale.setScalar(Math.max(0.01, scaleMult));
    });

    // 1.8 - 3.2s: Whole platter glides subtly right and scales slightly forward + scroll-driven 3D rotation & pitch
    const glideP = easeInOutCubic(THREE.MathUtils.clamp((t - 1.8) / 1.35, 0, 1));
    const settledScale = THREE.MathUtils.lerp(1.0, 1.045, glideP) + s * 0.04;
    const settledX = THREE.MathUtils.lerp(0.0, 0.14, glideP);

    if (plateGroupRef.current) {
      if (!prefersReducedMotion) {
        const spinSpeed = t < 3.2 ? 0.12 : 0.18;
        ambientSpinRef.current += safeDelta * spinSpeed;
      }

      const targetRotY = 0.35 + ambientSpinRef.current + s * Math.PI * 1.1;
      const targetY = -0.06 - s * 0.18;
      const targetZ = glideP * 0.14 + s * 0.16;
      const targetPitch = THREE.MathUtils.lerp(0.14, 0.48, s);

      plateGroupRef.current.rotation.y = targetRotY;
      plateGroupRef.current.position.x = THREE.MathUtils.lerp(
        plateGroupRef.current.position.x,
        settledX,
        lerpFactor,
      );
      plateGroupRef.current.position.y = THREE.MathUtils.lerp(
        plateGroupRef.current.position.y,
        targetY,
        lerpFactor,
      );
      plateGroupRef.current.position.z = THREE.MathUtils.lerp(
        plateGroupRef.current.position.z,
        targetZ,
        lerpFactor,
      );
      plateGroupRef.current.rotation.x = THREE.MathUtils.lerp(
        plateGroupRef.current.rotation.x,
        targetPitch,
        lerpFactor,
      );
      plateGroupRef.current.scale.setScalar(
        THREE.MathUtils.lerp(plateGroupRef.current.scale.x, settledScale, lerpFactor),
      );
    }

    const pointerX = prefersReducedMotion ? 0 : pointerRef.current.x * 0.36;
    const pointerY = prefersReducedMotion ? 0 : pointerRef.current.y * 0.22;
    const targetCamX = Math.sin(s * Math.PI * 0.65) * 0.85 + pointerX;
    const targetCamY = THREE.MathUtils.lerp(2.35, 1.65, s) + pointerY;
    const targetCamZ = THREE.MathUtils.lerp(4.6, 3.65, s);

    camera.position.x = THREE.MathUtils.lerp(camera.position.x, targetCamX, lerpFactor);
    camera.position.y = THREE.MathUtils.lerp(camera.position.y, targetCamY, lerpFactor);
    camera.position.z = THREE.MathUtils.lerp(camera.position.z, targetCamZ, lerpFactor);
    camera.lookAt(0.05, 0.14, 0);
  });

  const floatSpeed = prefersReducedMotion ? 0 : 1.45;
  const floatIntensity = prefersReducedMotion ? 0 : 0.42;
  const rotationIntensity = prefersReducedMotion ? 0 : 0.26;

  return (
    <group>
      <group ref={plateGroupRef} position={[0, -0.06, 0]} rotation={[0.14, 0.35, 0]}>
        {/* Warm golden-amber burst light peaking during 1.8s-3.0s */}
        <pointLight
          ref={burstLightRef}
          position={[0, 0.72, 0.12]}
          intensity={0}
          distance={4.2}
          decay={1.8}
          color="#FFB627"
        />

        {/* Ceramic Platter & Brass Rim */}
        <group ref={platterBaseRef}>
          <mesh geometry={platterGeo} castShadow receiveShadow>
            <meshPhysicalMaterial
              color="#F7F5ED"
              roughness={0.14}
              metalness={0.03}
              clearcoat={0.95}
              clearcoatRoughness={0.08}
              reflectivity={0.65}
            />
          </mesh>

          <mesh position={[0, 0.168, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <torusGeometry args={[1.64, 0.022, 16, 80]} />
            <meshStandardMaterial color="#E0A928" metalness={0.86} roughness={0.22} />
          </mesh>

          <mesh position={[0, 0.02, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[1.18, 0.011, 12, 64]} />
            <meshStandardMaterial color="#D49B24" metalness={0.82} roughness={0.26} />
          </mesh>
        </group>

        {/* Base Saffron Curry & Biryani Rice Mound */}
        <group ref={riceBaseRef}>
          <mesh position={[0, -0.038, 0]} receiveShadow>
            <cylinderGeometry args={[1.08, 0.92, 0.065, 56]} />
            <meshPhysicalMaterial
              color="#D97316"
              roughness={0.18}
              metalness={0.02}
              clearcoat={0.78}
              clearcoatRoughness={0.15}
            />
          </mesh>

          <mesh position={[0, 0.035, 0]} scale={[1.0, 0.28, 1.0]} castShadow receiveShadow>
            <sphereGeometry args={[0.82, 40, 28, 0, Math.PI * 2, 0, Math.PI / 2]} />
            <meshStandardMaterial color="#F2C864" roughness={0.62} metalness={0.02} />
          </mesh>

          {riceGrains.map((grain, index) => (
            <mesh
              key={index}
              position={grain.pos}
              rotation={grain.rot}
              scale={[0.62, 0.55, 1.85]}
              castShadow
            >
              <sphereGeometry args={[0.028, 8, 8]} />
              <meshStandardMaterial
                color={grain.isSaffron ? '#F6B51B' : '#FAF1D6'}
                roughness={0.48}
                metalness={0.02}
              />
            </mesh>
          ))}
        </group>

        {/* Charred Grilled Tikka Pieces (0.4 - 1.2s) */}
        {tikkaPieces.map((tikka, index) => (
          <group
            key={index}
            ref={(el) => {
              tikkaRefs.current[index] = el;
            }}
            position={tikka.pos}
            rotation={tikka.rot}
            scale={tikka.scale}
          >
            <mesh castShadow receiveShadow>
              <dodecahedronGeometry args={[0.145, 1]} />
              <meshStandardMaterial color="#C8471C" roughness={0.58} metalness={0.04} />
            </mesh>
            <mesh position={[0.055, 0.075, 0.03]} scale={[0.65, 0.35, 0.65]}>
              <sphereGeometry args={[0.07, 10, 10]} />
              <meshStandardMaterial color="#3F180D" roughness={0.72} />
            </mesh>
          </group>
        ))}

        {/* Plated Garnishes: Cherry Tomatoes, Basil, Star Anise, Cardamom (1.2 - 1.8s) */}
        {garnishDrops.map((item, idx) => (
          <group
            key={idx}
            ref={(el) => {
              garnishRefs.current[idx] = el;
            }}
            position={item.pos}
            rotation={item.rot}
          >
            {item.kind === 'tomato' && <CherryTomato position={[0, 0, 0]} scale={item.scale} />}
            {item.kind === 'basil' && (
              <mesh geometry={basilGeo} scale={item.scale} castShadow>
                <meshStandardMaterial
                  color={item.color}
                  roughness={0.38}
                  metalness={0.03}
                  side={THREE.DoubleSide}
                />
              </mesh>
            )}
            {item.kind === 'anise' && <StarAnisePod position={[0, 0, 0]} scale={item.scale} />}
            {item.kind === 'cardamom' && <CardamomPod position={[0, 0, 0]} scale={item.scale} />}
          </group>
        ))}

        {/* Rising Steam & Glowing Ember Spheres */}
        {steamParticles.map((sp, idx) => (
          <mesh
            key={`steam-${idx}`}
            ref={(el) => {
              steamRefs.current[idx] = el;
            }}
            position={[sp.x, 0.35, sp.z]}
          >
            <sphereGeometry args={[sp.size, 10, 10]} />
            {sp.isEmber ? (
              <meshStandardMaterial
                color="#FFB627"
                emissive="#F6B51B"
                emissiveIntensity={1.6}
                roughness={0.2}
                transparent
                opacity={0.78}
              />
            ) : (
              <meshStandardMaterial
                color="#FFF9EB"
                roughness={0.9}
                transparent
                opacity={0.28}
                depthWrite={false}
              />
            )}
          </mesh>
        ))}
      </group>

      {/* Gently Floating Herbs & Spices Halo */}
      <group ref={haloRef}>
        <Float speed={floatSpeed} rotationIntensity={rotationIntensity} floatIntensity={floatIntensity}>
          <mesh
            geometry={basilGeo}
            position={[-1.62, 0.72, 0.42]}
            rotation={[0.55, 0.4, -0.45]}
            scale={0.95}
            castShadow
          >
            <meshStandardMaterial
              color="#83A95B"
              roughness={0.36}
              metalness={0.04}
              side={THREE.DoubleSide}
            />
          </mesh>
        </Float>

        <Float
          speed={floatSpeed * 1.15}
          rotationIntensity={rotationIntensity}
          floatIntensity={floatIntensity * 1.1}
        >
          <mesh
            geometry={basilGeo}
            position={[1.78, 0.82, -0.36]}
            rotation={[-0.5, -0.65, 0.55]}
            scale={0.88}
            castShadow
          >
            <meshStandardMaterial
              color="#1E6B47"
              roughness={0.38}
              metalness={0.03}
              side={THREE.DoubleSide}
            />
          </mesh>
        </Float>

        <Float
          speed={floatSpeed * 0.9}
          rotationIntensity={rotationIntensity * 1.2}
          floatIntensity={floatIntensity * 0.9}
        >
          <StarAnisePod position={[1.58, 0.36, 0.94]} rotation={[0.45, 0.3, -0.35]} scale={0.96} />
        </Float>

        <Float
          speed={floatSpeed * 1.05}
          rotationIntensity={rotationIntensity * 1.1}
          floatIntensity={floatIntensity}
        >
          <CherryTomato position={[-1.4, 0.28, -0.82]} rotation={[0.3, 0.5, 0.2]} scale={0.88} />
        </Float>

        <Float speed={floatSpeed * 1.2} rotationIntensity={rotationIntensity} floatIntensity={floatIntensity * 0.8}>
          <CardamomPod position={[-1.08, 0.95, -0.58]} rotation={[0.4, 0.9, -0.25]} scale={1.15} />
        </Float>

        <Float speed={floatSpeed * 0.95} rotationIntensity={rotationIntensity} floatIntensity={floatIntensity * 0.85}>
          <CardamomPod position={[1.22, 1.02, 0.45]} rotation={[-0.35, 0.2, 0.3]} scale={1.1} />
        </Float>
      </group>
    </group>
  );
}

function HeroPlateFallback({ className = '' }: { className?: string }) {
  return (
    <div
      className={`relative flex items-center justify-center overflow-hidden rounded-3xl bg-[#04291F]/55 border border-[#83A95B]/20 p-6 ${className}`}
      role="img"
      aria-label="Ceramic platter with saffron biryani, grilled tikka, cherry tomatoes, and fresh basil leaves"
    >
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, rgba(246,181,27,0.22) 0%, rgba(20,88,61,0.12) 48%, rgba(4,41,31,0) 75%)',
        }}
      />
      <svg
        viewBox="0 0 360 320"
        className="relative z-10 h-full w-full max-w-[380px] drop-shadow-[0_24px_38px_rgba(0,0,0,0.45)]"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <ellipse cx="180" cy="248" rx="124" ry="26" fill="#021911" fillOpacity="0.55" />
        <ellipse cx="180" cy="176" rx="132" ry="74" fill="#E8E3D3" stroke="#D9A126" strokeWidth="5" />
        <ellipse cx="180" cy="171" rx="116" ry="62" fill="#F7F5ED" />
        <ellipse cx="180" cy="172" rx="88" ry="44" fill="#D97316" />
        <ellipse cx="180" cy="166" rx="70" ry="34" fill="#F2C864" />
        <rect x="142" y="144" width="24" height="18" rx="6" transform="rotate(-12 142 144)" fill="#C8471C" />
        <rect x="184" y="140" width="26" height="18" rx="6" transform="rotate(14 184 140)" fill="#B83D18" />
        <rect x="164" y="164" width="24" height="18" rx="6" transform="rotate(-5 164 164)" fill="#CE5222" />
        <circle cx="122" cy="178" r="11" fill="#D92E20" />
        <circle cx="236" cy="172" r="10" fill="#D92E20" />
        <path d="M174 140C188 122 208 124 202 142C194 152 178 150 174 140Z" fill="#83A95B" />
        <path d="M156 138C144 122 162 110 172 128C174 138 164 142 156 138Z" fill="#14583D" />
        <circle cx="72" cy="112" r="6" fill="#F6B51B" fillOpacity="0.8" />
        <circle cx="294" cy="106" r="5" fill="#83A95B" fillOpacity="0.85" />
      </svg>
    </div>
  );
}

export function HeroPlateScene({ className = '' }: HeroPlateSceneProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const pointerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const scrollProgressRef = useRef<number>(0);
  const invalidateRef = useRef<(() => void) | null>(null);

  const [isVisible, setIsVisible] = useState<boolean>(true);
  const [webglFailed, setWebglFailed] = useState<boolean>(() => !detectWebGLSupport());
  const prefersReducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          setIsVisible(entry.isIntersecting);
        }
      },
      { threshold: 0.05 },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleScroll = () => {
      const clamped = Math.min(Math.max(window.scrollY / 900, 0), 1);
      scrollProgressRef.current = clamped;
      invalidateRef.current?.();
    };

    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (prefersReducedMotion || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -(((event.clientY - rect.top) / rect.height) * 2 - 1);
    pointerRef.current.x = THREE.MathUtils.clamp(nx, -1, 1);
    pointerRef.current.y = THREE.MathUtils.clamp(ny, -1, 1);
  };

  const handlePointerLeave = () => {
    pointerRef.current.x = 0;
    pointerRef.current.y = 0;
  };

  const frameloopMode: 'always' | 'demand' | 'never' = !isVisible
    ? 'never'
    : prefersReducedMotion
      ? 'demand'
      : 'always';

  const fallbackElement = <HeroPlateFallback className={className} />;

  if (webglFailed) {
    return fallbackElement;
  }

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={`relative h-full w-full min-h-[320px] select-none ${className}`}
      aria-label="Interactive 3D culinary showcase of saffron biryani and grilled tikka on a ceramic platter"
    >
      <SceneErrorBoundary fallback={fallbackElement}>
        <Canvas
          dpr={[1, 1.5]}
          frameloop={frameloopMode}
          camera={{ position: [0, 2.35, 4.6], fov: 38 }}
          shadows
          gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
          onCreated={({ gl }) => {
            gl.domElement.addEventListener(
              'webglcontextlost',
              (event) => {
                event.preventDefault();
                setWebglFailed(true);
              },
              false,
            );
          }}
        >
          <ambientLight intensity={0.42} color="#F7F5ED" />
          <hemisphereLight args={['#FFF5DF', '#04291F', 0.45]} />
          <directionalLight
            position={[4.2, 6.2, 3.6]}
            intensity={1.75}
            color="#FFF7E2"
            castShadow
            shadow-mapSize={[1024, 1024]}
            shadow-bias={-0.0004}
          />
          <directionalLight position={[-4.5, 3.2, -3.0]} intensity={0.9} color="#F6B51B" />
          <pointLight position={[0.4, 1.6, -2.6]} intensity={0.85} color="#83A95B" />

          <Environment resolution={256} frames={1}>
            <Lightformer
              form="circle"
              intensity={2.4}
              color="#FFF6E0"
              position={[0, 5, 2]}
              rotation={[Math.PI / 2, 0, 0]}
              scale={5}
            />
            <Lightformer
              form="rect"
              intensity={1.4}
              color="#F6B51B"
              position={[-4, 2, -2]}
              rotation={[0, Math.PI / 3, 0]}
              scale={[4, 2, 1]}
            />
            <Lightformer
              form="rect"
              intensity={1.1}
              color="#83A95B"
              position={[4, 1.5, -2]}
              rotation={[0, -Math.PI / 3, 0]}
              scale={[3, 2, 1]}
            />
          </Environment>

          <PlatterContent
            pointerRef={pointerRef}
            scrollProgressRef={scrollProgressRef}
            invalidateRef={invalidateRef}
            prefersReducedMotion={prefersReducedMotion}
            isVisible={isVisible}
          />

          <ContactShadows
            position={[0, -0.52, 0]}
            opacity={0.48}
            scale={6.4}
            blur={2.4}
            far={2.6}
            color="#021911"
          />

          {!prefersReducedMotion && (
            <Sparkles
              count={22}
              scale={[3.8, 1.8, 3.8]}
              size={1.6}
              speed={0.22}
              opacity={0.42}
              color="#F6B51B"
            />
          )}
        </Canvas>
      </SceneErrorBoundary>
    </div>
  );
}

export default HeroPlateScene;
