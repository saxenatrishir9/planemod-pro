import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';

interface FlightEnvironmentProps {
  altitudeM: number;
  airspeedMs: number;
  animate: boolean;
}

const CLOUD_COUNT = 28;
const STREAK_COUNT = 42;

function deterministicUnit(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Procedural airborne aerospace environment:
 * - Altitude-reactive sky dome (bright sea-level blue -> deep cobalt near 11,000 m)
 * - Single-draw-call instanced cloud deck far below the aircraft
 * - Lightweight slipstream streak lines drifting past at speed proportional to V
 */
export function FlightEnvironment({
  altitudeM,
  airspeedMs,
  animate,
}: FlightEnvironmentProps) {
  const altFrac = Math.min(1.0, Math.max(0.0, altitudeM / 11000.0));

  // 1. Altitude-reactive gradient sky dome
  const skyGeo = useMemo(() => {
    const g = new THREE.SphereGeometry(110, 32, 20);
    const pos = g.getAttribute('position');
    const colors = new Float32Array(pos.count * 3);

    const horizonLow = new THREE.Color('#e0f2fe');
    const horizonHigh = new THREE.Color('#93c5fd');
    const midLow = new THREE.Color('#38bdf8');
    const midHigh = new THREE.Color('#1d4ed8');
    const topLow = new THREE.Color('#0284c7');
    const topHigh = new THREE.Color('#0f172a');

    const horizonCol = horizonLow.lerp(horizonHigh, altFrac);
    const midCol = midLow.lerp(midHigh, altFrac);
    const topCol = topLow.lerp(topHigh, altFrac);
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const yNorm = Math.max(0, Math.min(1, (pos.getY(i) + 18) / 120));
      if (yNorm < 0.28) {
        tmp.lerpColors(horizonCol, midCol, yNorm / 0.28);
      } else {
        tmp.lerpColors(midCol, topCol, (yNorm - 0.28) / 0.72);
      }
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return g;
  }, [altFrac]);

  useEffect(() => () => skyGeo.dispose(), [skyGeo]);

  // 2. Distant low-poly cloud deck (1 InstancedMesh draw call; fades out below 300 m MSL)
  const cloudMeshRef = useRef<THREE.InstancedMesh>(null);
  const cloudGeo = useMemo(() => new THREE.SphereGeometry(1, 10, 8), []);

  useEffect(() => () => cloudGeo.dispose(), [cloudGeo]);

  const cloudXRef = useRef<Float32Array | null>(null);
  const cloudMeta = useMemo(() => {
    const items: Array<{
      x0: number;
      y: number;
      z: number;
      sx: number;
      sy: number;
      sz: number;
    }> = [];
    for (let i = 0; i < CLOUD_COUNT; i++) {
      const u1 = deterministicUnit(i * 7 + 1);
      const u2 = deterministicUnit(i * 7 + 2);
      const u3 = deterministicUnit(i * 7 + 3);
      const u4 = deterministicUnit(i * 7 + 4);
      items.push({
        x0: -70 + u1 * 140,
        y: -14.5 - u2 * 4.5,
        z: -62 + u3 * 124,
        sx: 5.5 + u4 * 9.0,
        sy: 0.7 + u2 * 0.8,
        sz: 4.5 + u1 * 7.0,
      });
    }
    return items;
  }, []);

  const dummyObj = useMemo(() => new THREE.Object3D(), []);

  useEffect(() => {
    const mesh = cloudMeshRef.current;
    if (!mesh) return;
    const xs = new Float32Array(cloudMeta.length);
    for (let i = 0; i < cloudMeta.length; i++) {
      const c = cloudMeta[i];
      xs[i] = c.x0;
      dummyObj.position.set(c.x0, c.y, c.z);
      dummyObj.scale.set(c.sx, c.sy, c.sz);
      dummyObj.updateMatrix();
      mesh.setMatrixAt(i, dummyObj.matrix);
    }
    cloudXRef.current = xs;
    mesh.instanceMatrix.needsUpdate = true;
  }, [cloudMeta, dummyObj]);

  // 3. Procedural slipstream airflow streaks (single LineSegments draw call)
  const streakGeo = useMemo(() => {
    const positions = new Float32Array(STREAK_COUNT * 2 * 3);
    for (let i = 0; i < STREAK_COUNT; i++) {
      const u1 = deterministicUnit(i * 11 + 3);
      const u2 = deterministicUnit(i * 11 + 5);
      const u3 = deterministicUnit(i * 11 + 7);
      const angle = u1 * Math.PI * 2.0;
      const radius = 2.6 + u2 * 5.2;
      const y = -0.35 + Math.sin(angle) * radius * 0.7;
      const z = Math.cos(angle) * radius * 1.15;
      const xHead = -16 + u3 * 32;
      const len = 1.2 + u1 * 1.6;
      const base = i * 6;
      positions[base + 0] = xHead;
      positions[base + 1] = y;
      positions[base + 2] = z;
      positions[base + 3] = xHead + len;
      positions[base + 4] = y;
      positions[base + 5] = z;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return g;
  }, []);

  useEffect(() => () => streakGeo.dispose(), [streakGeo]);

  useFrame((_, delta) => {
    if (!animate) return;
    const dt = Math.min(delta, 0.05);

    // Advance slipstream streaks from nose (-X) toward tail (+X)
    const posAttr = streakGeo.getAttribute('position') as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const dxStreak = Math.max(8.0, airspeedMs * 0.42) * dt;
    for (let i = 0; i < STREAK_COUNT; i++) {
      const base = i * 6;
      const len = arr[base + 3] - arr[base + 0];
      let x0 = arr[base + 0] + dxStreak;
      if (x0 > 16.0) {
        x0 -= 32.0;
      }
      arr[base + 0] = x0;
      arr[base + 3] = x0 + len;
    }
    posAttr.needsUpdate = true;

    // Drift distant cloud deck gently aft (+X)
    const mesh = cloudMeshRef.current;
    const xs = cloudXRef.current;
    if (mesh && xs) {
      const dxCloud = Math.max(1.5, airspeedMs * 0.09) * dt;
      for (let i = 0; i < cloudMeta.length; i++) {
        const c = cloudMeta[i];
        let x = xs[i] + dxCloud;
        if (x > 72.0) x = -72.0;
        xs[i] = x;
        dummyObj.position.set(x, c.y, c.z);
        dummyObj.scale.set(c.sx, c.sy, c.sz);
        dummyObj.updateMatrix();
        mesh.setMatrixAt(i, dummyObj.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
  });

  const deckColor = altFrac > 0.55 ? '#64748b' : '#bae6fd';
  const lowAltT = Math.min(1.0, Math.max(0.0, altitudeM / 300.0));
  const lowAltFade = lowAltT * lowAltT * (3.0 - 2.0 * lowAltT);

  return (
    <group>
      <mesh geometry={skyGeo}>
        <meshBasicMaterial vertexColors side={THREE.BackSide} fog={false} />
      </mesh>

      {/* Distant horizon haze deck far below flight path (fades cleanly out near Sea Level) */}
      <mesh
        position={[0, -21, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        visible={lowAltFade > 0.01}
      >
        <circleGeometry args={[112, 48]} />
        <meshBasicMaterial
          color={deckColor}
          transparent
          opacity={0.42 * lowAltFade}
          depthWrite={false}
        />
      </mesh>

      <instancedMesh
        ref={cloudMeshRef}
        args={[cloudGeo, undefined, CLOUD_COUNT]}
        visible={lowAltFade > 0.01}
      >
        <meshBasicMaterial
          color="#f8fafc"
          transparent
          opacity={0.36 * lowAltFade}
          depthWrite={false}
        />
      </instancedMesh>

      <lineSegments geometry={streakGeo}>
        <lineBasicMaterial
          color="#e0f2fe"
          transparent
          opacity={0.3}
          depthWrite={false}
        />
      </lineSegments>
    </group>
  );
}
