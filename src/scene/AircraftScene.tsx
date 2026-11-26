import {
  ContactShadows,
  Environment,
  Grid,
  Lightformer,
  Line,
  OrbitControls,
} from '@react-three/drei';
import { Canvas, useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useAircraftStore } from '../store/useAircraftStore.ts';
import {
  buildFuselageGeometry,
  buildPropBladeGeometry,
  buildSpinnerGeometry,
  buildStrutGeometry,
  getWingStrutEndpoints,
} from './fuselageGeometry.ts';
import {
  buildHorizontalTailGeometry,
  buildMainWingGeometry,
  buildVerticalTailGeometry,
} from './wingGeometry.ts';

const X_NOSE_GEAR = 0.96;
const Z_MAIN_WHEEL = -1.72; // + radius 0.18 => bottom at z = -1.90
const Z_NOSE_WHEEL = -1.76; // + radius 0.14 => bottom at z = -1.90
const Z_FLOOR = -1.90;

function PropellerAssembly({
  fuselageDiameter,
  zCenter,
}: {
  fuselageDiameter: number;
  zCenter: number;
}) {
  const rotorRef = useRef<THREE.Group>(null);
  const spinnerRadius = fuselageDiameter * 0.5 * 0.42;

  const spinnerGeo = useMemo(
    () => buildSpinnerGeometry(spinnerRadius, 0.36),
    [spinnerRadius],
  );
  const bladeGeo = useMemo(() => buildPropBladeGeometry(0.88), []);

  useEffect(() => () => spinnerGeo.dispose(), [spinnerGeo]);
  useEffect(() => () => bladeGeo.dispose(), [bladeGeo]);

  useFrame((_, delta) => {
    if (rotorRef.current) {
      rotorRef.current.rotation.x += delta * 26.0;
    }
  });

  return (
    <group position={[0.0, 0, zCenter]}>
      {/* Streamlined metallic nose spinner */}
      <mesh geometry={spinnerGeo} castShadow>
        <meshStandardMaterial color="#e2e8f0" metalness={0.75} roughness={0.22} />
      </mesh>

      {/* Translucent spinning prop blur disc */}
      <mesh position={[0.25, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.89, 0.89, 0.012, 40]} />
        <meshStandardMaterial
          color="#cbd5e1"
          transparent
          opacity={0.11}
          roughness={0.3}
          depthWrite={false}
        />
      </mesh>

      {/* Rotating 2-blade sculpted propeller */}
      <group ref={rotorRef} position={[0.25, 0, 0]}>
        <mesh geometry={bladeGeo} castShadow>
          <meshStandardMaterial color="#1e293b" metalness={0.45} roughness={0.35} />
        </mesh>
        <mesh geometry={bladeGeo} rotation={[Math.PI, 0, 0]} castShadow>
          <meshStandardMaterial color="#1e293b" metalness={0.45} roughness={0.35} />
        </mesh>
      </group>
    </group>
  );
}

function TricycleLandingGear({
  xMainBase,
  fuselageDiameter,
}: {
  xMainBase: number;
  fuselageDiameter: number;
}) {
  const yGearAttach = fuselageDiameter * 0.5 * 0.56;

  const { leftMainStrut, rightMainStrut, noseStrut } = useMemo(() => {
    return {
      leftMainStrut: buildStrutGeometry(
        [xMainBase, -yGearAttach, -1.03],
        [xMainBase + 0.14, -1.14, Z_MAIN_WHEEL],
        0.032,
        0.024,
        1.5,
      ),
      rightMainStrut: buildStrutGeometry(
        [xMainBase, yGearAttach, -1.03],
        [xMainBase + 0.14, 1.14, Z_MAIN_WHEEL],
        0.032,
        0.024,
        1.5,
      ),
      noseStrut: buildStrutGeometry(
        [X_NOSE_GEAR + 0.08, 0.0, -0.98],
        [X_NOSE_GEAR, 0.0, Z_NOSE_WHEEL],
        0.026,
        0.022,
        1.2,
      ),
    };
  }, [xMainBase, yGearAttach]);

  useEffect(() => {
    return () => {
      leftMainStrut.dispose();
      rightMainStrut.dispose();
      noseStrut.dispose();
    };
  }, [leftMainStrut, rightMainStrut, noseStrut]);

  return (
    <group>
      <mesh geometry={leftMainStrut} castShadow>
        <meshStandardMaterial color="#cbd5e1" metalness={0.55} roughness={0.35} />
      </mesh>
      <mesh geometry={rightMainStrut} castShadow>
        <meshStandardMaterial color="#cbd5e1" metalness={0.55} roughness={0.35} />
      </mesh>
      <mesh geometry={noseStrut} castShadow>
        <meshStandardMaterial color="#cbd5e1" metalness={0.55} roughness={0.35} />
      </mesh>

      {/* Main wheels */}
      {[-1, 1].map((side) => (
        <group
          key={side}
          position={[xMainBase + 0.14, side * 1.18, Z_MAIN_WHEEL]}
        >
          <mesh castShadow>
            <cylinderGeometry args={[0.18, 0.18, 0.11, 24]} />
            <meshStandardMaterial color="#111827" roughness={0.85} />
          </mesh>
          <mesh>
            <cylinderGeometry args={[0.09, 0.09, 0.12, 18]} />
            <meshStandardMaterial color="#94a3b8" metalness={0.65} roughness={0.3} />
          </mesh>
        </group>
      ))}

      {/* Nose wheel */}
      <group position={[X_NOSE_GEAR, 0.0, Z_NOSE_WHEEL]}>
        <mesh castShadow>
          <cylinderGeometry args={[0.14, 0.14, 0.09, 24]} />
          <meshStandardMaterial color="#111827" roughness={0.85} />
        </mesh>
        <mesh>
          <cylinderGeometry args={[0.07, 0.07, 0.1, 18]} />
          <meshStandardMaterial color="#94a3b8" metalness={0.65} roughness={0.3} />
        </mesh>
      </group>
    </group>
  );
}

function TelemetryMarker({
  x,
  zCenterline,
  color,
}: {
  x: number;
  zCenterline: number;
  color: string;
}) {
  return (
    <group>
      {/* Solid core sphere */}
      <mesh position={[x, 0, zCenterline]} renderOrder={22}>
        <sphereGeometry args={[0.085, 24, 24]} />
        <meshBasicMaterial color={color} depthTest={false} />
      </mesh>
      {/* Outer glowing translucent halo */}
      <mesh position={[x, 0, zCenterline]} renderOrder={21}>
        <sphereGeometry args={[0.145, 24, 24]} />
        <meshBasicMaterial
          color={color}
          transparent
          opacity={0.3}
          depthTest={false}
          depthWrite={false}
        />
      </mesh>
      {/* Vertical drop line down to the hangar floor */}
      <Line
        points={[
          [x, 0, zCenterline],
          [x, 0, Z_FLOOR],
        ]}
        color={color}
        lineWidth={1.5}
        dashed
        dashSize={0.12}
        gapSize={0.07}
        transparent
        opacity={0.85}
      />
      {/* Floor projection target ring */}
      <mesh position={[x, 0, Z_FLOOR + 0.004]} renderOrder={10}>
        <ringGeometry args={[0.09, 0.13, 28]} />
        <meshBasicMaterial
          color={color}
          transparent
          opacity={0.85}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
}

function ProceduralCessnaMesh() {
  const config = useAircraftStore((s) => s.config);
  const xNp = useAircraftStore((s) => s.output.x_np_m);
  const showCgNp = useAircraftStore((s) => s.showCgNp);

  const mainWingGeo = useMemo(() => buildMainWingGeometry(config), [config]);
  const hTailGeo = useMemo(() => buildHorizontalTailGeometry(config), [config]);
  const vTailGeo = useMemo(() => buildVerticalTailGeometry(config), [config]);
  const fuselageGeo = useMemo(() => buildFuselageGeometry(config), [config]);

  const { leftStrutGeo, rightStrutGeo } = useMemo(() => {
    const endpoints = getWingStrutEndpoints(config);
    return {
      leftStrutGeo: buildStrutGeometry(
        endpoints.left[0],
        endpoints.left[1],
        0.022,
        0.022,
        1.7,
      ),
      rightStrutGeo: buildStrutGeometry(
        endpoints.right[0],
        endpoints.right[1],
        0.022,
        0.022,
        1.7,
      ),
    };
  }, [config]);

  const fuselageMaterials = useMemo(() => {
    const paint = new THREE.MeshStandardMaterial({
      color: '#eef2f6',
      metalness: 0.22,
      roughness: 0.34,
    });
    const glass = new THREE.MeshStandardMaterial({
      color: '#0f172a',
      metalness: 0.85,
      roughness: 0.12,
    });
    return [paint, glass];
  }, []);

  useEffect(() => () => mainWingGeo.dispose(), [mainWingGeo]);
  useEffect(() => () => hTailGeo.dispose(), [hTailGeo]);
  useEffect(() => () => vTailGeo.dispose(), [vTailGeo]);
  useEffect(() => () => fuselageGeo.dispose(), [fuselageGeo]);
  useEffect(() => () => leftStrutGeo.dispose(), [leftStrutGeo]);
  useEffect(() => () => rightStrutGeo.dispose(), [rightStrutGeo]);
  useEffect(
    () => () => {
      fuselageMaterials[0].dispose();
      fuselageMaterials[1].dispose();
    },
    [fuselageMaterials],
  );

  const xMainGear = Math.min(
    config.fuselage_length_m - 2.5,
    config.x_le_root_m + 0.85,
  );
  const zCenterline = -0.6;

  return (
    <group position={[-3.3, 0, 0]} rotation={[-Math.PI / 2, 0, 0]}>
      {/* Main Wing */}
      <mesh geometry={mainWingGeo} castShadow receiveShadow>
        <meshStandardMaterial color="#f8fafc" metalness={0.18} roughness={0.3} />
      </mesh>

      {/* Horizontal Tail */}
      <mesh geometry={hTailGeo} castShadow receiveShadow>
        <meshStandardMaterial color="#f8fafc" metalness={0.18} roughness={0.3} />
      </mesh>

      {/* Vertical Tail */}
      <mesh geometry={vTailGeo} castShadow receiveShadow>
        <meshStandardMaterial color="#e2e8f0" metalness={0.2} roughness={0.32} />
      </mesh>

      {/* Fuselage with flush multi-material windshield & side windows */}
      <mesh
        geometry={fuselageGeo}
        material={fuselageMaterials}
        castShadow
        receiveShadow
      />

      {/* Wing Struts */}
      <mesh geometry={leftStrutGeo} castShadow>
        <meshStandardMaterial color="#cbd5e1" metalness={0.45} roughness={0.32} />
      </mesh>
      <mesh geometry={rightStrutGeo} castShadow>
        <meshStandardMaterial color="#cbd5e1" metalness={0.45} roughness={0.32} />
      </mesh>

      {/* Sculpted Propeller & Spinner */}
      <PropellerAssembly
        fuselageDiameter={config.fuselage_diameter_m}
        zCenter={zCenterline}
      />

      {/* Tricycle Landing Gear (hidden when retracted) */}
      {!config.retractable_gear && (
        <TricycleLandingGear
          xMainBase={xMainGear}
          fuselageDiameter={config.fuselage_diameter_m}
        />
      )}

      {/* Telemetry CG (green) and Neutral Point (red) markers + floor drop lines */}
      {showCgNp && (
        <group>
          <TelemetryMarker
            x={config.x_cg_m}
            zCenterline={zCenterline}
            color="#22c55e"
          />
          <TelemetryMarker x={xNp} zCenterline={zCenterline} color="#ef4444" />
        </group>
      )}
    </group>
  );
}

function HangarStudio() {
  const bayX = [-14, -7, 0, 7, 14];
  const hangarHalfWidth = 17.5;
  const hangarHeight = 9.5;
  const floorY = Z_FLOOR; // -1.90

  return (
    <group>
      {/* Matte epoxy concrete floor right under tires */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, floorY - 0.005, 0]}
        receiveShadow
      >
        <planeGeometry args={[120, 120]} />
        <meshStandardMaterial
          color="#2c384b"
          roughness={0.78}
          metalness={0.08}
        />
      </mesh>

      {/* Architectural floor expansion joint grid */}
      <Grid
        position={[0, floorY - 0.002, 0]}
        args={[70, 70]}
        cellSize={1}
        cellThickness={0.45}
        cellColor="#3a4961"
        sectionSize={5}
        sectionThickness={0.9}
        sectionColor="#4e617e"
        fadeDistance={42}
        fadeStrength={1.3}
        infiniteGrid
      />

      {/* Soft contact shadows right beneath wheels and fuselage */}
      <ContactShadows
        position={[0, floorY, 0]}
        opacity={0.55}
        scale={24}
        blur={2.1}
        far={5}
        color="#090e17"
      />

      {/* Subtle architectural hangar side walls */}
      {[-1, 1].map((side) => (
        <mesh
          key={side}
          position={[0, floorY + hangarHeight * 0.5, side * hangarHalfWidth]}
        >
          <boxGeometry args={[46, hangarHeight, 0.25]} />
          <meshStandardMaterial color="#1f293a" roughness={0.85} metalness={0.15} />
        </mesh>
      ))}

      {/* Structural steel portal-frame ribs + overhead linear studio light strips */}
      {bayX.map((x) => (
        <group key={x} position={[x, 0, 0]}>
          {/* Left & right vertical steel columns */}
          <mesh position={[0, floorY + hangarHeight * 0.5, -hangarHalfWidth + 0.35]}>
            <boxGeometry args={[0.35, hangarHeight, 0.45]} />
            <meshStandardMaterial color="#334155" metalness={0.55} roughness={0.45} />
          </mesh>
          <mesh position={[0, floorY + hangarHeight * 0.5, hangarHalfWidth - 0.35]}>
            <boxGeometry args={[0.35, hangarHeight, 0.45]} />
            <meshStandardMaterial color="#334155" metalness={0.55} roughness={0.45} />
          </mesh>
          {/* Overhead roof beam */}
          <mesh position={[0, floorY + hangarHeight, 0]}>
            <boxGeometry args={[0.35, 0.4, hangarHalfWidth * 2]} />
            <meshStandardMaterial color="#334155" metalness={0.55} roughness={0.45} />
          </mesh>
          {/* Overhead linear LED studio light strips */}
          {[-6, 0, 6].map((zStrip) => (
            <mesh key={zStrip} position={[0, floorY + hangarHeight - 0.28, zStrip]}>
              <boxGeometry args={[0.22, 0.08, 4.2]} />
              <meshStandardMaterial
                color="#ffffff"
                emissive="#f1f5f9"
                emissiveIntensity={1.6}
              />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}

export function AircraftScene() {
  const showCgNp = useAircraftStore((s) => s.showCgNp);
  const setShowCgNp = useAircraftStore((s) => s.setShowCgNp);

  return (
    <div className="relative h-full w-full bg-[#1a2332]">
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ position: [-7.4, 3.6, 8.6], fov: 42, near: 0.1, far: 160 }}
      >
        <color attach="background" args={['#1a2332']} />
        <fog attach="fog" args={['#1a2332', 26, 72]} />

        {/* Balanced Studio Lighting */}
        <ambientLight intensity={0.55} />
        <hemisphereLight args={['#e2e8f0', '#334155', 0.85]} />
        <directionalLight
          position={[8, 15, 10]}
          intensity={1.55}
          castShadow
          shadow-mapSize={[1024, 1024]}
          shadow-bias={-0.0004}
        />
        <directionalLight position={[-10, 6, -8]} intensity={0.55} color="#bfdbfe" />

        {/* Offline procedural IBL reflections from overhead studio strips */}
        <Environment resolution={256} frames={1}>
          <Lightformer
            form="rect"
            intensity={2.2}
            color="#f8fafc"
            position={[0, 8, -4]}
            rotation={[Math.PI / 2, 0, 0]}
            scale={[18, 2.5, 1]}
          />
          <Lightformer
            form="rect"
            intensity={2.2}
            color="#f8fafc"
            position={[0, 8, 4]}
            rotation={[Math.PI / 2, 0, 0]}
            scale={[18, 2.5, 1]}
          />
          <Lightformer
            form="rect"
            intensity={1.1}
            color="#93c5fd"
            position={[-10, 3, 0]}
            rotation={[0, Math.PI / 2, 0]}
            scale={[16, 4, 1]}
          />
          <Lightformer
            form="rect"
            intensity={0.7}
            color="#475569"
            position={[0, -4, 0]}
            rotation={[-Math.PI / 2, 0, 0]}
            scale={[24, 24, 1]}
          />
        </Environment>

        <HangarStudio />
        <ProceduralCessnaMesh />

        <OrbitControls
          target={[0.2, -0.5, 0]}
          enableDamping
          dampingFactor={0.07}
          minDistance={3.5}
          maxDistance={28}
          maxPolarAngle={Math.PI * 0.49}
        />
      </Canvas>

      {/* Viewport Marker Legend & Toggle */}
      <div className="pointer-events-auto absolute top-4 right-4 flex items-center gap-3 rounded-lg border border-slate-700/80 bg-slate-900/85 px-3 py-2 text-xs text-slate-200 backdrop-blur-md">
        <button
          type="button"
          onClick={() => setShowCgNp(!showCgNp)}
          className={`cursor-pointer rounded px-2 py-1 font-medium transition ${
            showCgNp
              ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40'
              : 'bg-slate-800 text-slate-400 hover:text-slate-200'
          }`}
        >
          {showCgNp ? 'Hide CG / NP' : 'Show CG / NP'}
        </button>
        {showCgNp && (
          <div className="flex items-center gap-3 border-l border-slate-700 pl-3">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-green-500 shadow-[0_0_8px_#22c55e]" />
              CG
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-red-500 shadow-[0_0_8px_#ef4444]" />
              NP
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
