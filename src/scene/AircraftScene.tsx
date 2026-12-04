import {
  Environment,
  Grid,
  Lightformer,
  Line,
  OrbitControls,
} from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useAircraftStore } from '../store/useAircraftStore.ts';
import { useIsTouchDevice } from '../ui/useDeviceFlags.ts';
import {
  buildFuselageGeometry,
  buildPropBladeGeometry,
  buildSpinnerGeometry,
  buildStrutGeometry,
  evalWingSurfacePoint,
  getFuselageAnchors,
  getWingStrutEndpoints,
  MAIN_WHEEL_RADIUS,
  NOSE_WHEEL_RADIUS,
  Z_FLOOR,
  type FuselageAnchors,
} from './fuselageGeometry.ts';
import { LiftRibbon } from './LiftRibbon.tsx';
import {
  buildControlSurfaceSeamsGeometry,
  buildHTailBundle,
  buildMainWingBundle,
  buildSubtleWingPylonGeometry,
  buildVTailBundle,
} from './wingGeometry.ts';

function PropellerAssembly({
  anchors,
  spinEnabled,
}: {
  anchors: FuselageAnchors;
  spinEnabled: boolean;
}) {
  const rotorRef = useRef<THREE.Group>(null);
  const { spinnerPos, spinnerRadius, spinnerLength, propHubX } = anchors;

  const spinnerGeo = useMemo(
    () => buildSpinnerGeometry(spinnerRadius, spinnerLength),
    [spinnerRadius, spinnerLength],
  );
  const bladeGeo = useMemo(() => buildPropBladeGeometry(0.88), []);
  const bladeMaterials = useMemo(() => {
    const black = new THREE.MeshStandardMaterial({
      color: '#111827',
      metalness: 0.35,
      roughness: 0.38,
    });
    const whiteTip = new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      metalness: 0.15,
      roughness: 0.25,
    });
    return [black, whiteTip];
  }, []);

  useEffect(() => () => spinnerGeo.dispose(), [spinnerGeo]);
  useEffect(() => () => bladeGeo.dispose(), [bladeGeo]);
  useEffect(
    () => () => {
      bladeMaterials[0].dispose();
      bladeMaterials[1].dispose();
    },
    [bladeMaterials],
  );

  useFrame((_, delta) => {
    if (spinEnabled && rotorRef.current) {
      rotorRef.current.rotation.x += delta * 26.0;
    }
  });

  const relHubX = propHubX - spinnerPos[0];

  return (
    <group position={spinnerPos}>
      {/* Polished chrome metallic spinner recessed 3 cm inside front cowling */}
      <mesh geometry={spinnerGeo} castShadow>
        <meshStandardMaterial color="#e2e8f0" metalness={0.88} roughness={0.14} />
      </mesh>

      <mesh position={[relHubX, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.89, 0.89, 0.012, 36]} />
        <meshStandardMaterial
          color="#cbd5e1"
          transparent
          opacity={0.1}
          roughness={0.3}
          depthWrite={false}
        />
      </mesh>

      <group ref={rotorRef} position={[relHubX, 0, 0]}>
        <mesh geometry={bladeGeo} material={bladeMaterials} castShadow />
        <mesh
          geometry={bladeGeo}
          material={bladeMaterials}
          rotation={[Math.PI, 0, 0]}
          castShadow
        />
      </group>
    </group>
  );
}

function TricycleLandingGear({ anchors }: { anchors: FuselageAnchors }) {
  const {
    noseGearTopPos,
    noseWheelCenterPos,
    mainGearTopLeftPos,
    mainGearTopRightPos,
    mainWheelLeftCenterPos,
    mainWheelRightCenterPos,
  } = anchors;

  const { leftMainStrut, rightMainStrut, noseStrut } = useMemo(() => {
    return {
      leftMainStrut: buildStrutGeometry(
        mainGearTopLeftPos,
        mainWheelLeftCenterPos,
        0.032,
        0.022,
        1.7,
      ),
      rightMainStrut: buildStrutGeometry(
        mainGearTopRightPos,
        mainWheelRightCenterPos,
        0.032,
        0.022,
        1.7,
      ),
      noseStrut: buildStrutGeometry(
        noseGearTopPos,
        [noseWheelCenterPos[0], noseWheelCenterPos[1], noseWheelCenterPos[2] + 0.12],
        0.028,
        0.024,
        1.1,
      ),
    };
  }, [
    mainGearTopLeftPos,
    mainGearTopRightPos,
    mainWheelLeftCenterPos,
    mainWheelRightCenterPos,
    noseGearTopPos,
    noseWheelCenterPos,
  ]);

  useEffect(() => {
    return () => {
      leftMainStrut.dispose();
      rightMainStrut.dispose();
      noseStrut.dispose();
    };
  }, [leftMainStrut, rightMainStrut, noseStrut]);

  const mainSides: Array<{
    side: -1 | 1;
    top: [number, number, number];
    wheel: [number, number, number];
  }> = [
    { side: -1, top: mainGearTopLeftPos, wheel: mainWheelLeftCenterPos },
    { side: 1, top: mainGearTopRightPos, wheel: mainWheelRightCenterPos },
  ];

  return (
    <group>
      <mesh geometry={leftMainStrut} castShadow>
        <meshStandardMaterial color="#e2e8f0" metalness={0.45} roughness={0.28} />
      </mesh>
      <mesh geometry={rightMainStrut} castShadow>
        <meshStandardMaterial color="#e2e8f0" metalness={0.45} roughness={0.28} />
      </mesh>
      <mesh geometry={noseStrut} castShadow>
        <meshStandardMaterial color="#cbd5e1" metalness={0.62} roughness={0.28} />
      </mesh>

      {/* Main wheels, boarding steps, brakes & wheel chocks */}
      {mainSides.map(({ side, top, wheel }) => {
        const xStep = top[0] + (wheel[0] - top[0]) * 0.45;
        const yStep = top[1] + (wheel[1] - top[1]) * 0.45;
        const zStep = top[2] + (wheel[2] - top[2]) * 0.45;
        return (
          <group key={side}>
            <mesh position={[xStep - 0.06, yStep, zStep]}>
              <boxGeometry args={[0.13, 0.07, 0.018]} />
              <meshStandardMaterial color="#334155" metalness={0.65} roughness={0.4} />
            </mesh>

            <group position={wheel}>
              <mesh castShadow>
                <cylinderGeometry
                  args={[MAIN_WHEEL_RADIUS, MAIN_WHEEL_RADIUS, 0.11, 22]}
                />
                <meshStandardMaterial color="#111827" roughness={0.85} />
              </mesh>
              <mesh>
                <cylinderGeometry args={[0.095, 0.095, 0.118, 16]} />
                <meshStandardMaterial color="#cbd5e1" metalness={0.72} roughness={0.28} />
              </mesh>
              <mesh position={[0, -side * 0.055, 0]}>
                <cylinderGeometry args={[0.068, 0.068, 0.02, 14]} />
                <meshStandardMaterial color="#475569" metalness={0.78} roughness={0.35} />
              </mesh>
              <mesh>
                <cylinderGeometry args={[0.03, 0.03, 0.132, 12]} />
                <meshStandardMaterial color="#334155" metalness={0.68} roughness={0.3} />
              </mesh>
            </group>

            {[-0.21, 0.21].map((dx) => (
              <mesh
                key={dx}
                position={[wheel[0] + dx, wheel[1], Z_FLOOR + 0.035]}
              >
                <boxGeometry args={[0.09, 0.14, 0.07]} />
                <meshStandardMaterial color="#f59e0b" roughness={0.65} />
              </mesh>
            ))}
          </group>
        );
      })}

      {/* Nose gear scissor torque link + wheel fork + tire */}
      <group position={noseWheelCenterPos}>
        <mesh position={[0.045, 0, 0.22]} rotation={[0, 0.55, 0]}>
          <boxGeometry args={[0.018, 0.022, 0.12]} />
          <meshStandardMaterial color="#94a3b8" metalness={0.65} roughness={0.35} />
        </mesh>
        <mesh position={[0.045, 0, 0.13]} rotation={[0, -0.55, 0]}>
          <boxGeometry args={[0.018, 0.022, 0.12]} />
          <meshStandardMaterial color="#94a3b8" metalness={0.65} roughness={0.35} />
        </mesh>
        <mesh position={[0, 0, 0.08]}>
          <boxGeometry args={[0.04, 0.14, 0.03]} />
          <meshStandardMaterial color="#64748b" metalness={0.65} roughness={0.35} />
        </mesh>
        {[-0.06, 0.06].map((fy) => (
          <mesh key={fy} position={[0, fy, 0.035]}>
            <boxGeometry args={[0.036, 0.018, 0.1]} />
            <meshStandardMaterial color="#64748b" metalness={0.65} roughness={0.35} />
          </mesh>
        ))}

        <mesh castShadow>
          <cylinderGeometry
            args={[NOSE_WHEEL_RADIUS, NOSE_WHEEL_RADIUS, 0.09, 22]}
          />
          <meshStandardMaterial color="#111827" roughness={0.85} />
        </mesh>
        <mesh>
          <cylinderGeometry args={[0.072, 0.072, 0.098, 16]} />
          <meshStandardMaterial color="#cbd5e1" metalness={0.72} roughness={0.28} />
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
      <mesh position={[x, 0, zCenterline]} renderOrder={22}>
        <sphereGeometry args={[0.085, 20, 20]} />
        <meshBasicMaterial color={color} depthTest={false} />
      </mesh>
      <mesh position={[x, 0, zCenterline]} renderOrder={21}>
        <sphereGeometry args={[0.145, 20, 20]} />
        <meshBasicMaterial
          color={color}
          transparent
          opacity={0.3}
          depthTest={false}
          depthWrite={false}
        />
      </mesh>
      <Line
        points={[
          [x, 0, zCenterline],
          [x, 0, Z_FLOOR],
        ]}
        color={color}
        lineWidth={1.6}
        dashed
        dashSize={0.12}
        gapSize={0.07}
        transparent
        opacity={0.9}
      />
      <mesh position={[x, 0, Z_FLOOR + 0.005]} renderOrder={10}>
        <ringGeometry args={[0.09, 0.135, 24]} />
        <meshBasicMaterial
          color={color}
          transparent
          opacity={0.9}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
}

function ProceduralCessnaMesh({ spinProp }: { spinProp: boolean }) {
  const config = useAircraftStore((s) => s.config);
  const xNp = useAircraftStore((s) => s.output.x_np_m);
  const showCgNp = useAircraftStore((s) => s.showCgNp);
  const showLiftRibbon = useAircraftStore((s) => s.showLiftRibbon);

  const { wingBodyGeo, flapsGeo, flapTracksGeo, aileronsGeo } = useMemo(
    () => buildMainWingBundle(config),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      config.span_m,
      config.area_m2,
      config.taper_ratio,
      config.sweep_qc_deg,
      config.dihedral_deg,
      config.naca_code,
      config.thickness_ratio,
      config.x_le_root_m,
      config.fuselage_diameter_m,
      config.flapType,
      config.flapDeflectionDeg,
      config.flapSpanFraction,
      config.flapChordRatio,
    ],
  );

  const pylonGeo = useMemo(
    () => buildSubtleWingPylonGeometry(config),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      config.span_m,
      config.area_m2,
      config.taper_ratio,
      config.x_le_root_m,
      config.fuselage_length_m,
    ],
  );

  const { hStabGeo, elevatorsGeo, trimTabGeo } = useMemo(
    () => buildHTailBundle(config),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      config.span_m,
      config.area_m2,
      config.taper_ratio,
      config.sweep_qc_deg,
      config.x_le_root_m,
      config.h_area_m2,
      config.h_span_m,
      config.h_arm_m,
      config.h_tc_ratio,
    ],
  );

  const { vFinGeo, rudderGeo } = useMemo(
    () => buildVTailBundle(config),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      config.span_m,
      config.area_m2,
      config.taper_ratio,
      config.sweep_qc_deg,
      config.x_le_root_m,
      config.h_area_m2,
      config.h_span_m,
      config.h_arm_m,
      config.v_area_m2,
      config.v_span_m,
      config.v_tc_ratio,
    ],
  );

  const seamsGeo = useMemo(
    () => buildControlSurfaceSeamsGeometry(config),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      config.span_m,
      config.area_m2,
      config.taper_ratio,
      config.sweep_qc_deg,
      config.dihedral_deg,
      config.x_le_root_m,
      config.fuselage_diameter_m,
      config.flapSpanFraction,
      config.flapChordRatio,
      config.h_area_m2,
      config.h_span_m,
      config.h_arm_m,
      config.v_area_m2,
      config.v_span_m,
    ],
  );

  const fuselageGeo = useMemo(
    () => buildFuselageGeometry(config),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      config.span_m,
      config.area_m2,
      config.taper_ratio,
      config.sweep_qc_deg,
      config.x_le_root_m,
      config.fuselage_length_m,
      config.fuselage_diameter_m,
      config.h_area_m2,
      config.h_span_m,
      config.h_arm_m,
      config.v_area_m2,
      config.v_span_m,
    ],
  );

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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    config.span_m,
    config.area_m2,
    config.taper_ratio,
    config.sweep_qc_deg,
    config.dihedral_deg,
    config.naca_code,
    config.thickness_ratio,
    config.x_le_root_m,
    config.fuselage_length_m,
    config.fuselage_diameter_m,
  ]);

  const fuselageMaterials = useMemo(() => {
    const whitePaint = new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      metalness: 0.12,
      roughness: 0.24,
    });
    const glass = new THREE.MeshStandardMaterial({
      color: '#0b1424',
      metalness: 0.45,
      roughness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const navyStripe = new THREE.MeshStandardMaterial({
      color: '#173257',
      metalness: 0.36,
      roughness: 0.24,
    });
    const redStripe = new THREE.MeshStandardMaterial({
      color: '#dc2626',
      metalness: 0.22,
      roughness: 0.26,
    });
    const skyStripe = new THREE.MeshStandardMaterial({
      color: '#0284c7',
      metalness: 0.28,
      roughness: 0.24,
    });
    const intakeRecess = new THREE.MeshStandardMaterial({
      color: '#090d16',
      metalness: 0.18,
      roughness: 0.85,
    });
    return [whitePaint, glass, navyStripe, redStripe, skyStripe, intakeRecess];
  }, []);

  useEffect(() => () => wingBodyGeo.dispose(), [wingBodyGeo]);
  useEffect(() => () => flapsGeo.dispose(), [flapsGeo]);
  useEffect(() => () => flapTracksGeo.dispose(), [flapTracksGeo]);
  useEffect(() => () => aileronsGeo.dispose(), [aileronsGeo]);
  useEffect(() => () => pylonGeo?.dispose(), [pylonGeo]);
  useEffect(() => () => hStabGeo.dispose(), [hStabGeo]);
  useEffect(() => () => elevatorsGeo.dispose(), [elevatorsGeo]);
  useEffect(() => () => trimTabGeo.dispose(), [trimTabGeo]);
  useEffect(() => () => vFinGeo.dispose(), [vFinGeo]);
  useEffect(() => () => rudderGeo.dispose(), [rudderGeo]);
  useEffect(() => () => seamsGeo.dispose(), [seamsGeo]);
  useEffect(() => () => fuselageGeo.dispose(), [fuselageGeo]);
  useEffect(() => () => leftStrutGeo.dispose(), [leftStrutGeo]);
  useEffect(() => () => rightStrutGeo.dispose(), [rightStrutGeo]);
  useEffect(
    () => () => {
      for (const m of fuselageMaterials) m.dispose();
    },
    [fuselageMaterials],
  );

  const anchors = useMemo(
    () => getFuselageAnchors(config),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      config.span_m,
      config.area_m2,
      config.taper_ratio,
      config.sweep_qc_deg,
      config.x_le_root_m,
      config.fuselage_length_m,
      config.fuselage_diameter_m,
      config.h_area_m2,
      config.h_span_m,
      config.h_arm_m,
      config.v_area_m2,
      config.v_span_m,
    ],
  );
  const zCenterline = -0.6;

  // Wingtip navigation light lenses & underwing pitot probe anchored to exact NACA wing surface
  const [xNavTip, yNavTipStarboard, zNavTip] = evalWingSurfacePoint(
    config,
    1.0,
    0.14,
    'camber',
    1,
  );
  const [pitotX, pitotY, pitotZ] = evalWingSurfacePoint(
    config,
    0.38,
    0.22,
    'lower',
    -1,
  );
  const intakeDiaScale = Math.min(
    2.0,
    Math.max(0.5, config.fuselage_diameter_m / 1.15),
  );

  return (
    <group position={[-3.3, 0, 0]} rotation={[-Math.PI / 2, 0, 0]}>
      {/* Main Wing structural body + distinct animated flaps & ailerons */}
      <mesh geometry={wingBodyGeo} castShadow receiveShadow>
        <meshStandardMaterial color="#f8fafc" metalness={0.12} roughness={0.25} />
      </mesh>
      <mesh geometry={flapsGeo} castShadow receiveShadow>
        <meshStandardMaterial
          color={config.flapDeflectionDeg > 0 ? '#cbd5e1' : '#e2e8f0'}
          metalness={0.22}
          roughness={0.3}
        />
      </mesh>
      <mesh geometry={flapTracksGeo} castShadow receiveShadow>
        <meshStandardMaterial color="#64748b" metalness={0.75} roughness={0.32} />
      </mesh>
      <mesh geometry={aileronsGeo} castShadow receiveShadow>
        <meshStandardMaterial color="#e2e8f0" metalness={0.16} roughness={0.28} />
      </mesh>

      {/* Subtle pylon ONLY when Wing Root X slides off the cabin roof */}
      {pylonGeo && (
        <mesh geometry={pylonGeo} castShadow receiveShadow>
          <meshStandardMaterial color="#e2e8f0" metalness={0.14} roughness={0.28} />
        </mesh>
      )}

      {/* Horizontal Tail + distinct elevators + starboard pitch trim tab */}
      <mesh geometry={hStabGeo} castShadow receiveShadow>
        <meshStandardMaterial color="#f8fafc" metalness={0.12} roughness={0.25} />
      </mesh>
      <mesh geometry={elevatorsGeo} castShadow receiveShadow>
        <meshStandardMaterial color="#e2e8f0" metalness={0.16} roughness={0.28} />
      </mesh>
      <mesh geometry={trimTabGeo} castShadow>
        <meshStandardMaterial color="#cbd5e1" metalness={0.25} roughness={0.32} />
      </mesh>

      {/* Vertical Tail (dorsal fin + stabilizer + rudder with upper horn balance) */}
      <mesh geometry={vFinGeo} castShadow receiveShadow>
        <meshStandardMaterial color="#f1f5f9" metalness={0.14} roughness={0.26} />
      </mesh>
      <mesh geometry={rudderGeo} castShadow receiveShadow>
        <meshStandardMaterial color="#e2e8f0" metalness={0.16} roughness={0.28} />
      </mesh>

      {/* Hinge-line seam grooves */}
      <lineSegments geometry={seamsGeo}>
        <lineBasicMaterial color="#475569" transparent opacity={0.75} />
      </lineSegments>

      {/* Fuselage with Omni-Vision windows & navy/sky/red livery */}
      <mesh
        geometry={fuselageGeo}
        material={fuselageMaterials}
        castShadow
        receiveShadow
      />

      {/* Lower cowling exhaust pipe stub locked to belly surface */}
      <mesh position={anchors.exhaustPos} rotation={[0.4, 0, 0.35]}>
        <cylinderGeometry args={[0.022, 0.024, 0.18, 10]} />
        <meshStandardMaterial color="#475569" metalness={0.75} roughness={0.38} />
      </mesh>

      {/* Recessed cowling intake bezels locked to front cowling flanks */}
      {[anchors.intakeLeftPos, anchors.intakeRightPos].map((pos, idx) => (
        <mesh
          key={idx}
          position={pos}
          rotation={[0, 0, Math.PI / 2]}
          scale={[1.0, 0.85 * intakeDiaScale, 1.15 * intakeDiaScale]}
        >
          <cylinderGeometry args={[0.055, 0.055, 0.06, 16]} />
          <meshStandardMaterial color="#0f172a" metalness={0.35} roughness={0.6} />
        </mesh>
      ))}

      {/* Wingtip Navigation Light Lenses (Port Red / Starboard Green) */}
      <mesh position={[xNavTip, -yNavTipStarboard, zNavTip]}>
        <sphereGeometry args={[0.028, 10, 10]} />
        <meshStandardMaterial
          color="#ef4444"
          emissive="#ef4444"
          emissiveIntensity={1.5}
        />
      </mesh>
      <mesh position={[xNavTip, yNavTipStarboard, zNavTip]}>
        <sphereGeometry args={[0.028, 10, 10]} />
        <meshStandardMaterial
          color="#22c55e"
          emissive="#22c55e"
          emissiveIntensity={1.5}
        />
      </mesh>

      {/* Underwing Pitot Tube under port wing (vertical Z mast recessed into wing skin + forward X probe) */}
      <group position={[pitotX, pitotY, pitotZ]}>
        <mesh position={[0, 0, -0.025]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.006, 0.008, 0.064, 8]} />
          <meshStandardMaterial color="#94a3b8" metalness={0.85} roughness={0.25} />
        </mesh>
        <mesh position={[-0.07, 0, -0.055]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.006, 0.007, 0.15, 8]} />
          <meshStandardMaterial color="#cbd5e1" metalness={0.85} roughness={0.22} />
        </mesh>
      </group>

      {/* Wing Struts */}
      <mesh geometry={leftStrutGeo} castShadow>
        <meshStandardMaterial color="#e2e8f0" metalness={0.32} roughness={0.28} />
      </mesh>
      <mesh geometry={rightStrutGeo} castShadow>
        <meshStandardMaterial color="#e2e8f0" metalness={0.32} roughness={0.28} />
      </mesh>

      {/* Sculpted Propeller & Chrome Spinner */}
      <PropellerAssembly
        anchors={anchors}
        spinEnabled={spinProp && config.propulsionType !== 'glider'}
      />

      {/* Tricycle Landing Gear decoupled from Wing Root X */}
      {!config.retractable_gear && <TricycleLandingGear anchors={anchors} />}

      {/* Spanwise Lift Ribbon */}
      {showLiftRibbon && <LiftRibbon />}

      {/* Telemetry CG (green) and Neutral Point (red) markers */}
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

function DaylightSkyDome() {
  const skyGeo = useMemo(() => {
    const g = new THREE.SphereGeometry(95, 28, 18);
    const pos = g.getAttribute('position');
    const colors = new Float32Array(pos.count * 3);
    const topColor = new THREE.Color('#38bdf8');
    const midColor = new THREE.Color('#bae6fd');
    const horizonColor = new THREE.Color('#e2e8f0');
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const yNorm = Math.max(0, Math.min(1, (pos.getY(i) + 10) / 95));
      if (yNorm < 0.28) {
        tmp.lerpColors(horizonColor, midColor, yNorm / 0.28);
      } else {
        tmp.lerpColors(midColor, topColor, (yNorm - 0.28) / 0.72);
      }
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return g;
  }, []);

  useEffect(() => () => skyGeo.dispose(), [skyGeo]);

  return (
    <mesh geometry={skyGeo}>
      <meshBasicMaterial vertexColors side={THREE.BackSide} fog={false} />
    </mesh>
  );
}

function BayNumberDecal({ position }: { position: [number, number, number] }) {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 96;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, 256, 96);
      ctx.fillStyle = '#eab308';
      ctx.font = 'bold 54px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('BAY 01', 128, 48);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }, []);

  useEffect(() => () => texture.dispose(), [texture]);

  return (
    <mesh
      position={position}
      rotation={[-Math.PI / 2, 0, Math.PI / 2]}
      receiveShadow
    >
      <planeGeometry args={[2.1, 0.8]} />
      <meshBasicMaterial map={texture} transparent opacity={0.9} depthWrite={false} />
    </mesh>
  );
}

function MaintenanceEquipment({ floorY }: { floorY: number }) {
  return (
    <group position={[0.5, floorY, -9.6]}>
      <group position={[-1.4, 0, 0]}>
        <mesh position={[0, 0.54, 0]} receiveShadow>
          <boxGeometry args={[1.35, 0.96, 0.58]} />
          <meshStandardMaterial color="#b91c1c" metalness={0.32} roughness={0.38} />
        </mesh>
        <mesh position={[0, 1.18, -0.04]}>
          <boxGeometry args={[1.28, 0.34, 0.48]} />
          <meshStandardMaterial color="#991b1b" metalness={0.32} roughness={0.38} />
        </mesh>
        {[0.25, 0.43, 0.61, 0.79].map((y) => (
          <mesh key={y} position={[0, y, 0.295]}>
            <boxGeometry args={[1.18, 0.025, 0.015]} />
            <meshStandardMaterial color="#cbd5e1" metalness={0.75} roughness={0.25} />
          </mesh>
        ))}
        {[-0.55, 0.55].map((cx) =>
          [-0.22, 0.22].map((cz) => (
            <mesh key={`${cx}-${cz}`} position={[cx, 0.04, cz]}>
              <cylinderGeometry args={[0.04, 0.04, 0.04, 10]} />
              <meshStandardMaterial color="#1e293b" roughness={0.8} />
            </mesh>
          )),
        )}
      </group>

      <group position={[1.1, 0, -0.1]}>
        <mesh position={[0, 0.88, 0]} receiveShadow>
          <boxGeometry args={[2.1, 0.07, 0.75]} />
          <meshStandardMaterial color="#b48a5a" roughness={0.65} />
        </mesh>
        {[-0.95, 0.95].map((lx) =>
          [-0.32, 0.32].map((lz) => (
            <mesh key={`${lx}-${lz}`} position={[lx, 0.43, lz]}>
              <boxGeometry args={[0.06, 0.86, 0.06]} />
              <meshStandardMaterial color="#334155" metalness={0.5} roughness={0.45} />
            </mesh>
          )),
        )}
      </group>

      <group position={[3.6, 0, 0.8]}>
        <mesh position={[0, 0.44, 0]} receiveShadow>
          <boxGeometry args={[1.1, 0.62, 0.68]} />
          <meshStandardMaterial color="#eab308" metalness={0.25} roughness={0.42} />
        </mesh>
        <mesh position={[0.15, 0.79, 0]}>
          <boxGeometry args={[0.5, 0.08, 0.45]} />
          <meshStandardMaterial color="#1e293b" roughness={0.5} />
        </mesh>
        <mesh position={[-0.78, 0.34, 0]} rotation={[0, 0, -0.45]}>
          <cylinderGeometry args={[0.018, 0.018, 0.72, 8]} />
          <meshStandardMaterial color="#334155" metalness={0.6} roughness={0.4} />
        </mesh>
        {[-0.4, 0.4].map((wx) =>
          [-0.36, 0.36].map((wz) => (
            <mesh
              key={`${wx}-${wz}`}
              position={[wx, 0.11, wz]}
              rotation={[Math.PI / 2, 0, 0]}
            >
              <cylinderGeometry args={[0.11, 0.11, 0.07, 14]} />
              <meshStandardMaterial color="#0f172a" roughness={0.85} />
            </mesh>
          )),
        )}
      </group>

      {[-3.0, 0.0, 2.7, 5.2].map((cx) => (
        <group key={cx} position={[cx, 0, 2.1]}>
          <mesh position={[0, 0.015, 0]} receiveShadow>
            <boxGeometry args={[0.32, 0.03, 0.32]} />
            <meshStandardMaterial color="#ea580c" roughness={0.55} />
          </mesh>
          <mesh position={[0, 0.24, 0]}>
            <coneGeometry args={[0.12, 0.45, 14]} />
            <meshStandardMaterial color="#f97316" roughness={0.5} />
          </mesh>
          <mesh position={[0, 0.29, 0]}>
            <cylinderGeometry args={[0.068, 0.086, 0.09, 14]} />
            <meshStandardMaterial color="#f8fafc" roughness={0.35} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function OpenBayHangar() {
  const roofGroupRef = useRef<THREE.Group>(null);

  const floorY = Z_FLOOR;
  const hangarHalfWidth = 14.5;
  const hangarHeight = 8.6;
  const xDoorPlane = -10.5;
  const xBackWall = 13.5;
  const hangarLength = xBackWall - xDoorPlane;
  const xHangarCenter = 0.5 * (xDoorPlane + xBackWall);
  const trussXs = [-9.5, -4.0, 1.5, 7.0, 12.5];

  useFrame(({ camera }) => {
    if (!roofGroupRef.current) return;
    const horizDist = Math.hypot(camera.position.x - 0.2, camera.position.z);
    const elevAngle = Math.atan2(camera.position.y + 0.5, Math.max(horizDist, 1e-4));
    const occluded = camera.position.y > 5.2 || elevAngle > Math.PI * 0.25;
    roofGroupRef.current.visible = !occluded;
  });

  return (
    <group>
      <DaylightSkyDome />

      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[-45, floorY - 0.012, 0]}
        receiveShadow
      >
        <planeGeometry args={[140, 160]} />
        <meshStandardMaterial color="#94a3b8" roughness={0.88} metalness={0.04} />
      </mesh>

      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[-26, floorY - 0.004, 0]}
        receiveShadow
      >
        <planeGeometry args={[48, 0.22]} />
        <meshStandardMaterial color="#facc15" roughness={0.6} />
      </mesh>
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[-26, floorY - 0.006, 0]}
        receiveShadow
      >
        <planeGeometry args={[48, 0.34]} />
        <meshStandardMaterial color="#1e293b" roughness={0.75} />
      </mesh>

      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[xHangarCenter, floorY - 0.005, 0]}
        receiveShadow
      >
        <planeGeometry args={[hangarLength, hangarHalfWidth * 2]} />
        <meshStandardMaterial color="#7c8a9e" roughness={0.34} metalness={0.14} />
      </mesh>

      <Grid
        position={[xHangarCenter, floorY - 0.002, 0]}
        args={[hangarLength, hangarHalfWidth * 2]}
        cellSize={1.5}
        cellThickness={0.4}
        cellColor="#64748b"
        sectionSize={6}
        sectionThickness={0.8}
        sectionColor="#475569"
        fadeDistance={40}
        fadeStrength={1.2}
      />

      {[-6.8, 6.8].map((zLine) => (
        <mesh
          key={zLine}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0.5, floorY + 0.002, zLine]}
          receiveShadow
        >
          <planeGeometry args={[11.5, 0.14]} />
          <meshBasicMaterial color="#eab308" />
        </mesh>
      ))}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[6.25, floorY + 0.002, 0]}
        receiveShadow
      >
        <planeGeometry args={[0.14, 13.74]} />
        <meshBasicMaterial color="#eab308" />
      </mesh>
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[-2.35, floorY + 0.002, 0]}
        receiveShadow
      >
        <planeGeometry args={[0.14, 1.3]} />
        <meshBasicMaterial color="#eab308" />
      </mesh>
      <BayNumberDecal position={[-6.8, floorY + 0.003, 0]} />

      {[-1, 1].map((side) => (
        <group key={side} position={[xHangarCenter, 0, side * hangarHalfWidth]}>
          <mesh position={[0, floorY + hangarHeight * 0.5, 0]} receiveShadow>
            <boxGeometry args={[hangarLength, hangarHeight, 0.22]} />
            <meshStandardMaterial color="#cbd5e1" roughness={0.68} metalness={0.22} />
          </mesh>
          <mesh position={[0, floorY + 1.1, -side * 0.12]}>
            <boxGeometry args={[hangarLength, 2.2, 0.04]} />
            <meshStandardMaterial color="#475569" roughness={0.65} metalness={0.25} />
          </mesh>
          {[-9, -6, -3, 0, 3, 6, 9].map((rx) => (
            <mesh key={rx} position={[rx, floorY + hangarHeight * 0.5, -side * 0.14]}>
              <boxGeometry args={[0.16, hangarHeight, 0.08]} />
              <meshStandardMaterial color="#94a3b8" roughness={0.55} metalness={0.35} />
            </mesh>
          ))}
        </group>
      ))}

      {trussXs.map((tx) => (
        <group key={tx} position={[tx, 0, 0]}>
          <mesh position={[0, floorY + hangarHeight * 0.5, -hangarHalfWidth + 0.3]}>
            <boxGeometry args={[0.28, hangarHeight, 0.34]} />
            <meshStandardMaterial color="#475569" metalness={0.55} roughness={0.42} />
          </mesh>
          <mesh position={[0, floorY + hangarHeight * 0.5, hangarHalfWidth - 0.3]}>
            <boxGeometry args={[0.28, hangarHeight, 0.34]} />
            <meshStandardMaterial color="#475569" metalness={0.55} roughness={0.42} />
          </mesh>
        </group>
      ))}

      <group position={[xBackWall, 0, 0]}>
        <mesh position={[0, floorY + hangarHeight * 0.5, 0]} receiveShadow>
          <boxGeometry args={[0.25, hangarHeight, hangarHalfWidth * 2]} />
          <meshStandardMaterial color="#cbd5e1" roughness={0.68} metalness={0.22} />
        </mesh>
        <mesh position={[-0.14, floorY + 1.1, 0]}>
          <boxGeometry args={[0.04, 2.2, hangarHalfWidth * 2]} />
          <meshStandardMaterial color="#475569" roughness={0.65} metalness={0.25} />
        </mesh>
      </group>

      {[-1, 1].map((side) => (
        <group key={side} position={[xDoorPlane, 0, side * 12.2]}>
          <mesh position={[0, floorY + hangarHeight * 0.46, 0]}>
            <boxGeometry args={[0.28, hangarHeight * 0.92, 4.6]} />
            <meshStandardMaterial color="#64748b" roughness={0.55} metalness={0.35} />
          </mesh>
          <mesh position={[0, floorY + 1.2, -side * 2.25]}>
            <boxGeometry args={[0.3, 2.2, 0.14]} />
            <meshStandardMaterial color="#eab308" roughness={0.5} />
          </mesh>
        </group>
      ))}

      <group ref={roofGroupRef}>
        <mesh position={[xHangarCenter, floorY + hangarHeight + 0.15, 0]}>
          <boxGeometry args={[hangarLength, 0.22, hangarHalfWidth * 2]} />
          <meshStandardMaterial color="#94a3b8" roughness={0.75} metalness={0.2} />
        </mesh>

        {trussXs.map((tx) => (
          <group key={tx} position={[tx, 0, 0]}>
            <mesh position={[0, floorY + hangarHeight - 0.12, 0]}>
              <boxGeometry args={[0.22, 0.18, hangarHalfWidth * 2]} />
              <meshStandardMaterial color="#475569" metalness={0.55} roughness={0.42} />
            </mesh>
            <mesh position={[0, floorY + hangarHeight - 0.85, 0]}>
              <boxGeometry args={[0.2, 0.14, hangarHalfWidth * 2]} />
              <meshStandardMaterial color="#475569" metalness={0.55} roughness={0.42} />
            </mesh>
            {[-6.5, 0, 6.5].map((lz) => (
              <mesh key={lz} position={[0, floorY + hangarHeight - 0.96, lz]}>
                <boxGeometry args={[0.18, 0.06, 3.8]} />
                <meshStandardMaterial
                  color="#ffffff"
                  emissive="#f8fafc"
                  emissiveIntensity={1.6}
                />
              </mesh>
            ))}
          </group>
        ))}
      </group>

      <MaintenanceEquipment floorY={floorY} />
    </group>
  );
}

function SceneControls({ isTouchDevice }: { isTouchDevice: boolean }) {
  const invalidate = useThree((s) => s.invalidate);
  const config = useAircraftStore((s) => s.config);
  const flight = useAircraftStore((s) => s.flight);
  const output = useAircraftStore((s) => s.output);
  const showCgNp = useAircraftStore((s) => s.showCgNp);
  const showLiftRibbon = useAircraftStore((s) => s.showLiftRibbon);

  useEffect(() => {
    if (isTouchDevice) {
      invalidate();
    }
  }, [
    isTouchDevice,
    invalidate,
    config,
    flight,
    output,
    showCgNp,
    showLiftRibbon,
  ]);

  return (
    <OrbitControls
      target={[0.2, -0.5, 0]}
      enableDamping
      dampingFactor={0.07}
      minDistance={3.2}
      maxDistance={32}
      maxPolarAngle={Math.PI * 0.492}
      onChange={isTouchDevice ? () => invalidate() : undefined}
    />
  );
}

export function AircraftScene() {
  const showCgNp = useAircraftStore((s) => s.showCgNp);
  const setShowCgNp = useAircraftStore((s) => s.setShowCgNp);
  const showLiftRibbon = useAircraftStore((s) => s.showLiftRibbon);
  const setShowLiftRibbon = useAircraftStore((s) => s.setShowLiftRibbon);
  const isTouchDevice = useIsTouchDevice();

  return (
    <div className="relative h-full w-full bg-[#bae6fd]">
      <Canvas
        key={isTouchDevice ? 'touch' : 'desktop'}
        shadows={!isTouchDevice}
        dpr={isTouchDevice ? [1, 1.25] : [1, 2]}
        gl={{ antialias: !isTouchDevice, powerPreference: 'high-performance' }}
        frameloop={isTouchDevice ? 'demand' : 'always'}
        camera={{ position: [-7.8, 3.3, 8.8], fov: 42, near: 0.1, far: 220 }}
      >
        <fog attach="fog" args={['#dbeafe', 38, 120]} />

        <ambientLight intensity={0.45} />
        <hemisphereLight args={['#e0f2fe', '#64748b', 1.15]} />
        <directionalLight
          position={[-20, 14, 10]}
          intensity={2.1}
          color="#fffbeb"
          castShadow={!isTouchDevice}
          shadow-mapSize={[1024, 1024]}
          shadow-camera-left={-12}
          shadow-camera-right={12}
          shadow-camera-top={12}
          shadow-camera-bottom={-12}
          shadow-bias={-0.0004}
        />
        <directionalLight position={[10, 8, -8]} intensity={0.6} color="#e0f2fe" />

        <Environment resolution={128} frames={1}>
          <Lightformer
            form="rect"
            intensity={2.4}
            color="#ffffff"
            position={[0, 8, -4]}
            rotation={[Math.PI / 2, 0, 0]}
            scale={[18, 2.5, 1]}
          />
          <Lightformer
            form="rect"
            intensity={2.4}
            color="#ffffff"
            position={[0, 8, 4]}
            rotation={[Math.PI / 2, 0, 0]}
            scale={[18, 2.5, 1]}
          />
          <Lightformer
            form="rect"
            intensity={2.0}
            color="#bae6fd"
            position={[-16, 4, 0]}
            rotation={[0, Math.PI / 2, 0]}
            scale={[24, 10, 1]}
          />
          <Lightformer
            form="rect"
            intensity={0.85}
            color="#94a3b8"
            position={[0, -4, 0]}
            rotation={[-Math.PI / 2, 0, 0]}
            scale={[26, 26, 1]}
          />
        </Environment>

        <OpenBayHangar />
        <ProceduralCessnaMesh spinProp={!isTouchDevice} />

        <SceneControls isTouchDevice={isTouchDevice} />
      </Canvas>

      <div className="pointer-events-auto absolute top-2 right-2 flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900/85 px-1.5 py-1 text-[11px] text-slate-200 backdrop-blur-md sm:top-3 sm:right-3 sm:gap-2 sm:px-2.5 sm:py-1.5 sm:text-xs">
        <button
          type="button"
          onClick={() => setShowLiftRibbon(!showLiftRibbon)}
          className={`cursor-pointer rounded px-1.5 py-0.5 font-medium transition sm:px-2 sm:py-1 ${
            showLiftRibbon
              ? 'bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/40'
              : 'bg-slate-800 text-slate-400 hover:text-slate-200'
          }`}
        >
          Lift Ribbon
        </button>
        <button
          type="button"
          onClick={() => setShowCgNp(!showCgNp)}
          className={`cursor-pointer rounded px-1.5 py-0.5 font-medium transition sm:px-2 sm:py-1 ${
            showCgNp
              ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40'
              : 'bg-slate-800 text-slate-400 hover:text-slate-200'
          }`}
        >
          CG / NP
        </button>
        {showCgNp && (
          <div className="hidden items-center gap-2.5 border-l border-slate-700 pl-2.5 sm:flex">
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
