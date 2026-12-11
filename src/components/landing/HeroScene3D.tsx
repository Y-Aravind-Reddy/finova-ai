import React, { useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Environment, Float, Lightformer, RoundedBox, Sparkles } from '@react-three/drei';
import * as THREE from 'three';

/**
 * Obsidian Gold 3D hero scene (left side of the landing hero).
 * Real WebGL: metallic gold rings, a black-glass bank with gold columns,
 * a security shield with lock, floating glass tiles, particles and ribbons.
 * Lighting uses local Lightformers only (no HDR download).
 * Decorative only: aria-hidden, no data.
 */

const GOLD = '#D4A017';

function useGoldMaterial(roughness = 0.18) {
  return useMemo(
    () => new THREE.MeshStandardMaterial({ color: GOLD, metalness: 1, roughness, envMapIntensity: 1.4 }),
    [roughness],
  );
}

function useObsidianMaterial() {
  return useMemo(
    () =>
      new THREE.MeshPhysicalMaterial({
        color: '#141414',
        metalness: 0.55,
        roughness: 0.22,
        clearcoat: 1,
        clearcoatRoughness: 0.15,
        envMapIntensity: 0.9,
      }),
    [],
  );
}

/* ----------------------------------------------------------------- Bank */
function Bank() {
  const gold = useGoldMaterial(0.22);
  const obsidian = useObsidianMaterial();

  const pediment = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(-1.5, 0);
    s.lineTo(1.5, 0);
    s.lineTo(0, 0.6);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: 1.1, bevelEnabled: false });
    g.translate(0, 0, -0.55);
    return g;
  }, []);
  const pedimentTrim = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(-1.62, -0.02);
    s.lineTo(1.62, -0.02);
    s.lineTo(0, 0.68);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: 1.0, bevelEnabled: false });
    g.translate(0, 0, -0.5);
    return g;
  }, []);

  const columns = [-1.1, -0.66, -0.22, 0.22, 0.66, 1.1];

  return (
    <group>
      {/* Steps */}
      {[
        [3.3, -0.98, 1.5],
        [3.05, -0.86, 1.35],
        [2.8, -0.74, 1.2],
      ].map(([w, y, d], i) => (
        <mesh key={i} position={[0, y, 0]} material={i === 2 ? gold : obsidian}>
          <boxGeometry args={[w, 0.12, d]} />
        </mesh>
      ))}
      {/* Back wall */}
      <mesh position={[0, -0.05, -0.25]} material={obsidian}>
        <boxGeometry args={[2.5, 1.3, 0.6]} />
      </mesh>
      {/* Columns with capitals and bases */}
      {columns.map((x) => (
        <group key={x} position={[x, -0.05, 0.38]}>
          <mesh material={gold}>
            <cylinderGeometry args={[0.085, 0.1, 1.24, 24]} />
          </mesh>
          <mesh position={[0, 0.66, 0]} material={gold}>
            <boxGeometry args={[0.26, 0.07, 0.26]} />
          </mesh>
          <mesh position={[0, -0.65, 0]} material={gold}>
            <boxGeometry args={[0.26, 0.06, 0.26]} />
          </mesh>
        </group>
      ))}
      {/* Entablature */}
      <mesh position={[0, 0.7, 0.05]} material={obsidian}>
        <boxGeometry args={[2.95, 0.16, 1.15]} />
      </mesh>
      <mesh position={[0, 0.8, 0.05]} material={gold}>
        <boxGeometry args={[3.05, 0.05, 1.2]} />
      </mesh>
      {/* Pediment */}
      <mesh geometry={pedimentTrim} position={[0, 0.82, 0.05]} material={gold} />
      <mesh geometry={pediment} position={[0, 0.86, 0.12]} material={obsidian} />
    </group>
  );
}

/* --------------------------------------------------------------- Shield */
function Shield() {
  const gold = useGoldMaterial(0.15);
  const obsidian = useObsidianMaterial();
  const [rim, face] = useMemo(() => {
    const make = (k: number) => {
      const s = new THREE.Shape();
      s.moveTo(0, 0.78 * k);
      s.lineTo(0.62 * k, 0.56 * k);
      s.lineTo(0.62 * k, 0.04 * k);
      s.quadraticCurveTo(0.56 * k, -0.52 * k, 0, -0.84 * k);
      s.quadraticCurveTo(-0.56 * k, -0.52 * k, -0.62 * k, 0.04 * k);
      s.lineTo(-0.62 * k, 0.56 * k);
      s.closePath();
      return s;
    };
    return [
      new THREE.ExtrudeGeometry(make(1), { depth: 0.14, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 3 }),
      new THREE.ExtrudeGeometry(make(0.84), { depth: 0.1, bevelEnabled: false }),
    ];
  }, []);

  return (
    <group>
      <mesh geometry={rim} material={gold} />
      <mesh geometry={face} position={[0, 0, 0.12]} material={obsidian} />
      {/* Lock */}
      <group position={[0, -0.06, 0.26]}>
        <mesh material={gold}>
          <boxGeometry args={[0.42, 0.34, 0.08]} />
        </mesh>
        <mesh position={[0, 0.2, 0]} material={gold}>
          <torusGeometry args={[0.13, 0.035, 12, 32, Math.PI]} />
        </mesh>
        <mesh position={[0, -0.01, 0.05]}>
          <cylinderGeometry args={[0.035, 0.035, 0.02, 16]} />
          <meshStandardMaterial color="#1a1a1a" />
        </mesh>
      </group>
    </group>
  );
}

/* --------------------------------------------------------- Glass tiles */
function GlassTile({ position, children, speed = 1.4 }: { position: [number, number, number]; children?: React.ReactNode; speed?: number }) {
  const gold = useGoldMaterial(0.25);
  return (
    <Float speed={speed} rotationIntensity={0.35} floatIntensity={0.7}>
      <group position={position} rotation={[0.1, 0.35, 0]}>
        <RoundedBox args={[0.78, 0.78, 0.12]} radius={0.12} smoothness={4}>
          <meshPhysicalMaterial color="#1b1b1b" metalness={0.3} roughness={0.15} clearcoat={1} transparent opacity={0.82} />
        </RoundedBox>
        {/* gold frame */}
        <RoundedBox args={[0.84, 0.84, 0.08]} radius={0.14} smoothness={4} position={[0, 0, -0.03]} material={gold} />
        <group position={[0, 0, 0.08]}>{children}</group>
      </group>
    </Float>
  );
}

function BarsGlyph() {
  const gold = useGoldMaterial(0.2);
  return (
    <group position={[-0.18, -0.2, 0]}>
      {[0.14, 0.24, 0.34].map((h, i) => (
        <mesh key={i} position={[i * 0.17, h / 2, 0]} material={gold}>
          <boxGeometry args={[0.1, h, 0.04]} />
        </mesh>
      ))}
    </group>
  );
}

function ChipGlyph() {
  const gold = useGoldMaterial(0.2);
  return (
    <group>
      <mesh material={gold}>
        <boxGeometry args={[0.32, 0.32, 0.04]} />
      </mesh>
      <mesh position={[0, 0, 0.025]}>
        <boxGeometry args={[0.2, 0.2, 0.01]} />
        <meshStandardMaterial color="#111" />
      </mesh>
      {[-0.1, 0, 0.1].flatMap((o) => [
        <mesh key={`t${o}`} position={[o, 0.21, 0]} material={gold}><boxGeometry args={[0.03, 0.08, 0.03]} /></mesh>,
        <mesh key={`b${o}`} position={[o, -0.21, 0]} material={gold}><boxGeometry args={[0.03, 0.08, 0.03]} /></mesh>,
        <mesh key={`l${o}`} position={[-0.21, o, 0]} material={gold}><boxGeometry args={[0.08, 0.03, 0.03]} /></mesh>,
        <mesh key={`r${o}`} position={[0.21, o, 0]} material={gold}><boxGeometry args={[0.08, 0.03, 0.03]} /></mesh>,
      ])}
    </group>
  );
}

function CardGlyph() {
  const gold = useGoldMaterial(0.2);
  return (
    <group>
      <mesh material={gold}>
        <boxGeometry args={[0.44, 0.06, 0.03]} />
      </mesh>
      <mesh position={[-0.08, -0.12, 0]} material={gold}>
        <boxGeometry args={[0.28, 0.04, 0.03]} />
      </mesh>
      <mesh position={[0.14, 0.12, 0]} material={gold}>
        <boxGeometry args={[0.14, 0.1, 0.03]} />
      </mesh>
    </group>
  );
}

/* ---------------------------------------------------------- Ribbons */
function Ribbon({ phase = 0, y = -2, radius = 0.035, opacity = 1 }) {
  const ref = useRef<THREE.Mesh>(null);
  const geo = useMemo(() => {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 40; i++) {
      const x = -4.6 + (i / 40) * 9.2;
      pts.push(new THREE.Vector3(x, Math.sin(x * 0.55 + phase) * 0.35, Math.cos(x * 0.35 + phase) * 0.9));
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 200, radius, 10, false);
  }, [phase, radius]);
  useFrame(({ clock }) => {
    if (ref.current) ref.current.position.y = y + Math.sin(clock.elapsedTime * 0.4 + phase) * 0.06;
  });
  return (
    <mesh ref={ref} geometry={geo} position={[0, y, -0.5]}>
      <meshStandardMaterial color="#E6B84A" metalness={1} roughness={0.15} emissive="#6B3E00" emissiveIntensity={0.35} transparent opacity={opacity} />
    </mesh>
  );
}

/* ---------------------------------------------------------- Scene */
function Rings() {
  const outer = useRef<THREE.Mesh>(null);
  const inner = useRef<THREE.Mesh>(null);
  const gold = useGoldMaterial(0.12);
  useFrame((_, dt) => {
    if (outer.current) outer.current.rotation.z += dt * 0.12;
    if (inner.current) inner.current.rotation.z -= dt * 0.08;
  });
  return (
    <group rotation={[1.18, -0.32, 0.18]}>
      <mesh ref={outer} material={gold}>
        <torusGeometry args={[2.55, 0.085, 32, 200]} />
      </mesh>
      <mesh ref={inner} rotation={[0.25, 0.3, 0]}>
        <torusGeometry args={[3.05, 0.018, 16, 200]} />
        <meshStandardMaterial color="#E6C78B" metalness={1} roughness={0.2} transparent opacity={0.7} />
      </mesh>
    </group>
  );
}

function Rig({ pointer }: { pointer: React.MutableRefObject<{ x: number; y: number }> }) {
  const group = useRef<THREE.Group>(null);
  useFrame(() => {
    if (!group.current) return;
    group.current.rotation.y = THREE.MathUtils.lerp(group.current.rotation.y, 0.38 + pointer.current.x * 0.18, 0.04);
    group.current.rotation.x = THREE.MathUtils.lerp(group.current.rotation.x, 0.08 + pointer.current.y * 0.08, 0.04);
  });
  return (
    <group ref={group} position={[-0.55, 0.15, 0]} scale={0.84}>
      <Float speed={1} rotationIntensity={0.15} floatIntensity={0.35}>
        <group scale={0.95}>
          <Bank />
        </group>
        <group position={[1.35, -0.55, 1.05]} rotation={[0, -0.25, 0]} scale={0.78}>
          <Shield />
        </group>
      </Float>
      <Rings />
      <GlassTile position={[-1.9, 2.0, -0.4]} speed={1.6}>
        <BarsGlyph />
      </GlassTile>
      <GlassTile position={[1.2, 2.35, -0.8]} speed={1.2}>
        <ChipGlyph />
      </GlassTile>
      <GlassTile position={[-2.6, -0.9, 0.6]} speed={1.8}>
        <CardGlyph />
      </GlassTile>
      {[
        [-2.9, 0.9, 0.4],
        [2.7, 1.3, 0.2],
        [0.5, -2.1, 1.2],
        [-1.6, -2.0, 0.9],
      ].map((p, i) => (
        <Float key={i} speed={2} floatIntensity={1.2}>
          <mesh position={p as [number, number, number]}>
            <sphereGeometry args={[0.09, 24, 24]} />
            <meshStandardMaterial color={GOLD} metalness={1} roughness={0.1} />
          </mesh>
        </Float>
      ))}
    </group>
  );
}

const HeroScene3D: React.FC<{ reducedMotion?: boolean }> = ({ reducedMotion = false }) => {
  const pointer = useRef({ x: 0, y: 0 });

  React.useEffect(() => {
    if (reducedMotion) return;
    const onMove = (e: PointerEvent) => {
      pointer.current.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.current.y = (e.clientY / window.innerHeight) * 2 - 1;
    };
    window.addEventListener('pointermove', onMove);
    return () => window.removeEventListener('pointermove', onMove);
  }, [reducedMotion]);

  return (
    <Canvas
      aria-hidden="true"
      dpr={[1, 1.6]}
      frameloop={reducedMotion ? 'demand' : 'always'}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      camera={{ position: [0, 0.3, 10.5], fov: 38 }}
      style={{ pointerEvents: 'none' }}
    >
      <ambientLight intensity={0.25} />
      <directionalLight position={[4, 6, 5]} intensity={1.6} color="#FFE7B0" />
      <pointLight position={[-3, 1, 3]} intensity={18} color="#F5C542" distance={12} />
      <Environment resolution={256} frames={1}>
        <Lightformer form="rect" intensity={3} color="#FFE7A3" position={[0, 4, -4]} scale={[10, 2, 1]} />
        <Lightformer form="rect" intensity={2.2} color="#FFFFFF" position={[-5, 1, 2]} rotation-y={Math.PI / 2} scale={[6, 1.2, 1]} />
        <Lightformer form="rect" intensity={1.6} color="#D4A017" position={[5, -1, 1]} rotation-y={-Math.PI / 2} scale={[6, 1, 1]} />
        <Lightformer form="ring" intensity={1.2} color="#E6C78B" position={[0, 0, 6]} scale={3} />
      </Environment>

      <Rig pointer={pointer} />
      <Ribbon y={-2.55} phase={0} radius={0.04} />
      <Ribbon y={-2.7} phase={1.6} radius={0.022} opacity={0.75} />
      {!reducedMotion && <Sparkles count={70} scale={[8, 6, 4]} size={2.2} speed={0.25} color="#F5C542" opacity={0.8} />}
    </Canvas>
  );
};

export default HeroScene3D;
