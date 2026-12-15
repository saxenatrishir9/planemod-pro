import {
  Environment,
  Grid,
  Lightformer,
  Line,
  OrbitControls,
} from '@react-three/drei';
import { Canvas, useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import * as THREE from 'three';
import type { AircraftConfig, FlightState, PresetId } from '../physics/types.ts';
import {
  useAircraftStore,
  type ViewMode,
} from '../store/useAircraftStore.ts';
import { useIsTouchDevice } from '../ui/useDeviceFlags.ts';
import { FlightEnvironment } from './FlightEnvironment.tsx';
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
  computePropellerDisplayState,
  getPropVisualSpec,
} from './propellerModel.ts';
import {
  buildControlSurfaceSeamsGeometry,
  buildHTailBundle,
  buildMainWingBundle,
  buildSubtleWingPylonGeometry,
  buildVTailBundle,
  buildWingRootFilletGeometry,
  getWingTipNavLightPos,
} from './wingGeometry.ts';

const PROP_DISC_DIAMETER_M: Partial<Record<PresetId, number>> = {
  c172s: 1.9,
  sr22: 1.98,
  velis_electro: 1.64,
};

function getPropDiscRadius(presetId: PresetId, fallbackTipRadius: number): number {
  const diameter = PROP_DISC_DIAMETER_M[presetId];
  return diameter !== undefined ? diameter * 0.5 : fallbackTipRadius;
}

/**
 * Compute alias-safe visual shaft angular velocity [rad/s] for the animated 3D propeller.
 * - Hangar: brisk idle spin (~8-12 rad/s) so blade pitch twist remains legible.
 * - Flight: ~30-42 rad/s (2-blade) and ~22-32 rad/s (3-blade) below 60 Hz Nyquist aliasing.
 */
function computeAnimatedPropOmega(
  config: AircraftConfig,
  flight: FlightState,
  viewMode: ViewMode,
  propBlades: number,
): number {
  if (config.propulsionType === 'glider' || propBlades <= 0) {
    return 0;
  }

  const isThreeBlade = propBlades >= 3;
  if (config.propulsionType === 'constant_speed') {
    if (viewMode === 'hangar') {
      return 10.0;
    }
    return isThreeBlade ? 27.5 : 36.5;
  }

  const presetId: PresetId = config.presetId ?? 'c172s';
  const vNorm = Math.min(1.0, Math.max(0.0, (flight.airspeed_ms - 15.0) / 85.0));
  const pRef = presetId === 'velis_electro' ? 57600.0 : 134226.0;
  const pRatio = Math.max(0.1, config.max_power_sl_w / pRef);
  const pNorm = Math.min(1.0, Math.max(0.0, (Math.pow(pRatio, 0.25) - 0.55) / 0.85));
  const loadFactor = 0.72 * vNorm + 0.28 * pNorm;

  if (viewMode === 'hangar') {
    return 8.0 + loadFactor * 4.0;
  }
  return isThreeBlade ? 22.0 + loadFactor * 10.0 : 30.0 + loadFactor * 12.0;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1.0, Math.max(0.0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3.0 - 2.0 * t);
}

/**
 * Procedural radial prop-blur CanvasTexture with feathered dark swept-blade streaks
 * and a faint high-contrast tip ring matching the aircraft's blade & tip palette.
 */
function buildPropBlurTexture(
  propBlades: number,
  bladeColor: string,
  tipColor: string,
): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const half = size * 0.5;
    const rMax = half - 2;
    const blades = Math.max(1, propBlades);

    const bladeRgb = new THREE.Color(bladeColor);
    const tipRgb = new THREE.Color(tipColor);
    const srgbBlade = new THREE.Color();
    const srgbTip = new THREE.Color();
    bladeRgb.getRGB(srgbBlade, THREE.SRGBColorSpace);
    tipRgb.getRGB(srgbTip, THREE.SRGBColorSpace);

    const twoPi = Math.PI * 2.0;

    for (let y = 0; y < size; y++) {
      const dy = (y + 0.5 - half) / rMax;
      for (let x = 0; x < size; x++) {
        const dx = (x + 0.5 - half) / rMax;
        const r = Math.hypot(dx, dy);
        const idx = (y * size + x) * 4;

        if (r >= 1.0 || r <= 0.12) {
          data[idx + 3] = 0;
          continue;
        }

        const theta = Math.atan2(dy, dx);
        const thetaSwept = theta - 0.22 * r * r;
        const phase =
          (((thetaSwept * blades) % twoPi) + twoPi) % twoPi;
        const signedDelta = phase <= Math.PI ? phase : phase - twoPi;
        const featherWidth = signedDelta >= 0 ? 0.92 : 0.62;
        const streak = Math.exp(
          -Math.pow(signedDelta / featherWidth, 2.0),
        );

        const innerFade = smoothstep(0.14, 0.28, r);
        const outerFade = 1.0 - smoothstep(0.92, 1.0, r);
        const radialEnv = innerFade * outerFade;
        const radialRipple = 0.9 + 0.1 * Math.sin(r * 38.0);

        const darkAlpha = radialEnv * (0.045 + 0.25 * streak) * radialRipple;

        const tipBand = Math.exp(-Math.pow((r - 0.91) / 0.026, 2.0));
        const tipAlpha = tipBand * outerFade * (0.2 + 0.14 * streak);

        const totalAlpha = Math.min(
          0.95,
          darkAlpha + tipAlpha * (1.0 - darkAlpha),
        );

        if (totalAlpha <= 0.002) {
          data[idx + 3] = 0;
          continue;
        }

        const tipWeight = tipAlpha / totalAlpha;
        const outR = srgbBlade.r * (1.0 - tipWeight) + srgbTip.r * tipWeight;
        const outG = srgbBlade.g * (1.0 - tipWeight) + srgbTip.g * tipWeight;
        const outB = srgbBlade.b * (1.0 - tipWeight) + srgbTip.b * tipWeight;

        data[idx] = Math.round(outR * 255);
        data[idx + 1] = Math.round(outG * 255);
        data[idx + 2] = Math.round(outB * 255);
        data[idx + 3] = Math.round(totalAlpha * 255);
      }
    }

    ctx.putImageData(img, 0, 0);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function PropellerAssembly({
  anchors,
  presetId,
  viewMode,
  spinEnabled,
  omegaRadPerSec,
  twistOffsetRad,
  propBlades,
  tipRadius,
  scimitar,
  spinnerColor,
  spinnerMetalness,
  bladeColor,
  tipColor,
}: {
  anchors: FuselageAnchors;
  presetId: PresetId;
  viewMode: ViewMode;
  spinEnabled: boolean;
  omegaRadPerSec: number;
  twistOffsetRad: number;
  propBlades: number;
  tipRadius: number;
  scimitar: boolean;
  spinnerColor: string;
  spinnerMetalness: number;
  bladeColor: string;
  tipColor: string;
}) {
  const rotorRef = useRef<THREE.Group>(null);
  const blurDiscRef = useRef<THREE.Group>(null);
  const blurDiscMeshRef = useRef<THREE.Mesh>(null);
  const blurFadeRef = useRef(0);
  const isFlightMode = viewMode === 'flight';

  const { spinnerPos, spinnerRadius, spinnerLength, spinnerExponent, propHubX } =
    anchors;
  const discRadius = getPropDiscRadius(presetId, tipRadius);

  const spinnerGeo = useMemo(
    () => buildSpinnerGeometry(spinnerRadius, spinnerLength, spinnerExponent),
    [spinnerRadius, spinnerLength, spinnerExponent],
  );
  const bladeGeo = useMemo(
    () => buildPropBladeGeometry(tipRadius, scimitar),
    [tipRadius, scimitar],
  );
  const bladeMaterials = useMemo(() => {
    const bladeOpacity = isFlightMode ? 0.4 : 1.0;
    const black = new THREE.MeshStandardMaterial({
      color: bladeColor,
      metalness: 0.35,
      roughness: 0.38,
      transparent: isFlightMode,
      opacity: bladeOpacity,
      depthWrite: !isFlightMode,
    });
    const whiteTip = new THREE.MeshStandardMaterial({
      color: tipColor,
      metalness: 0.15,
      roughness: 0.25,
      transparent: isFlightMode,
      opacity: bladeOpacity,
      depthWrite: !isFlightMode,
    });
    return [black, whiteTip];
  }, [bladeColor, tipColor, isFlightMode]);

  const blurDiscGeo = useMemo(
    () => new THREE.CircleGeometry(discRadius, 64),
    [discRadius],
  );
  const blurDiscTex = useMemo(
    () => buildPropBlurTexture(propBlades, bladeColor, tipColor),
    [propBlades, bladeColor, tipColor],
  );
  const blurDiscMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: blurDiscTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    [blurDiscTex],
  );

  useEffect(() => () => spinnerGeo.dispose(), [spinnerGeo]);
  useEffect(() => () => bladeGeo.dispose(), [bladeGeo]);
  useEffect(
    () => () => {
      bladeMaterials[0].dispose();
      bladeMaterials[1].dispose();
    },
    [bladeMaterials],
  );
  useEffect(() => () => blurDiscGeo.dispose(), [blurDiscGeo]);
  useEffect(() => () => blurDiscTex.dispose(), [blurDiscTex]);
  useEffect(() => () => blurDiscMat.dispose(), [blurDiscMat]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    if (spinEnabled && rotorRef.current) {
      rotorRef.current.rotation.x += dt * omegaRadPerSec;
    }
    const mat = blurDiscMeshRef.current?.material;
    if (isFlightMode) {
      blurFadeRef.current = Math.min(1.0, blurFadeRef.current + dt * 5.0);
      if (spinEnabled && blurDiscRef.current) {
        blurDiscRef.current.rotation.x += dt * 4.2;
      }
      if (mat instanceof THREE.MeshBasicMaterial) {
        const shimmer = 0.92 + 0.08 * Math.sin(state.clock.elapsedTime * 21.0);
        mat.opacity = blurFadeRef.current * 0.95 * shimmer;
      }
    } else if (blurFadeRef.current !== 0) {
      blurFadeRef.current = 0;
      if (mat instanceof THREE.MeshBasicMaterial) {
        mat.opacity = 0;
      }
    }
  });

  const relHubX = propHubX - spinnerPos[0];
  const bladeAngles = useMemo(
    () =>
      Array.from({ length: propBlades }, (_, i) => (2 * Math.PI * i) / propBlades),
    [propBlades],
  );

  return (
    <group position={spinnerPos}>
      {/* Spinner recessed inside front cowling */}
      <mesh geometry={spinnerGeo} castShadow>
        <meshStandardMaterial
          color={spinnerColor}
          metalness={spinnerMetalness}
          roughness={0.16}
        />
      </mesh>

      {/* Procedural motion-blur prop disc (visible in In-Flight mode only) */}
      <group
        ref={blurDiscRef}
        position={[relHubX, 0, 0]}
        visible={isFlightMode}
      >
        <mesh
          ref={blurDiscMeshRef}
          geometry={blurDiscGeo}
          material={blurDiscMat}
          rotation={[0, Math.PI / 2, 0]}
          renderOrder={1}
        />
      </group>

      <group ref={rotorRef} position={[relHubX, 0, 0]}>
        {bladeAngles.map((ang) => (
          <group key={ang} rotation={[ang, 0, 0]}>
            {/* Twist blade cleanly around its radial/spanwise +Z axis inside hub */}
            <mesh
              geometry={bladeGeo}
              material={bladeMaterials}
              rotation={[0, 0, twistOffsetRad]}
              castShadow={!isFlightMode}
            />
          </group>
        ))}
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

      {/* Main wheels, boarding steps & brakes */}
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

function buildSr22TeardropPantGeometry(noseWheelRadius: number): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [];
  const steps = 24;
  const xFront = -0.24;
  const length = 0.64; // [-0.24 .. +0.40]: rounded front into sleek horizontal teardrop tail
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const xLocal = xFront + t * length;
    const r =
      noseWheelRadius * 1.03 * Math.sin(Math.PI * Math.pow(t, 0.6));
    pts.push(new THREE.Vector2(Math.max(0.0, r), xLocal));
  }
  const geom = new THREE.LatheGeometry(pts, 24);
  geom.rotateZ(-Math.PI / 2);
  geom.scale(1.0, 0.68, 1.02);
  geom.computeVertexNormals();
  return geom;
}

function Sr22FairedGear({ anchors }: { anchors: FuselageAnchors }) {
  const {
    noseGearTopPos,
    noseWheelCenterPos,
    mainGearTopLeftPos,
    mainGearTopRightPos,
    mainWheelLeftCenterPos,
    mainWheelRightCenterPos,
    mainWheelRadius,
    noseWheelRadius,
  } = anchors;

  const { leftMainStrut, rightMainStrut, noseStrut, nosePantGeo } = useMemo(() => {
    const endX = noseWheelCenterPos[0] + 0.095;
    const endZ = noseWheelCenterPos[2] + 0.05;
    const topZ = noseGearTopPos[2] + 0.02;
    const dz = Math.max(0.35, topZ - endZ);
    // Clean, straight ~37 deg forward-raked diagonal tubular strut exiting under the firewall
    const topX = endX + Math.min(0.75, Math.max(0.28, dz * 0.75));

    return {
      leftMainStrut: buildStrutGeometry(
        mainGearTopLeftPos,
        [
          mainWheelLeftCenterPos[0],
          mainWheelLeftCenterPos[1],
          mainWheelLeftCenterPos[2] + 0.04,
        ],
        0.036,
        0.028,
        1.75,
      ),
      rightMainStrut: buildStrutGeometry(
        mainGearTopRightPos,
        [
          mainWheelRightCenterPos[0],
          mainWheelRightCenterPos[1],
          mainWheelRightCenterPos[2] + 0.04,
        ],
        0.036,
        0.028,
        1.75,
      ),
      noseStrut: buildStrutGeometry(
        [topX, noseGearTopPos[1], topZ],
        [endX, noseWheelCenterPos[1], endZ],
        0.027,
        0.022,
        1.35,
      ),
      nosePantGeo: buildSr22TeardropPantGeometry(noseWheelRadius),
    };
  }, [
    mainGearTopLeftPos,
    mainGearTopRightPos,
    mainWheelLeftCenterPos,
    mainWheelRightCenterPos,
    noseGearTopPos,
    noseWheelCenterPos,
    noseWheelRadius,
  ]);

  useEffect(
    () => () => {
      leftMainStrut.dispose();
      rightMainStrut.dispose();
      noseStrut.dispose();
      nosePantGeo.dispose();
    },
    [leftMainStrut, rightMainStrut, noseStrut, nosePantGeo],
  );

  const mainWheels: Array<{ side: -1 | 1; center: [number, number, number] }> = [
    { side: -1, center: mainWheelLeftCenterPos },
    { side: 1, center: mainWheelRightCenterPos },
  ];

  return (
    <group>
      <mesh geometry={leftMainStrut} castShadow>
        <meshStandardMaterial color="#f8fafc" metalness={0.14} roughness={0.25} />
      </mesh>
      <mesh geometry={rightMainStrut} castShadow>
        <meshStandardMaterial color="#f8fafc" metalness={0.14} roughness={0.25} />
      </mesh>
      <mesh geometry={noseStrut} castShadow>
        <meshStandardMaterial color="#f8fafc" metalness={0.18} roughness={0.26} />
      </mesh>

      {/* Main teardrop fiberglass wheel pants */}
      {mainWheels.map(({ side, center }) => (
        <group key={side} position={center}>
          <mesh position={[0.04, 0, 0.03]} scale={[2.45, 0.72, 1.0]} castShadow>
            <sphereGeometry args={[mainWheelRadius * 0.96, 20, 14]} />
            <meshStandardMaterial color="#f1f5f9" metalness={0.14} roughness={0.22} />
          </mesh>
          <mesh position={[0.05, 0, 0.045]} scale={[2.1, 0.75, 0.22]}>
            <sphereGeometry args={[mainWheelRadius * 0.96, 16, 10]} />
            <meshStandardMaterial color="#1d4ed8" metalness={0.32} roughness={0.24} />
          </mesh>
          <mesh castShadow>
            <cylinderGeometry
              args={[mainWheelRadius, mainWheelRadius, 0.09, 20]}
            />
            <meshStandardMaterial color="#111827" roughness={0.85} />
          </mesh>
        </group>
      ))}

      {/* Sleek elongated horizontal teardrop nose wheel pant */}
      <group position={noseWheelCenterPos}>
        <mesh geometry={nosePantGeo} position={[0, 0, 0.028]} castShadow>
          <meshStandardMaterial color="#f1f5f9" metalness={0.14} roughness={0.22} />
        </mesh>
        <mesh position={[0.04, 0, 0.042]} scale={[2.15, 0.71, 0.2]}>
          <sphereGeometry args={[noseWheelRadius * 0.96, 14, 10]} />
          <meshStandardMaterial color="#1d4ed8" metalness={0.32} roughness={0.24} />
        </mesh>
        <mesh castShadow>
          <cylinderGeometry
            args={[noseWheelRadius, noseWheelRadius, 0.075, 18]}
          />
          <meshStandardMaterial color="#111827" roughness={0.85} />
        </mesh>
      </group>
    </group>
  );
}

function Ask21MonowheelGear({ anchors }: { anchors: FuselageAnchors }) {
  const {
    noseWheelCenterPos,
    mainWheelLeftCenterPos,
    tailWheelPos,
    mainWheelRadius,
    noseWheelRadius,
  } = anchors;

  return (
    <group>
      {/* Tiny fixed nose wheel tucked under front cockpit belly */}
      <group position={noseWheelCenterPos}>
        <mesh position={[0, 0, 0.03]} scale={[1.7, 0.85, 0.85]}>
          <sphereGeometry args={[noseWheelRadius * 0.85, 14, 10]} />
          <meshStandardMaterial color="#ffffff" metalness={0.1} roughness={0.24} />
        </mesh>
        <mesh castShadow>
          <cylinderGeometry
            args={[noseWheelRadius, noseWheelRadius, 0.055, 18]}
          />
          <meshStandardMaterial color="#111827" roughness={0.86} />
        </mesh>
        <mesh>
          <cylinderGeometry args={[0.034, 0.034, 0.06, 12]} />
          <meshStandardMaterial color="#cbd5e1" metalness={0.65} roughness={0.3} />
        </mesh>
      </group>

      {/* Single central main monowheel half-recessed into sleek belly fairing */}
      <group position={mainWheelLeftCenterPos}>
        <mesh position={[0.02, 0, 0.075]} scale={[2.3, 0.82, 0.95]} castShadow>
          <sphereGeometry args={[mainWheelRadius * 0.95, 20, 14]} />
          <meshStandardMaterial color="#ffffff" metalness={0.1} roughness={0.22} />
        </mesh>
        <mesh castShadow>
          <cylinderGeometry
            args={[mainWheelRadius, mainWheelRadius, 0.09, 22]}
          />
          <meshStandardMaterial color="#111827" roughness={0.86} />
        </mesh>
        <mesh>
          <cylinderGeometry args={[0.072, 0.072, 0.096, 16]} />
          <meshStandardMaterial color="#cbd5e1" metalness={0.65} roughness={0.3} />
        </mesh>
      </group>

      {/* Tiny tail wheel tucked beneath tailboom / rudder base */}
      <group position={tailWheelPos}>
        <mesh position={[0, 0, 0.025]} scale={[1.8, 0.75, 0.9]}>
          <sphereGeometry args={[0.046, 12, 10]} />
          <meshStandardMaterial color="#ffffff" metalness={0.1} roughness={0.24} />
        </mesh>
        <mesh castShadow>
          <cylinderGeometry args={[0.046, 0.046, 0.036, 16]} />
          <meshStandardMaterial color="#111827" roughness={0.86} />
        </mesh>
      </group>
    </group>
  );
}

function VelisBareGear({ anchors }: { anchors: FuselageAnchors }) {
  const {
    noseGearTopPos,
    noseWheelCenterPos,
    mainGearTopLeftPos,
    mainGearTopRightPos,
    mainWheelLeftCenterPos,
    mainWheelRightCenterPos,
    mainWheelRadius,
    noseWheelRadius,
  } = anchors;

  const forkCrownZ = noseWheelRadius + 0.025;

  const { leftMainStrut, rightMainStrut, noseStrut } = useMemo(
    () => ({
      leftMainStrut: buildStrutGeometry(
        mainGearTopLeftPos,
        mainWheelLeftCenterPos,
        0.036,
        0.024,
        2.1,
      ),
      rightMainStrut: buildStrutGeometry(
        mainGearTopRightPos,
        mainWheelRightCenterPos,
        0.036,
        0.024,
        2.1,
      ),
      noseStrut: buildStrutGeometry(
        noseGearTopPos,
        [
          noseWheelCenterPos[0],
          noseWheelCenterPos[1],
          noseWheelCenterPos[2] + forkCrownZ,
        ],
        0.028,
        0.022,
        1.35,
      ),
    }),
    [
      mainGearTopLeftPos,
      mainGearTopRightPos,
      mainWheelLeftCenterPos,
      mainWheelRightCenterPos,
      noseGearTopPos,
      noseWheelCenterPos,
      forkCrownZ,
    ],
  );

  useEffect(
    () => () => {
      leftMainStrut.dispose();
      rightMainStrut.dispose();
      noseStrut.dispose();
    },
    [leftMainStrut, rightMainStrut, noseStrut],
  );

  return (
    <group>
      {/* Stout white-painted composite main gear legs */}
      <mesh geometry={leftMainStrut} castShadow>
        <meshStandardMaterial color="#f8fafc" metalness={0.14} roughness={0.24} />
      </mesh>
      <mesh geometry={rightMainStrut} castShadow>
        <meshStandardMaterial color="#f8fafc" metalness={0.14} roughness={0.24} />
      </mesh>

      {/* Short, stout white-painted angled nose strut */}
      <mesh geometry={noseStrut} castShadow>
        <meshStandardMaterial color="#f8fafc" metalness={0.14} roughness={0.24} />
      </mesh>

      {/* Compact bare exposed main tires */}
      {[mainWheelLeftCenterPos, mainWheelRightCenterPos].map((wheel, idx) => (
        <group key={idx} position={wheel}>
          <mesh castShadow>
            <cylinderGeometry
              args={[mainWheelRadius, mainWheelRadius, 0.09, 20]}
            />
            <meshStandardMaterial color="#111827" roughness={0.85} />
          </mesh>
          <mesh>
            <cylinderGeometry args={[0.072, 0.072, 0.096, 16]} />
            <meshStandardMaterial color="#cbd5e1" metalness={0.72} roughness={0.28} />
          </mesh>
          <mesh>
            <cylinderGeometry args={[0.024, 0.024, 0.106, 12]} />
            <meshStandardMaterial color="#475569" metalness={0.68} roughness={0.32} />
          </mesh>
        </group>
      ))}

      {/* White-painted nose wheel fork + compact bare exposed nose tire */}
      <group position={noseWheelCenterPos}>
        <mesh position={[0, 0, forkCrownZ]} castShadow>
          <boxGeometry args={[0.044, 0.114, 0.028]} />
          <meshStandardMaterial color="#f8fafc" metalness={0.14} roughness={0.26} />
        </mesh>
        {[-0.049, 0.049].map((fy) => (
          <mesh key={fy} position={[0, fy, forkCrownZ * 0.5]} castShadow>
            <boxGeometry args={[0.036, 0.016, forkCrownZ + 0.008]} />
            <meshStandardMaterial color="#f8fafc" metalness={0.14} roughness={0.26} />
          </mesh>
        ))}
        <mesh castShadow>
          <cylinderGeometry
            args={[noseWheelRadius, noseWheelRadius, 0.072, 20]}
          />
          <meshStandardMaterial color="#111827" roughness={0.85} />
        </mesh>
        <mesh>
          <cylinderGeometry args={[0.056, 0.056, 0.078, 16]} />
          <meshStandardMaterial color="#cbd5e1" metalness={0.72} roughness={0.28} />
        </mesh>
        <mesh>
          <cylinderGeometry args={[0.02, 0.02, 0.116, 12]} />
          <meshStandardMaterial color="#475569" metalness={0.68} roughness={0.32} />
        </mesh>
      </group>
    </group>
  );
}

function WheelChocks({ anchors }: { anchors: FuselageAnchors }) {
  const {
    presetId,
    mainWheelLeftCenterPos,
    mainWheelRightCenterPos,
    mainWheelRadius,
    zLocalFloor,
  } = anchors;
  const wheels =
    presetId === 'ask21'
      ? [mainWheelLeftCenterPos]
      : [mainWheelLeftCenterPos, mainWheelRightCenterPos];
  const chockOffset = mainWheelRadius * 0.74 + 0.045;
  const chockH = presetId === 'sr22' ? 0.042 : 0.062;
  const chockW = presetId === 'ask21' ? 0.12 : 0.135;

  return (
    <group>
      {wheels.map((w, wIdx) =>
        [-chockOffset, chockOffset].map((dx, cIdx) => (
          <group
            key={`${wIdx}-${cIdx}`}
            position={[w[0] + dx, w[1], zLocalFloor]}
          >
            {/* Dark rubber base pad */}
            <mesh position={[0, 0, 0.008]} castShadow>
              <boxGeometry args={[0.088, chockW, 0.016]} />
              <meshStandardMaterial color="#0f172a" roughness={0.9} />
            </mesh>
            {/* High-visibility yellow chock body */}
            <mesh position={[0, 0, 0.016 + (chockH - 0.016) * 0.5]} castShadow>
              <boxGeometry args={[0.074, chockW * 0.9, chockH - 0.016]} />
              <meshStandardMaterial color="#eab308" roughness={0.52} />
            </mesh>
          </group>
        )),
      )}
    </group>
  );
}

function TelemetryMarker({
  x,
  zCenterline,
  zFloor = Z_FLOOR,
  color,
  showFloorDrop = true,
}: {
  x: number;
  zCenterline: number;
  zFloor?: number;
  color: string;
  showFloorDrop?: boolean;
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
      {showFloorDrop && (
        <>
          <Line
            points={[
              [x, 0, zCenterline],
              [x, 0, zFloor],
            ]}
            color={color}
            lineWidth={1.6}
            dashed
            dashSize={0.12}
            gapSize={0.07}
            transparent
            opacity={0.9}
          />
          <mesh position={[x, 0, zFloor + 0.005]} renderOrder={10}>
            <ringGeometry args={[0.09, 0.135, 24]} />
            <meshBasicMaterial
              color={color}
              transparent
              opacity={0.9}
              side={THREE.DoubleSide}
            />
          </mesh>
        </>
      )}
    </group>
  );
}

function GhostAirframe() {
  const pinnedGhost = useAircraftStore((s) => s.pinnedGhost);
  const viewMode = useAircraftStore((s) => s.viewMode);

  const ghostConfig = pinnedGhost?.config ?? null;
  const ghostFlight = pinnedGhost?.flight ?? null;

  const {
    wingBodyGeo,
    wingTipAccentGeo,
    flapsGeo,
    aileronsGeo,
    pylonGeo,
    rootFilletGeo,
    hStabGeo,
    elevatorsGeo,
    vFinGeo,
    vFinAccentGeo,
    rudderGeo,
    rudderAccentGeo,
    ventralFinGeo,
    fuselageGeo,
    leftStrutGeo,
    rightStrutGeo,
    spinnerGeo,
    anchors,
  } = useMemo(() => {
    if (!ghostConfig) {
      return {
        wingBodyGeo: null,
        wingTipAccentGeo: null,
        flapsGeo: null,
        aileronsGeo: null,
        pylonGeo: null,
        rootFilletGeo: null,
        hStabGeo: null,
        elevatorsGeo: null,
        vFinGeo: null,
        vFinAccentGeo: null,
        rudderGeo: null,
        rudderAccentGeo: null,
        ventralFinGeo: null,
        fuselageGeo: null,
        leftStrutGeo: null,
        rightStrutGeo: null,
        spinnerGeo: null,
        anchors: null,
      };
    }

    const mainWing = buildMainWingBundle(ghostConfig);
    const hTail = buildHTailBundle(ghostConfig);
    const vTail = buildVTailBundle(ghostConfig);
    const fusGeo = buildFuselageGeometry(ghostConfig);
    const a = getFuselageAnchors(ghostConfig);
    const struts = getWingStrutEndpoints(ghostConfig);
    const spinGeo =
      ghostConfig.propulsionType !== 'glider'
        ? buildSpinnerGeometry(a.spinnerRadius, a.spinnerLength, a.spinnerExponent)
        : null;

    // Dispose unused sub-geometries from bundles immediately
    mainWing.flapTracksGeo.dispose();
    hTail.trimTabGeo.dispose();

    return {
      wingBodyGeo: mainWing.wingBodyGeo,
      wingTipAccentGeo: mainWing.wingTipAccentGeo,
      flapsGeo: mainWing.flapsGeo,
      aileronsGeo: mainWing.aileronsGeo,
      pylonGeo: buildSubtleWingPylonGeometry(ghostConfig),
      rootFilletGeo: buildWingRootFilletGeometry(ghostConfig),
      hStabGeo: hTail.hStabGeo,
      elevatorsGeo: hTail.elevatorsGeo,
      vFinGeo: vTail.vFinGeo,
      vFinAccentGeo: vTail.vFinAccentGeo,
      rudderGeo: vTail.rudderGeo,
      rudderAccentGeo: vTail.rudderAccentGeo,
      ventralFinGeo: vTail.ventralFinGeo,
      fuselageGeo: fusGeo,
      leftStrutGeo: struts
        ? buildStrutGeometry(struts.left[0], struts.left[1], 0.022, 0.022, 1.7)
        : null,
      rightStrutGeo: struts
        ? buildStrutGeometry(struts.right[0], struts.right[1], 0.022, 0.022, 1.7)
        : null,
      spinnerGeo: spinGeo,
      anchors: a,
    };
  }, [ghostConfig]);

  const showGhostGear = Boolean(
    ghostConfig && (viewMode === 'hangar' || !ghostConfig.retractable_gear),
  );

  const { leftGearGeo, rightGearGeo, noseGearGeo } = useMemo(() => {
    if (!showGhostGear || !ghostConfig || !anchors) {
      return { leftGearGeo: null, rightGearGeo: null, noseGearGeo: null };
    }
    if (ghostConfig.presetId === 'ask21') {
      return { leftGearGeo: null, rightGearGeo: null, noseGearGeo: null };
    }
    return {
      leftGearGeo: buildStrutGeometry(
        anchors.mainGearTopLeftPos,
        anchors.mainWheelLeftCenterPos,
        0.028,
        0.022,
        1.7,
      ),
      rightGearGeo: buildStrutGeometry(
        anchors.mainGearTopRightPos,
        anchors.mainWheelRightCenterPos,
        0.028,
        0.022,
        1.7,
      ),
      noseGearGeo: buildStrutGeometry(
        anchors.noseGearTopPos,
        anchors.noseWheelCenterPos,
        0.024,
        0.02,
        1.2,
      ),
    };
  }, [showGhostGear, ghostConfig, anchors]);

  const { ghostSolidMat, ghostWireMat } = useMemo(
    () => ({
      ghostSolidMat: new THREE.MeshBasicMaterial({
        color: '#22d3ee',
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      }),
      ghostWireMat: new THREE.MeshBasicMaterial({
        color: '#38bdf8',
        wireframe: true,
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
      }),
    }),
    [],
  );

  useEffect(
    () => () => {
      wingBodyGeo?.dispose();
      wingTipAccentGeo?.dispose();
      flapsGeo?.dispose();
      aileronsGeo?.dispose();
      pylonGeo?.dispose();
      rootFilletGeo?.dispose();
      hStabGeo?.dispose();
      elevatorsGeo?.dispose();
      vFinGeo?.dispose();
      vFinAccentGeo?.dispose();
      rudderGeo?.dispose();
      rudderAccentGeo?.dispose();
      ventralFinGeo?.dispose();
      fuselageGeo?.dispose();
      leftStrutGeo?.dispose();
      rightStrutGeo?.dispose();
      spinnerGeo?.dispose();
    },
    [
      wingBodyGeo,
      wingTipAccentGeo,
      flapsGeo,
      aileronsGeo,
      pylonGeo,
      rootFilletGeo,
      hStabGeo,
      elevatorsGeo,
      vFinGeo,
      vFinAccentGeo,
      rudderGeo,
      rudderAccentGeo,
      ventralFinGeo,
      fuselageGeo,
      leftStrutGeo,
      rightStrutGeo,
      spinnerGeo,
    ],
  );

  useEffect(
    () => () => {
      leftGearGeo?.dispose();
      rightGearGeo?.dispose();
      noseGearGeo?.dispose();
    },
    [leftGearGeo, rightGearGeo, noseGearGeo],
  );

  useEffect(
    () => () => {
      ghostSolidMat.dispose();
      ghostWireMat.dispose();
    },
    [ghostSolidMat, ghostWireMat],
  );

  if (!ghostConfig || !ghostFlight || !anchors || !wingBodyGeo || !fuselageGeo) {
    return null;
  }

  const zCenterline = -0.6;
  const zGroupDropY = Z_FLOOR - anchors.zLocalFloor;
  const ghostAlphaRad =
    (Math.max(-12, Math.min(18, ghostFlight.alpha_deg)) * Math.PI) / 180;

  const groupPosition: [number, number, number] =
    viewMode === 'flight' ? [0, -0.35, 0] : [-3.3, zGroupDropY, 0];
  const pitchRotY = viewMode === 'flight' ? ghostAlphaRad : 0;
  const innerOffset: [number, number, number] =
    viewMode === 'flight' ? [-ghostConfig.x_cg_m, 0, -zCenterline] : [0, 0, 0];

  const mainWheels =
    ghostConfig.presetId === 'ask21'
      ? [anchors.mainWheelLeftCenterPos]
      : [anchors.mainWheelLeftCenterPos, anchors.mainWheelRightCenterPos];

  return (
    <group
      position={groupPosition}
      rotation={[-Math.PI / 2, 0, 0]}
      scale={[1.003, 1.003, 1.003]}
    >
      <group rotation={[0, pitchRotY, 0]}>
        <group position={innerOffset}>
          <mesh geometry={wingBodyGeo} material={ghostSolidMat} />
          <mesh geometry={wingBodyGeo} material={ghostWireMat} />
          {wingTipAccentGeo && (
            <mesh geometry={wingTipAccentGeo} material={ghostSolidMat} />
          )}
          {rootFilletGeo && (
            <mesh geometry={rootFilletGeo} material={ghostSolidMat} />
          )}
          {flapsGeo && <mesh geometry={flapsGeo} material={ghostSolidMat} />}
          {aileronsGeo && <mesh geometry={aileronsGeo} material={ghostSolidMat} />}
          {pylonGeo && <mesh geometry={pylonGeo} material={ghostSolidMat} />}
          {hStabGeo && <mesh geometry={hStabGeo} material={ghostSolidMat} />}
          {hStabGeo && <mesh geometry={hStabGeo} material={ghostWireMat} />}
          {elevatorsGeo && <mesh geometry={elevatorsGeo} material={ghostSolidMat} />}
          {vFinGeo && <mesh geometry={vFinGeo} material={ghostSolidMat} />}
          {vFinGeo && <mesh geometry={vFinGeo} material={ghostWireMat} />}
          {vFinAccentGeo && (
            <mesh geometry={vFinAccentGeo} material={ghostSolidMat} />
          )}
          {rudderGeo && <mesh geometry={rudderGeo} material={ghostSolidMat} />}
          {rudderAccentGeo && (
            <mesh geometry={rudderAccentGeo} material={ghostSolidMat} />
          )}
          {ventralFinGeo && (
            <mesh geometry={ventralFinGeo} material={ghostSolidMat} />
          )}
          <mesh geometry={fuselageGeo} material={ghostSolidMat} />
          <mesh geometry={fuselageGeo} material={ghostWireMat} />
          {leftStrutGeo && <mesh geometry={leftStrutGeo} material={ghostSolidMat} />}
          {rightStrutGeo && <mesh geometry={rightStrutGeo} material={ghostSolidMat} />}
          {spinnerGeo && (
            <mesh
              geometry={spinnerGeo}
              material={ghostSolidMat}
              position={anchors.spinnerPos}
            />
          )}
          {showGhostGear && (
            <group>
              {leftGearGeo && (
                <mesh geometry={leftGearGeo} material={ghostSolidMat} />
              )}
              {rightGearGeo && (
                <mesh geometry={rightGearGeo} material={ghostSolidMat} />
              )}
              {noseGearGeo && (
                <mesh geometry={noseGearGeo} material={ghostSolidMat} />
              )}
              {mainWheels.map((w, idx) => (
                <mesh key={idx} position={w} material={ghostSolidMat}>
                  <cylinderGeometry
                    args={[anchors.mainWheelRadius, anchors.mainWheelRadius, 0.09, 16]}
                  />
                </mesh>
              ))}
              <mesh position={anchors.noseWheelCenterPos} material={ghostSolidMat}>
                <cylinderGeometry
                  args={[anchors.noseWheelRadius, anchors.noseWheelRadius, 0.075, 14]}
                />
              </mesh>
            </group>
          )}
        </group>
      </group>
    </group>
  );
}

function ProceduralCessnaMesh({ spinProp }: { spinProp: boolean }) {
  const config = useAircraftStore((s) => s.config);
  const flight = useAircraftStore((s) => s.flight);
  const xNp = useAircraftStore((s) => s.output.x_np_m);
  const showCgNp = useAircraftStore((s) => s.showCgNp);
  const showLiftRibbon = useAircraftStore((s) => s.showLiftRibbon);
  const viewMode = useAircraftStore((s) => s.viewMode);
  const flightMotionRef = useRef<THREE.Group>(null);

  const presetId: PresetId = config.presetId ?? 'c172s';

  const { wingBodyGeo, wingTipAccentGeo, flapsGeo, flapTracksGeo, aileronsGeo } =
    useMemo(
      () => buildMainWingBundle(config),
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [
        config.presetId,
        config.wingMount,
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
      config.wingMount,
      config.span_m,
      config.area_m2,
      config.taper_ratio,
      config.x_le_root_m,
      config.fuselage_length_m,
    ],
  );

  const rootFilletGeo = useMemo(
    () => buildWingRootFilletGeometry(config),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      config.presetId,
      config.wingMount,
      config.span_m,
      config.area_m2,
      config.taper_ratio,
      config.sweep_qc_deg,
      config.dihedral_deg,
      config.naca_code,
      config.thickness_ratio,
      config.x_le_root_m,
      config.fuselage_diameter_m,
    ],
  );

  const { hStabGeo, elevatorsGeo, trimTabGeo } = useMemo(
    () => buildHTailBundle(config),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      config.tailConfig,
      config.span_m,
      config.area_m2,
      config.taper_ratio,
      config.sweep_qc_deg,
      config.x_le_root_m,
      config.h_area_m2,
      config.h_span_m,
      config.h_arm_m,
      config.h_tc_ratio,
      config.v_area_m2,
      config.v_span_m,
    ],
  );

  const { vFinGeo, vFinAccentGeo, rudderGeo, rudderAccentGeo, ventralFinGeo } = useMemo(
    () => buildVTailBundle(config),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      config.presetId,
      config.tailConfig,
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
      config.presetId,
      config.wingMount,
      config.tailConfig,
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
      config.presetId,
      config.tailConfig,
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
    if (!endpoints) {
      return { leftStrutGeo: null, rightStrutGeo: null };
    }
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
    config.presetId,
    config.wingMount,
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
    const palettes = {
      c172s: {
        base: '#f8fafc',
        primary: '#173257',
        secondary: '#dc2626',
        tertiary: '#0284c7',
        intake: '#090d16',
      },
      sr22: {
        base: '#f1f5f9',
        primary: '#1d4ed8',
        secondary: '#1e293b',
        tertiary: '#94a3b8',
        intake: '#090d16',
      },
      ask21: {
        base: '#ffffff',
        primary: '#ea580c',
        secondary: '#ea580c',
        tertiary: '#334155',
        intake: '#ffffff',
      },
      velis_electro: {
        base: '#ffffff',
        primary: '#0284c7',
        secondary: '#10b981',
        tertiary: '#06b6d4',
        intake: '#0f172a',
      },
    } as const;
    const pal = palettes[presetId] ?? palettes.c172s;

    const whitePaint = new THREE.MeshStandardMaterial({
      color: pal.base,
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
    const primaryStripe = new THREE.MeshStandardMaterial({
      color: pal.primary,
      metalness: 0.34,
      roughness: 0.24,
    });
    const secondaryStripe = new THREE.MeshStandardMaterial({
      color: pal.secondary,
      metalness: 0.22,
      roughness: 0.26,
    });
    const tertiaryStripe = new THREE.MeshStandardMaterial({
      color: pal.tertiary,
      metalness: 0.28,
      roughness: 0.24,
    });
    const intakeRecess = new THREE.MeshStandardMaterial({
      color: pal.intake,
      metalness: 0.18,
      roughness: 0.85,
    });
    return [
      whitePaint,
      glass,
      primaryStripe,
      secondaryStripe,
      tertiaryStripe,
      intakeRecess,
    ];
  }, [presetId]);

  useEffect(() => () => wingBodyGeo.dispose(), [wingBodyGeo]);
  useEffect(() => () => wingTipAccentGeo?.dispose(), [wingTipAccentGeo]);
  useEffect(() => () => flapsGeo.dispose(), [flapsGeo]);
  useEffect(() => () => flapTracksGeo.dispose(), [flapTracksGeo]);
  useEffect(() => () => aileronsGeo.dispose(), [aileronsGeo]);
  useEffect(() => () => pylonGeo?.dispose(), [pylonGeo]);
  useEffect(() => () => rootFilletGeo?.dispose(), [rootFilletGeo]);
  useEffect(() => () => hStabGeo.dispose(), [hStabGeo]);
  useEffect(() => () => elevatorsGeo.dispose(), [elevatorsGeo]);
  useEffect(() => () => trimTabGeo.dispose(), [trimTabGeo]);
  useEffect(() => () => vFinGeo.dispose(), [vFinGeo]);
  useEffect(() => () => vFinAccentGeo?.dispose(), [vFinAccentGeo]);
  useEffect(() => () => rudderGeo.dispose(), [rudderGeo]);
  useEffect(() => () => rudderAccentGeo?.dispose(), [rudderAccentGeo]);
  useEffect(() => () => ventralFinGeo?.dispose(), [ventralFinGeo]);
  useEffect(() => () => seamsGeo.dispose(), [seamsGeo]);
  useEffect(() => () => fuselageGeo.dispose(), [fuselageGeo]);
  useEffect(() => () => leftStrutGeo?.dispose(), [leftStrutGeo]);
  useEffect(() => () => rightStrutGeo?.dispose(), [rightStrutGeo]);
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
      config.presetId,
      config.wingMount,
      config.tailConfig,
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
  const zGroupDropY = Z_FLOOR - anchors.zLocalFloor;

  // Wingtip navigation light lenses & underwing pitot probe anchored to exact NACA wing surface
  const [xNavTip, yNavTipStarboard, zNavTip] = getWingTipNavLightPos(config, 1);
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

  const propSpec = getPropVisualSpec(presetId, config.propulsionType);
  const propDisplay = computePropellerDisplayState(config, flight, viewMode);
  const animatedPropOmega = computeAnimatedPropOmega(
    config,
    flight,
    viewMode,
    propSpec.propBlades,
  );

  const accentHex =
    presetId === 'ask21'
      ? '#ea580c'
      : presetId === 'velis_electro'
        ? '#0891b2'
        : '#e2e8f0';

  const showGear = viewMode === 'hangar' || !config.retractable_gear;
  const visualAlphaRad =
    viewMode === 'flight'
      ? (Math.max(-12, Math.min(18, flight.alpha_deg)) * Math.PI) / 180
      : 0;
  const outerPos: [number, number, number] =
    viewMode === 'flight' ? [0, -0.35, 0] : [-3.3, zGroupDropY, 0];
  const innerOffset: [number, number, number] =
    viewMode === 'flight' ? [-config.x_cg_m, 0, -zCenterline] : [0, 0, 0];

  useFrame((state) => {
    const grp = flightMotionRef.current;
    if (!grp) return;
    if (viewMode === 'flight') {
      const t = state.clock.elapsedTime;
      grp.position.y = -0.35 + Math.sin(t * 1.1) * 0.025;
      grp.rotation.x = Math.sin(t * 0.85) * 0.008;
    } else {
      grp.position.y = zGroupDropY;
      grp.rotation.x = 0;
    }
  });

  return (
    <group ref={flightMotionRef} position={outerPos}>
      <group rotation={[-Math.PI / 2, 0, 0]}>
        <group rotation={[0, visualAlphaRad, 0]}>
          <group position={innerOffset}>
      {/* Main Wing structural body + preset wingtip accents + root fillets */}
      <mesh geometry={wingBodyGeo} castShadow receiveShadow>
        <meshStandardMaterial color="#f8fafc" metalness={0.12} roughness={0.25} />
      </mesh>
      {wingTipAccentGeo && (
        <mesh geometry={wingTipAccentGeo} castShadow receiveShadow>
          <meshStandardMaterial color={accentHex} metalness={0.16} roughness={0.24} />
        </mesh>
      )}
      {rootFilletGeo && (
        <mesh geometry={rootFilletGeo} castShadow receiveShadow>
          <meshStandardMaterial color="#f1f5f9" metalness={0.12} roughness={0.24} />
        </mesh>
      )}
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

      {/* Vertical Tail (dorsal fin + stabilizer + rudder + preset accents / ventral bumper) */}
      <mesh geometry={vFinGeo} castShadow receiveShadow>
        <meshStandardMaterial color="#f1f5f9" metalness={0.14} roughness={0.26} />
      </mesh>
      {vFinAccentGeo && (
        <mesh geometry={vFinAccentGeo} castShadow receiveShadow>
          <meshStandardMaterial color="#0f294a" metalness={0.24} roughness={0.26} />
        </mesh>
      )}
      <mesh geometry={rudderGeo} castShadow receiveShadow>
        <meshStandardMaterial color="#e2e8f0" metalness={0.16} roughness={0.28} />
      </mesh>
      {rudderAccentGeo && (
        <mesh geometry={rudderAccentGeo} castShadow receiveShadow>
          <meshStandardMaterial color={accentHex} metalness={0.16} roughness={0.24} />
        </mesh>
      )}
      {ventralFinGeo && (
        <mesh geometry={ventralFinGeo} castShadow receiveShadow>
          <meshStandardMaterial color="#f8fafc" metalness={0.14} roughness={0.26} />
        </mesh>
      )}

      {/* Hinge-line seam grooves */}
      <lineSegments geometry={seamsGeo}>
        <lineBasicMaterial color="#475569" transparent opacity={0.75} />
      </lineSegments>

      {/* Fuselage with Omni-Vision / canopy glass & preset livery */}
      <mesh
        geometry={fuselageGeo}
        material={fuselageMaterials}
        castShadow
        receiveShadow
      />

      {/* Lower cowling exhaust pipe stub (piston engines only) */}
      {config.propulsionType !== 'glider' &&
        config.propulsionType !== 'electric' && (
          <mesh position={anchors.exhaustPos} rotation={[0.4, 0, 0.35]}>
            <cylinderGeometry args={[0.022, 0.024, 0.18, 10]} />
            <meshStandardMaterial color="#475569" metalness={0.75} roughness={0.38} />
          </mesh>
        )}

      {/* C172S recessed cowling cheek intake bezels */}
      {presetId === 'c172s' &&
        config.propulsionType !== 'glider' &&
        [anchors.intakeLeftPos, anchors.intakeRightPos].map((pos, idx) => (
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

      {/* Underwing Pitot Tube under port wing */}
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

      {/* Wing Struts (braced high-wing aircraft only) */}
      {leftStrutGeo && rightStrutGeo && (
        <>
          <mesh geometry={leftStrutGeo} castShadow>
            <meshStandardMaterial color="#e2e8f0" metalness={0.32} roughness={0.28} />
          </mesh>
          <mesh geometry={rightStrutGeo} castShadow>
            <meshStandardMaterial color="#e2e8f0" metalness={0.32} roughness={0.28} />
          </mesh>
        </>
      )}

      {/* Sculpted Propeller & Spinner (hidden for unpowered glider nose) */}
      {propDisplay.visible && propSpec.propBlades > 0 && (
        <PropellerAssembly
          anchors={anchors}
          presetId={presetId}
          viewMode={viewMode}
          spinEnabled={spinProp}
          omegaRadPerSec={animatedPropOmega}
          twistOffsetRad={propDisplay.twistOffsetRad}
          {...propSpec}
        />
      )}

      {/* Aircraft-specific Landing Gear (always deployed in Hangar; retracted in Flight if retractable_gear) */}
      {showGear &&
        (presetId === 'ask21' ? (
          <Ask21MonowheelGear anchors={anchors} />
        ) : presetId === 'sr22' ? (
          <Sr22FairedGear anchors={anchors} />
        ) : presetId === 'velis_electro' ? (
          <VelisBareGear anchors={anchors} />
        ) : (
          <TricycleLandingGear anchors={anchors} />
        ))}

      {/* Parametric wheel chocks when parked in Hangar mode */}
      {viewMode === 'hangar' && <WheelChocks anchors={anchors} />}

      {/* Spanwise Lift Ribbon */}
      {showLiftRibbon && <LiftRibbon />}

      {/* Telemetry CG (green) and Neutral Point (red) markers */}
      {showCgNp && (
        <group>
          <TelemetryMarker
            x={config.x_cg_m}
            zCenterline={zCenterline}
            zFloor={anchors.zLocalFloor}
            color="#22c55e"
            showFloorDrop={viewMode === 'hangar'}
          />
          <TelemetryMarker
            x={xNp}
            zCenterline={zCenterline}
            zFloor={anchors.zLocalFloor}
            color="#ef4444"
            showFloorDrop={viewMode === 'hangar'}
          />
        </group>
      )}
          </group>
        </group>
      </group>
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
        {/* GPU power cable reel & umbilical */}
        <mesh position={[-0.42, 0.62, 0.28]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.14, 0.024, 8, 18]} />
          <meshStandardMaterial color="#0f172a" roughness={0.75} />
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
        <meshStandardMaterial color="#7c8a9e" roughness={0.28} metalness={0.18} />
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

      {/* Crisp internal bay taxi centerline + nose-wheel stop-bar markings */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[-2.1, floorY + 0.001, 0]}
        receiveShadow
      >
        <planeGeometry args={[16.7, 0.28]} />
        <meshStandardMaterial color="#1e293b" roughness={0.75} />
      </mesh>
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[-2.1, floorY + 0.002, 0]}
        receiveShadow
      >
        <planeGeometry args={[16.7, 0.16]} />
        <meshBasicMaterial color="#eab308" />
      </mesh>
      {[-2.85, -2.35, -1.85].map((sx, idx) => (
        <mesh
          key={sx}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[sx, floorY + 0.0025, 0]}
          receiveShadow
        >
          <planeGeometry args={[idx === 1 ? 0.16 : 0.1, idx === 1 ? 1.5 : 0.85]} />
          <meshBasicMaterial color="#eab308" />
        </mesh>
      ))}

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

      {/* Overhead steel hangar door header beam */}
      <mesh position={[xDoorPlane, floorY + hangarHeight - 0.35, 0]}>
        <boxGeometry args={[0.34, 0.65, hangarHalfWidth * 2]} />
        <meshStandardMaterial color="#475569" roughness={0.5} metalness={0.4} />
      </mesh>
      <mesh position={[xDoorPlane - 0.18, floorY + hangarHeight - 0.58, 0]}>
        <boxGeometry args={[0.04, 0.14, hangarHalfWidth * 2 - 4.5]} />
        <meshStandardMaterial color="#eab308" roughness={0.48} />
      </mesh>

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

function SceneControls() {
  const viewMode = useAircraftStore((s) => s.viewMode);

  return (
    <OrbitControls
      target={[0.2, -0.5, 0]}
      enableDamping
      dampingFactor={0.07}
      minDistance={3.2}
      maxDistance={32}
      maxPolarAngle={viewMode === 'flight' ? Math.PI * 0.92 : Math.PI * 0.492}
    />
  );
}

export function AircraftScene({ topLeftHud }: { topLeftHud?: ReactNode }) {
  const showCgNp = useAircraftStore((s) => s.showCgNp);
  const setShowCgNp = useAircraftStore((s) => s.setShowCgNp);
  const showLiftRibbon = useAircraftStore((s) => s.showLiftRibbon);
  const setShowLiftRibbon = useAircraftStore((s) => s.setShowLiftRibbon);
  const viewMode = useAircraftStore((s) => s.viewMode);
  const setViewMode = useAircraftStore((s) => s.setViewMode);
  const altitudeM = useAircraftStore((s) => s.flight.altitude_m);
  const airspeedMs = useAircraftStore((s) => s.flight.airspeed_ms);
  const isTouchDevice = useIsTouchDevice();

  const fogColor = useMemo(() => {
    if (viewMode === 'hangar') return '#dbeafe';
    const altFrac = Math.min(1, Math.max(0, altitudeM / 11000));
    return altFrac > 0.5 ? '#93c5fd' : '#cfe8fc';
  }, [viewMode, altitudeM]);

  return (
    <div className="relative h-full w-full bg-[#bae6fd]">
      <Canvas
        shadows={!isTouchDevice}
        dpr={[1, 2]}
        gl={{ antialias: !isTouchDevice, powerPreference: 'high-performance' }}
        frameloop="always"
        camera={{ position: [-7.8, 3.3, 8.8], fov: 42, near: 0.1, far: 220 }}
      >
        <fog attach="fog" args={[fogColor, 38, 125]} />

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

        {viewMode === 'hangar' ? (
          <OpenBayHangar />
        ) : (
          <FlightEnvironment
            altitudeM={altitudeM}
            airspeedMs={airspeedMs}
            animate
          />
        )}
        <GhostAirframe />
        <ProceduralCessnaMesh spinProp />

        <SceneControls />
      </Canvas>

      <div className="pointer-events-none absolute inset-x-2 top-2 z-10 flex flex-col gap-2 sm:inset-x-3 sm:top-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">{topLeftHud}</div>
        <div className="pointer-events-auto flex w-fit shrink-0 flex-wrap items-center justify-end gap-1 self-end rounded-lg border border-slate-700/80 bg-slate-900/85 px-1.5 py-1 text-[11px] text-slate-200 backdrop-blur-md sm:gap-2 sm:self-auto sm:px-2.5 sm:py-1.5 sm:text-xs">
          <div className="flex rounded border border-slate-700 bg-slate-950/80 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('hangar')}
              className={`cursor-pointer rounded px-1.5 py-0.5 font-medium transition sm:px-2 ${
                viewMode === 'hangar'
                  ? 'bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/50'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Hangar
            </button>
            <button
              type="button"
              onClick={() => setViewMode('flight')}
              className={`cursor-pointer rounded px-1.5 py-0.5 font-medium transition sm:px-2 ${
                viewMode === 'flight'
                  ? 'bg-sky-500/25 text-sky-200 ring-1 ring-sky-400/50'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              In-Flight
            </button>
          </div>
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
    </div>
  );
}
