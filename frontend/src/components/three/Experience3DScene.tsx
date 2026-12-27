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
import { ContactShadows, Environment, Lightformer, Sparkles } from '@react-three/drei';
import * as THREE from 'three';

export type ExperienceBuildStage = 'building' | 'burst' | 'done';

export interface Experience3DSceneProps {
  activeDishIndex?: number;
  scrollProgress?: number; // 0..1 across #experience sticky runway
  dishScrollProgress?: number; // 0..1 progress within active dish
  onBuildStage?: (dishIndex: number, stage: ExperienceBuildStage) => void;
  className?: string;
}

interface BoundaryProps {
  fallback: ReactNode;
  children: ReactNode;
}

interface BoundaryState {
  hasError: boolean;
}

class ExperienceErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  public state: BoundaryState = { hasError: false };

  public static getDerivedStateFromError(): BoundaryState {
    return { hasError: true };
  }

  public componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Handled by static ceramic bowl fallback.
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

function segmentProgress(elapsed: number, start: number, end: number): number {
  if (elapsed <= start) return 0;
  if (elapsed >= end) return 1;
  return easeOutCubic((elapsed - start) / (end - start));
}

function createStoneBowlGeometry(): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.0, -0.28),
    new THREE.Vector2(0.72, -0.28),
    new THREE.Vector2(0.78, -0.34),
    new THREE.Vector2(0.84, -0.34),
    new THREE.Vector2(0.92, -0.24),
    new THREE.Vector2(1.32, -0.02),
    new THREE.Vector2(1.52, 0.28),
    new THREE.Vector2(1.55, 0.36),
    new THREE.Vector2(1.47, 0.37),
    new THREE.Vector2(1.24, 0.16),
    new THREE.Vector2(0.96, -0.06),
    new THREE.Vector2(0.68, -0.17),
    new THREE.Vector2(0.0, -0.19),
  ];
  return new THREE.LatheGeometry(pts, 72);
}

function createSkilletGeometry(): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.0, -0.14),
    new THREE.Vector2(1.22, -0.14),
    new THREE.Vector2(1.34, -0.08),
    new THREE.Vector2(1.48, 0.18),
    new THREE.Vector2(1.52, 0.22),
    new THREE.Vector2(1.44, 0.23),
    new THREE.Vector2(1.3, 0.0),
    new THREE.Vector2(1.18, -0.08),
    new THREE.Vector2(0.0, -0.08),
  ];
  return new THREE.LatheGeometry(pts, 64);
}

function createHerbLeafGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.bezierCurveTo(0.1, 0.05, 0.13, 0.22, 0, 0.34);
  shape.bezierCurveTo(-0.13, 0.22, -0.1, 0.05, 0, 0);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.01,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.005,
    bevelThickness: 0.004,
  });
  geo.center();
  return geo;
}

const DISH_BUILD_DURATION = 2.65;

interface DropItemSpec {
  pos: [number, number, number];
  rot: [number, number, number];
  scale?: number;
  start: number;
  end: number;
}

interface DishStageProps {
  activeDishIndex: number;
  scrollProgress?: number;
  dishScrollProgress?: number;
  onBuildStage?: (dishIndex: number, stage: ExperienceBuildStage) => void;
  pointerRef: React.MutableRefObject<{ x: number; y: number }>;
  fallbackScrollRef: React.MutableRefObject<number>;
  invalidateRef: React.MutableRefObject<(() => void) | null>;
  prefersReducedMotion: boolean;
  isVisible: boolean;
}

function DishStage({
  activeDishIndex,
  scrollProgress,
  dishScrollProgress,
  onBuildStage,
  pointerRef,
  fallbackScrollRef,
  invalidateRef,
  prefersReducedMotion,
  isVisible,
}: DishStageProps) {
  const normalizedIndex = ((activeDishIndex % 3) + 3) % 3;

  const rootRef = useRef<THREE.Group>(null);
  const vesselRef = useRef<THREE.Group>(null);
  const baseFillRef = useRef<THREE.Group>(null);
  const itemRefs = useRef<(THREE.Group | null)[]>([]);
  const accentRefs = useRef<(THREE.Group | null)[]>([]);
  const burstLightRef = useRef<THREE.PointLight>(null);
  const steamRefs = useRef<(THREE.Mesh | null)[]>([]);

  const onBuildStageRef = useRef(onBuildStage);
  onBuildStageRef.current = onBuildStage;

  // Store external scroll props in refs so useFrame reads latest values without effect churn
  const propScrollRef = useRef<number | undefined>(scrollProgress);
  const propDishScrollRef = useRef<number | undefined>(dishScrollProgress);
  propScrollRef.current = scrollProgress;
  propDishScrollRef.current = dishScrollProgress;

  const smoothScrollRef = useRef<number>(scrollProgress ?? 0);
  const smoothDishScrollRef = useRef<number>(dishScrollProgress ?? 0);
  const ambientSpinRef = useRef<number>(0);

  // Per-dish once-per-visit tracking
  const builtSetRef = useRef<Set<number>>(new Set());
  const stageMapRef = useRef<Record<number, ExperienceBuildStage | undefined>>({});
  const dishElapsedRef = useRef<number>(prefersReducedMotion ? DISH_BUILD_DURATION : 0);
  const idleClockRef = useRef<number>(0);

  const { camera, invalidate } = useThree();

  useEffect(() => {
    invalidateRef.current = invalidate;
    return () => {
      invalidateRef.current = null;
    };
  }, [invalidate, invalidateRef]);

  // Ensure frameloop="demand" (prefers-reduced-motion) re-renders immediately on scroll/dish changes
  useEffect(() => {
    if (isVisible) {
      invalidate();
    }
  }, [scrollProgress, dishScrollProgress, normalizedIndex, isVisible, prefersReducedMotion, invalidate]);

  const stoneBowlGeo = useMemo(() => createStoneBowlGeometry(), []);
  const skilletGeo = useMemo(() => createSkilletGeometry(), []);
  const leafGeo = useMemo(() => createHerbLeafGeometry(), []);

  useEffect(() => {
    return () => {
      stoneBowlGeo.dispose();
      skilletGeo.dispose();
      leafGeo.dispose();
    };
  }, [stoneBowlGeo, skilletGeo, leafGeo]);

  // Trigger or restore dish build stage when activeDishIndex changes
  useEffect(() => {
    if (prefersReducedMotion || builtSetRef.current.has(normalizedIndex)) {
      dishElapsedRef.current = DISH_BUILD_DURATION;
      builtSetRef.current.add(normalizedIndex);
      stageMapRef.current[normalizedIndex] = 'done';
      onBuildStageRef.current?.(normalizedIndex, 'done');
      invalidate();
      return;
    }

    dishElapsedRef.current = 0;
    stageMapRef.current[normalizedIndex] = 'building';
    onBuildStageRef.current?.(normalizedIndex, 'building');
  }, [normalizedIndex, prefersReducedMotion, invalidate]);

  // Dish 0: The Stone Bowl (Tikka & saffron rice, poached yolk, basil & star anise)
  const stoneBowlToppings = useMemo<DropItemSpec[]>(
    () => [
      { pos: [-0.42, 0.14, 0.22], rot: [0.2, 0.5, -0.1], scale: 1.0, start: 0.45, end: 0.95 },
      { pos: [0.4, 0.15, 0.24], rot: [-0.15, 1.1, 0.15], scale: 0.95, start: 0.58, end: 1.08 },
      { pos: [0.06, 0.18, -0.42], rot: [0.18, -0.5, 0.12], scale: 1.04, start: 0.72, end: 1.2 },
      { pos: [-0.36, 0.13, -0.28], rot: [-0.12, 0.85, -0.14], scale: 0.9, start: 0.85, end: 1.32 },
      { pos: [0.42, 0.14, -0.24], rot: [0.1, 1.8, 0.14], scale: 0.92, start: 0.96, end: 1.44 },
    ],
    [],
  );

  const stoneBowlAccents = useMemo<DropItemSpec[]>(
    () => [
      { pos: [0, 0.21, 0.02], rot: [0, 0, 0], scale: 1.0, start: 1.15, end: 1.6 },
      { pos: [-0.54, 0.1, 0.42], rot: [0.15, 0.4, -0.1], scale: 0.95, start: 1.3, end: 1.72 },
      { pos: [0.55, 0.11, 0.34], rot: [-0.12, 1.1, 0.15], scale: 0.9, start: 1.38, end: 1.78 },
      { pos: [-0.14, 0.28, -0.06], rot: [-1.15, 0.35, 0.3], scale: 0.95, start: 1.46, end: 1.84 },
      { pos: [0.18, 0.27, 0.1], rot: [-1.22, -0.6, -0.2], scale: 0.88, start: 1.54, end: 1.88 },
    ],
    [],
  );

  // Dish 1: The Steamer (12 pleated dumplings in a ring + chili soy center bowl + scallions)
  const steamerDumplings = useMemo<DropItemSpec[]>(() => {
    const items: DropItemSpec[] = [];
    for (let i = 0; i < 12; i++) {
      const angle = (i * Math.PI * 2) / 12;
      const radius = 0.86;
      items.push({
        pos: [Math.cos(angle) * radius, 0.05, Math.sin(angle) * radius],
        rot: [0, -angle + Math.PI / 2, 0],
        scale: 1,
        start: 0.42 + i * 0.075,
        end: 0.88 + i * 0.075,
      });
    }
    return items;
  }, []);

  const steamerScallions = useMemo<DropItemSpec[]>(
    () => [
      { pos: [0, 0.07, 0], rot: [0, 0, 0], scale: 1, start: 1.25, end: 1.72 },
      { pos: [0.46, 0.15, 0.18], rot: [0.3, 0.8, 0.2], scale: 0.9, start: 1.45, end: 1.82 },
      { pos: [-0.42, 0.16, -0.24], rot: [-0.25, 0.2, 0.4], scale: 0.95, start: 1.52, end: 1.86 },
      { pos: [0.12, 0.16, -0.46], rot: [0.2, 1.3, -0.3], scale: 0.85, start: 1.58, end: 1.9 },
    ],
    [],
  );

  // Dish 2: The Crunch Bucket (cast-iron skillet + stacked crispy glazed pieces + sesame & scallions)
  const crunchPieces = useMemo<DropItemSpec[]>(
    () => [
      { pos: [-0.42, 0.05, 0.34], rot: [0.15, 0.4, -0.2], scale: 1.05, start: 0.42, end: 0.88 },
      { pos: [0.44, 0.06, 0.3], rot: [-0.18, 1.2, 0.15], scale: 1.0, start: 0.52, end: 0.98 },
      { pos: [-0.38, 0.06, -0.36], rot: [0.22, -0.6, 0.24], scale: 1.02, start: 0.62, end: 1.08 },
      { pos: [0.4, 0.07, -0.34], rot: [-0.14, 0.9, -0.18], scale: 0.98, start: 0.72, end: 1.18 },
      { pos: [0.02, 0.08, 0.04], rot: [0.12, 0.2, 0.1], scale: 1.1, start: 0.82, end: 1.28 },
      { pos: [-0.18, 0.26, 0.18], rot: [0.3, 1.4, -0.15], scale: 0.96, start: 0.94, end: 1.4 },
      { pos: [0.22, 0.27, -0.06], rot: [-0.25, 0.7, 0.28], scale: 0.95, start: 1.06, end: 1.52 },
      { pos: [-0.02, 0.42, -0.04], rot: [0.2, -0.9, 0.15], scale: 0.92, start: 1.18, end: 1.68 },
    ],
    [],
  );

  const crunchAccents = useMemo<DropItemSpec[]>(
    () => [
      { pos: [-0.24, 0.45, 0.22], rot: [0.5, 0.4, 0.3], scale: 1, start: 1.42, end: 1.8 },
      { pos: [0.28, 0.44, 0.16], rot: [-0.4, 1.1, 0.2], scale: 0.95, start: 1.48, end: 1.84 },
      { pos: [0.06, 0.56, -0.06], rot: [0.3, -0.6, 0.4], scale: 0.92, start: 1.54, end: 1.88 },
      { pos: [-0.44, 0.22, -0.18], rot: [0.2, 0.8, -0.3], scale: 0.9, start: 1.58, end: 1.9 },
    ],
    [],
  );

  const steamSpecs = useMemo(
    () => [
      { x: -0.26, z: 0.2, speed: 0.52, phase: 0.0, size: 0.055, isEmber: false },
      { x: 0.22, z: -0.18, speed: 0.58, phase: 1.3, size: 0.05, isEmber: false },
      { x: 0.04, z: 0.24, speed: 0.46, phase: 2.4, size: 0.06, isEmber: false },
      { x: 0.34, z: 0.12, speed: 0.66, phase: 0.6, size: 0.025, isEmber: true },
      { x: -0.36, z: -0.1, speed: 0.72, phase: 1.8, size: 0.022, isEmber: true },
      { x: 0.12, z: -0.32, speed: 0.64, phase: 2.9, size: 0.024, isEmber: true },
    ],
    [],
  );

  const starPetals = useMemo(() => Array.from({ length: 8 }, (_, idx) => (idx * Math.PI) / 4), []);

  useFrame((_, delta) => {
    const safeDelta = Math.min(delta, 0.05);

    const targetScroll =
      propScrollRef.current !== undefined
        ? THREE.MathUtils.clamp(propScrollRef.current, 0, 1)
        : THREE.MathUtils.clamp((fallbackScrollRef.current + 1) * 0.5, 0, 1);

    const targetDishScroll =
      propDishScrollRef.current !== undefined
        ? THREE.MathUtils.clamp(propDishScrollRef.current, 0, 1)
        : (targetScroll * 3) % 1;

    if (!prefersReducedMotion && isVisible) {
      if (dishElapsedRef.current < DISH_BUILD_DURATION) {
        dishElapsedRef.current = Math.min(dishElapsedRef.current + safeDelta, DISH_BUILD_DURATION);
      }
      idleClockRef.current += safeDelta;
      ambientSpinRef.current += safeDelta * 0.16;
      smoothScrollRef.current = THREE.MathUtils.lerp(
        smoothScrollRef.current,
        targetScroll,
        safeDelta * 7.5,
      );
      smoothDishScrollRef.current = THREE.MathUtils.lerp(
        smoothDishScrollRef.current,
        targetDishScroll,
        safeDelta * 7.5,
      );
    } else {
      // Under prefers-reduced-motion (frameloop="demand"), apply scroll values immediately with zero idle spin
      ambientSpinRef.current = 0;
      smoothScrollRef.current = targetScroll;
      smoothDishScrollRef.current = targetDishScroll;
    }

    const t = prefersReducedMotion ? DISH_BUILD_DURATION : dishElapsedRef.current;
    const s = smoothScrollRef.current;
    const ds = smoothDishScrollRef.current;
    const hoverWave = Math.sin(ds * Math.PI);
    const lerpFactor = prefersReducedMotion ? 1 : safeDelta * 5;

    // Emit stage transitions once per dish
    if (!builtSetRef.current.has(normalizedIndex)) {
      if (t >= 1.9 && stageMapRef.current[normalizedIndex] === 'building') {
        stageMapRef.current[normalizedIndex] = 'burst';
        onBuildStageRef.current?.(normalizedIndex, 'burst');
      }
      if (t >= 2.5 && stageMapRef.current[normalizedIndex] === 'burst') {
        builtSetRef.current.add(normalizedIndex);
        stageMapRef.current[normalizedIndex] = 'done';
        onBuildStageRef.current?.(normalizedIndex, 'done');
      }
    }

    // 0.0 - 0.38s: Vessel settles
    const vesselP = segmentProgress(t, 0.0, 0.38);
    if (vesselRef.current) {
      vesselRef.current.position.y = THREE.MathUtils.lerp(-0.36, 0, vesselP);
      vesselRef.current.scale.setScalar(THREE.MathUtils.lerp(0.84, 1, vesselP));
    }

    // 0.12 - 0.48s: Base fill settles
    const fillP = segmentProgress(t, 0.12, 0.48);
    if (baseFillRef.current) {
      baseFillRef.current.position.y = THREE.MathUtils.lerp(0.75, 0, fillP) + fillP * hoverWave * 0.05;
      baseFillRef.current.scale.setScalar(THREE.MathUtils.lerp(0.76, 1, fillP));
      baseFillRef.current.visible = fillP > 0.01;
    }

    // Primary items drop in + scroll-linked 3D ingredient hover / plating wave
    const activeItems =
      normalizedIndex === 0
        ? stoneBowlToppings
        : normalizedIndex === 1
          ? steamerDumplings
          : crunchPieces;

    activeItems.forEach((spec, idx) => {
      const grp = itemRefs.current[idx];
      if (!grp) return;
      const p = segmentProgress(t, spec.start, spec.end);
      grp.visible = p > 0.01;
      const waveOffset = p * hoverWave * (0.2 + (idx % 3) * 0.045);
      const radialSpread = 1 + p * hoverWave * 0.06;
      grp.position.set(
        spec.pos[0] * radialSpread,
        THREE.MathUtils.lerp(spec.pos[1] + 1.45, spec.pos[1], p) + waveOffset,
        spec.pos[2] * radialSpread,
      );
      grp.rotation.set(
        spec.rot[0] + (1 - p) * 0.4,
        spec.rot[1] + (1 - p) * 0.5 + p * hoverWave * 0.25,
        spec.rot[2],
      );
      const baseScale = spec.scale ?? 1;
      grp.scale.setScalar(baseScale * THREE.MathUtils.lerp(0.65, 1, p));
    });

    // Accents drop in + higher scroll-linked hover arc
    const activeAccents =
      normalizedIndex === 0
        ? stoneBowlAccents
        : normalizedIndex === 1
          ? steamerScallions
          : crunchAccents;

    activeAccents.forEach((spec, idx) => {
      const grp = accentRefs.current[idx];
      if (!grp) return;
      const p = segmentProgress(t, spec.start, spec.end);
      grp.visible = p > 0.01;
      const waveOffset = p * hoverWave * (0.3 + (idx % 2) * 0.08);
      const radialSpread = 1 + p * hoverWave * 0.09;
      grp.position.set(
        spec.pos[0] * radialSpread,
        THREE.MathUtils.lerp(spec.pos[1] + 1.5, spec.pos[1], p) + waveOffset,
        spec.pos[2] * radialSpread,
      );
      grp.rotation.set(
        spec.rot[0] + (1 - p) * 0.45,
        spec.rot[1] + (1 - p) * 0.65 + p * hoverWave * 0.35,
        spec.rot[2],
      );
      const baseScale = spec.scale ?? 1;
      grp.scale.setScalar(baseScale * THREE.MathUtils.lerp(0.55, 1, p));
    });

    // 1.9 - 2.3s+ Flame/Steam glow burst + scroll-radiated glow
    const burstWindow =
      t >= 1.85 && t <= 2.55
        ? Math.sin(THREE.MathUtils.clamp((t - 1.85) / 0.7, 0, 1) * Math.PI)
        : 0;
    const burstEnergy = prefersReducedMotion ? 0 : Math.pow(Math.max(0, burstWindow), 0.75);
    const scrollGlow = hoverWave * 1.45;

    if (burstLightRef.current) {
      burstLightRef.current.intensity = burstEnergy * 3.6 + scrollGlow;
    }

    steamSpecs.forEach((sp, idx) => {
      const mesh = steamRefs.current[idx];
      if (!mesh) return;
      if (prefersReducedMotion || t < 1.8) {
        mesh.visible = false;
        return;
      }
      mesh.visible = true;
      const cycle = ((idleClockRef.current * sp.speed + sp.phase) % 1.7) / 1.7;
      const yLift = 0.25 + cycle * (1.2 + burstEnergy * 0.6 + hoverWave * 0.45);
      const sway = Math.sin(idleClockRef.current * 1.5 + sp.phase) * 0.08;
      mesh.position.set(sp.x + sway, yLift, sp.z);
      const fade = Math.sin(cycle * Math.PI);
      const scaleVal = sp.isEmber
        ? (0.65 + burstEnergy * 0.85 + hoverWave * 0.55) * fade
        : (0.7 + cycle * 0.85 + burstEnergy * 0.4 + hoverWave * 0.3) * fade;
      mesh.scale.setScalar(Math.max(0.01, scaleVal));
    });

    // Continuous 3D orbital turntable + scroll pitch (also driven by scroll under reduced-motion)
    if (rootRef.current) {
      rootRef.current.rotation.y = ambientSpinRef.current + s * Math.PI * 2.4;
      rootRef.current.rotation.x = THREE.MathUtils.lerp(
        rootRef.current.rotation.x,
        0.08 + s * 0.16,
        lerpFactor,
      );
      rootRef.current.position.y = THREE.MathUtils.lerp(
        rootRef.current.position.y,
        -0.18 + Math.sin(s * Math.PI) * 0.12,
        lerpFactor,
      );
    }

    // Dynamic camera orbit on scroll: top-3/4 -> close-up hero angle + orbital arc
    const pointerX = prefersReducedMotion ? 0 : pointerRef.current.x * 0.34;
    const pointerY = prefersReducedMotion ? 0 : pointerRef.current.y * 0.2;
    const targetCamX = Math.sin(s * Math.PI * 2) * 0.65 + pointerX;
    const targetCamY = THREE.MathUtils.lerp(2.55, 1.55, s) + pointerY;
    const targetCamZ = THREE.MathUtils.lerp(4.85, 3.75, s);

    camera.position.x = THREE.MathUtils.lerp(camera.position.x, targetCamX, lerpFactor);
    camera.position.y = THREE.MathUtils.lerp(camera.position.y, targetCamY, lerpFactor);
    camera.position.z = THREE.MathUtils.lerp(camera.position.z, targetCamZ, lerpFactor);
    camera.lookAt(0, 0.16, 0);
  });

  return (
    <group ref={rootRef} position={[0, -0.18, 0]}>
      <pointLight
        ref={burstLightRef}
        position={[0, 0.72, 0.1]}
        intensity={0}
        distance={4.2}
        decay={1.8}
        color="#FFB627"
      />

      {/* DISH 0: THE STONE BOWL */}
      {normalizedIndex === 0 && (
        <group>
          <group ref={vesselRef}>
            <mesh geometry={stoneBowlGeo} castShadow receiveShadow>
              <meshPhysicalMaterial
                color="#262827"
                roughness={0.34}
                metalness={0.08}
                clearcoat={0.45}
                clearcoatRoughness={0.28}
              />
            </mesh>
            <mesh position={[0, 0.362, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
              <torusGeometry args={[1.51, 0.022, 16, 72]} />
              <meshStandardMaterial color="#D49B24" metalness={0.82} roughness={0.28} />
            </mesh>
          </group>

          <group ref={baseFillRef}>
            <mesh position={[0, -0.02, 0]} receiveShadow>
              <cylinderGeometry args={[1.06, 0.8, 0.11, 56]} />
              <meshPhysicalMaterial color="#DF7E17" roughness={0.18} clearcoat={0.8} />
            </mesh>
            <mesh position={[0, 0.04, 0]} scale={[1, 0.24, 1]} receiveShadow>
              <sphereGeometry args={[0.78, 32, 24, 0, Math.PI * 2, 0, Math.PI / 2]} />
              <meshStandardMaterial color="#F2C864" roughness={0.58} />
            </mesh>
          </group>

          {stoneBowlToppings.map((spec, idx) => (
            <group
              key={`sb-top-${idx}`}
              ref={(el) => {
                itemRefs.current[idx] = el;
              }}
              position={spec.pos}
              rotation={spec.rot}
            >
              <mesh castShadow receiveShadow>
                <dodecahedronGeometry args={[0.16, 1]} />
                <meshStandardMaterial color="#C84A1E" roughness={0.55} metalness={0.04} />
              </mesh>
              <mesh position={[0.05, 0.08, 0.02]} scale={[0.6, 0.32, 0.6]}>
                <sphereGeometry args={[0.07, 10, 10]} />
                <meshStandardMaterial color="#3E170C" roughness={0.72} />
              </mesh>
            </group>
          ))}

          {/* Accents: center poached yolk + 2 tomatoes + 2 basil leaves */}
          <group
            ref={(el) => {
              accentRefs.current[0] = el;
            }}
            position={stoneBowlAccents[0].pos}
          >
            <mesh scale={[1.1, 0.3, 1.1]} receiveShadow>
              <sphereGeometry args={[0.24, 24, 16]} />
              <meshPhysicalMaterial color="#FAF6EC" roughness={0.22} clearcoat={0.6} />
            </mesh>
            <mesh position={[0, 0.05, 0]} scale={[1, 0.65, 1]} castShadow>
              <sphereGeometry args={[0.12, 24, 20]} />
              <meshPhysicalMaterial
                color="#F6B51B"
                roughness={0.1}
                clearcoat={0.95}
                clearcoatRoughness={0.06}
              />
            </mesh>
          </group>

          {[1, 2].map((idx) => (
            <group
              key={`sb-tom-${idx}`}
              ref={(el) => {
                accentRefs.current[idx] = el;
              }}
              position={stoneBowlAccents[idx].pos}
            >
              <mesh castShadow receiveShadow>
                <sphereGeometry args={[0.12, 20, 20]} />
                <meshPhysicalMaterial color="#D92E20" roughness={0.14} clearcoat={0.92} />
              </mesh>
            </group>
          ))}

          {[3, 4].map((idx) => (
            <group
              key={`sb-herb-${idx}`}
              ref={(el) => {
                accentRefs.current[idx] = el;
              }}
              position={stoneBowlAccents[idx].pos}
              rotation={stoneBowlAccents[idx].rot}
            >
              <mesh geometry={leafGeo} castShadow>
                <meshStandardMaterial
                  color={idx === 3 ? '#83A95B' : '#1B6644'}
                  roughness={0.36}
                  side={THREE.DoubleSide}
                />
              </mesh>
            </group>
          ))}

          {/* Star anise resting on rim */}
          <group position={[0.78, 0.14, -0.58]} rotation={[0.22, 0.7, 0.1]} scale={0.9}>
            <mesh castShadow>
              <cylinderGeometry args={[0.04, 0.048, 0.032, 12]} />
              <meshStandardMaterial color="#5D2D12" roughness={0.5} />
            </mesh>
            {starPetals.map((ang, i) => (
              <group key={i} rotation={[0, ang, 0]}>
                <mesh position={[0.08, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
                  <coneGeometry args={[0.028, 0.11, 8]} />
                  <meshStandardMaterial color="#6D3617" roughness={0.48} />
                </mesh>
              </group>
            ))}
          </group>
        </group>
      )}

      {/* DISH 1: THE STEAMER */}
      {normalizedIndex === 1 && (
        <group>
          {/* Slatted Bamboo Steamer Basket */}
          <group ref={vesselRef}>
            <mesh position={[0, 0.08, 0]} castShadow receiveShadow>
              <cylinderGeometry args={[1.48, 1.44, 0.42, 48, 1, true]} />
              <meshStandardMaterial color="#C89B58" roughness={0.62} side={THREE.DoubleSide} />
            </mesh>
            <mesh position={[0, -0.1, 0]} receiveShadow>
              <cylinderGeometry args={[1.42, 1.42, 0.06, 48]} />
              <meshStandardMaterial color="#A87E43" roughness={0.68} />
            </mesh>
            <mesh position={[0, 0.28, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
              <torusGeometry args={[1.48, 0.034, 14, 64]} />
              <meshStandardMaterial color="#B58546" roughness={0.56} />
            </mesh>
            <mesh position={[0, -0.05, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[1.45, 0.026, 12, 64]} />
              <meshStandardMaterial color="#9C7139" roughness={0.62} />
            </mesh>
          </group>

          {/* Parchment Liner */}
          <group ref={baseFillRef}>
            <mesh position={[0, -0.055, 0]} receiveShadow>
              <cylinderGeometry args={[1.34, 1.32, 0.02, 40]} />
              <meshStandardMaterial color="#F5EBD4" roughness={0.78} />
            </mesh>
          </group>

          {/* 12 Pleated Dumplings in a Ring */}
          {steamerDumplings.map((spec, idx) => (
            <group
              key={`dump-${idx}`}
              ref={(el) => {
                itemRefs.current[idx] = el;
              }}
              position={spec.pos}
              rotation={spec.rot}
            >
              <mesh scale={[1.15, 0.78, 0.92]} castShadow receiveShadow>
                <sphereGeometry args={[0.165, 20, 16]} />
                <meshPhysicalMaterial
                  color="#FAF4E6"
                  roughness={0.34}
                  clearcoat={0.25}
                  clearcoatRoughness={0.45}
                />
              </mesh>
              <mesh position={[0, 0.115, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
                <capsuleGeometry args={[0.024, 0.12, 4, 8]} />
                <meshStandardMaterial color="#EFE3C8" roughness={0.44} />
              </mesh>
            </group>
          ))}

          {/* Chili Soy Center Dipping Bowl */}
          <group
            ref={(el) => {
              accentRefs.current[0] = el;
            }}
            position={steamerScallions[0].pos}
          >
            <mesh castShadow receiveShadow>
              <cylinderGeometry args={[0.36, 0.28, 0.18, 32]} />
              <meshPhysicalMaterial color="#1E2421" roughness={0.22} clearcoat={0.75} />
            </mesh>
            <mesh position={[0, 0.06, 0]}>
              <cylinderGeometry args={[0.32, 0.3, 0.04, 32]} />
              <meshPhysicalMaterial
                color="#8E1C10"
                roughness={0.08}
                clearcoat={0.96}
                clearcoatRoughness={0.05}
              />
            </mesh>
          </group>

          {/* Fresh Green Scallion Rings */}
          {[1, 2, 3].map((idx) => (
            <group
              key={`scal-${idx}`}
              ref={(el) => {
                accentRefs.current[idx] = el;
              }}
              position={steamerScallions[idx].pos}
              rotation={steamerScallions[idx].rot}
            >
              <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
                <torusGeometry args={[0.065, 0.018, 10, 20]} />
                <meshStandardMaterial color="#679D45" roughness={0.4} />
              </mesh>
            </group>
          ))}
        </group>
      )}

      {/* DISH 2: THE CRUNCH BUCKET */}
      {normalizedIndex === 2 && (
        <group>
          {/* Cast-Iron Skillet + Handle */}
          <group ref={vesselRef}>
            <mesh geometry={skilletGeo} castShadow receiveShadow>
              <meshStandardMaterial color="#1C1E1E" roughness={0.48} metalness={0.72} />
            </mesh>
            <mesh position={[1.82, 0.2, 0]} rotation={[0, 0, 0.14]} castShadow>
              <boxGeometry args={[0.78, 0.065, 0.18]} />
              <meshStandardMaterial color="#1C1E1E" roughness={0.5} metalness={0.72} />
            </mesh>
            <mesh position={[-1.56, 0.18, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
              <torusGeometry args={[0.14, 0.028, 10, 24]} />
              <meshStandardMaterial color="#1C1E1E" roughness={0.5} metalness={0.72} />
            </mesh>
          </group>

          {/* Warm Amber Chili Glaze Base */}
          <group ref={baseFillRef}>
            <mesh position={[0, -0.05, 0]} receiveShadow>
              <cylinderGeometry args={[1.18, 1.12, 0.04, 48]} />
              <meshPhysicalMaterial
                color="#B83B12"
                roughness={0.14}
                clearcoat={0.92}
                clearcoatRoughness={0.08}
              />
            </mesh>
          </group>

          {/* Stacked Crispy Glazed Pieces */}
          {crunchPieces.map((spec, idx) => (
            <group
              key={`crisp-${idx}`}
              ref={(el) => {
                itemRefs.current[idx] = el;
              }}
              position={spec.pos}
              rotation={spec.rot}
            >
              <mesh scale={[1.25, 0.72, 0.92]} castShadow receiveShadow>
                <dodecahedronGeometry args={[0.21, 1]} />
                <meshPhysicalMaterial
                  color={idx % 2 === 0 ? '#D86C16' : '#C64B16'}
                  roughness={0.28}
                  clearcoat={0.68}
                  clearcoatRoughness={0.18}
                />
              </mesh>
              <mesh position={[0.04, 0.1, 0.02]} scale={[0.7, 0.45, 0.7]}>
                <icosahedronGeometry args={[0.09, 0]} />
                <meshStandardMaterial color="#F2A938" roughness={0.55} />
              </mesh>
            </group>
          ))}

          {/* Toasted Sesame & Scallion Ring Accents */}
          {crunchAccents.map((spec, idx) => (
            <group
              key={`crunch-acc-${idx}`}
              ref={(el) => {
                accentRefs.current[idx] = el;
              }}
              position={spec.pos}
              rotation={spec.rot}
            >
              <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
                <torusGeometry args={[0.072, 0.019, 10, 20]} />
                <meshStandardMaterial color="#679D45" roughness={0.38} />
              </mesh>
              <mesh position={[0.12, 0.02, 0.06]} scale={[1.5, 0.7, 0.8]}>
                <sphereGeometry args={[0.02, 8, 8]} />
                <meshStandardMaterial color="#FAF0D2" roughness={0.35} />
              </mesh>
            </group>
          ))}
        </group>
      )}

      {/* Rising Steam & Ember Burst Spheres */}
      {steamSpecs.map((sp, idx) => (
        <mesh
          key={`exp-steam-${idx}`}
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
              opacity={0.26}
              depthWrite={false}
            />
          )}
        </mesh>
      ))}
    </group>
  );
}

function Experience3DFallback({ className = '' }: { className?: string }) {
  return (
    <div
      className={`relative flex items-center justify-center overflow-hidden rounded-3xl bg-[#F7F5ED] border border-[#073B2B]/15 p-6 ${className}`}
      role="img"
      aria-label="Illustration of fresh tomatoes, basil herbs, and golden spices converging into an artisan ceramic bowl"
    >
      <svg
        viewBox="0 0 360 300"
        className="h-full w-full max-w-[360px]"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <ellipse cx="180" cy="242" rx="110" ry="20" fill="#073B2B" fillOpacity="0.14" />
        <path
          d="M66 168C66 218 112 246 180 246C248 246 294 218 294 168H66Z"
          fill="#EAE4D2"
          stroke="#D9A126"
          strokeWidth="4"
        />
        <ellipse cx="180" cy="168" rx="114" ry="42" fill="#FFFFFF" stroke="#D9A126" strokeWidth="4" />
        <ellipse cx="180" cy="170" rx="84" ry="28" fill="#DF7E17" />
        <ellipse cx="180" cy="164" rx="60" ry="19" fill="#F3CE6E" />
        <circle cx="118" cy="108" r="14" fill="#D92E20" />
        <circle cx="242" cy="102" r="13" fill="#D92E20" />
        <path d="M168 92C184 72 204 76 196 96C188 106 174 102 168 92Z" fill="#83A95B" />
        <path d="M148 114C132 98 148 82 162 102C164 114 156 118 148 114Z" fill="#14583D" />
        <circle cx="182" cy="64" r="7" fill="#F6B51B" />
      </svg>
    </div>
  );
}

export function Experience3DScene({
  activeDishIndex = 0,
  scrollProgress,
  dishScrollProgress,
  onBuildStage,
  className = '',
}: Experience3DSceneProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const pointerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const fallbackScrollRef = useRef<number>(0);
  const invalidateRef = useRef<(() => void) | null>(null);

  const prefersReducedMotion = usePrefersReducedMotion();
  const [isVisible, setIsVisible] = useState<boolean>(true);
  const [webglFailed, setWebglFailed] = useState<boolean>(() => !detectWebGLSupport());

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
    if (scrollProgress !== undefined || typeof window === 'undefined') {
      return;
    }

    const updateScroll = () => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const viewportCenter = window.innerHeight / 2;
      const elCenter = rect.top + rect.height / 2;
      const normalized = THREE.MathUtils.clamp(
        (viewportCenter - elCenter) / Math.max(window.innerHeight, 1),
        -1,
        1,
      );
      fallbackScrollRef.current = normalized;
      invalidateRef.current?.();
    };

    updateScroll();
    window.addEventListener('scroll', updateScroll, { passive: true });
    return () => window.removeEventListener('scroll', updateScroll);
  }, [scrollProgress]);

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

  const fallbackElement = <Experience3DFallback className={className} />;

  if (webglFailed) {
    return fallbackElement;
  }

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={`relative h-full w-full min-h-[320px] select-none ${className}`}
      aria-label="Interactive 3D culinary showcase with scroll-linked dish drop-build animation"
    >
      <ExperienceErrorBoundary fallback={fallbackElement}>
        <Canvas
          dpr={[1, 1.5]}
          frameloop={frameloopMode}
          camera={{ position: [0, 2.55, 4.85], fov: 38 }}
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
          <ambientLight intensity={0.44} color="#F7F5ED" />
          <hemisphereLight args={['#FFF7E4', '#14583D', 0.42]} />
          <directionalLight
            position={[3.8, 5.8, 3.6]}
            intensity={1.7}
            color="#FFF7E2"
            castShadow
            shadow-mapSize={[1024, 1024]}
            shadow-bias={-0.0004}
          />
          <directionalLight position={[-4.0, 2.8, -2.5]} intensity={0.85} color="#F6B51B" />
          <pointLight position={[0.2, 2.0, -2.4]} intensity={0.75} color="#83A95B" />

          <Environment resolution={256} frames={1}>
            <Lightformer
              form="circle"
              intensity={2.2}
              color="#FFF6E0"
              position={[0, 5, 2]}
              rotation={[Math.PI / 2, 0, 0]}
              scale={5}
            />
            <Lightformer
              form="rect"
              intensity={1.3}
              color="#F6B51B"
              position={[-4, 2, -2]}
              rotation={[0, Math.PI / 3, 0]}
              scale={[4, 2, 1]}
            />
            <Lightformer
              form="rect"
              intensity={1.0}
              color="#83A95B"
              position={[4, 1.5, -2]}
              rotation={[0, -Math.PI / 3, 0]}
              scale={[3, 2, 1]}
            />
          </Environment>

          <DishStage
            activeDishIndex={activeDishIndex}
            scrollProgress={scrollProgress}
            dishScrollProgress={dishScrollProgress}
            onBuildStage={onBuildStage}
            pointerRef={pointerRef}
            fallbackScrollRef={fallbackScrollRef}
            invalidateRef={invalidateRef}
            prefersReducedMotion={prefersReducedMotion}
            isVisible={isVisible}
          />

          <ContactShadows
            position={[0, -0.56, 0]}
            opacity={0.36}
            scale={5.8}
            blur={2.4}
            far={2.6}
            color="#073B2B"
          />

          {!prefersReducedMotion && (
            <Sparkles
              count={18}
              scale={[3.4, 2.1, 3.4]}
              size={1.4}
              speed={0.2}
              opacity={0.38}
              color="#F6B51B"
            />
          )}
        </Canvas>
      </ExperienceErrorBoundary>
    </div>
  );
}

export default Experience3DScene;
