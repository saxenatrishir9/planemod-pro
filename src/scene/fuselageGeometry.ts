/**
 * Procedural Cessna 172S fuselage with single-source-of-truth parametric anchor geometry.
 * - Front cowling nose X is pinned at X_COWL_FRONT = 0.34 m so lengthening the fuselage
 *   extends strictly aft without ever detaching the nose from the spinner.
 * - getFuselageAnchors(config) evaluates the exact lofted PCHIP station curve so spinner,
 *   cowling intakes, exhaust stub, landing gear, chocks, and wing struts stay locked
 *   across all Fuselage Length (4–18 m) and Fuselage Diameter (0.5–3.0 m) values.
 * Coordinate frame: +X = aft, +Y = starboard, +Z = up.
 */

import * as THREE from 'three';
import { wingDerived } from '../physics/empirical.ts';
import type { AircraftConfig } from '../physics/types.ts';
import { parseNaca4Code } from './naca.ts';
import { getTailBoundsX } from './wingGeometry.ts';

export const X_COWL_FRONT = 0.34;
export const Z_FLOOR = -1.90;
export const MAIN_WHEEL_RADIUS = 0.18;
export const NOSE_WHEEL_RADIUS = 0.14;

type ZoneTag =
  | 'nose'
  | 'intake'
  | 'cowl'
  | 'windshield'
  | 'a_pillar'
  | 'cabin_front'
  | 'b_pillar'
  | 'cabin_rear'
  | 'c_pillar'
  | 'omni_vision'
  | 'omni_frame'
  | 'tailboom'
  | 'tailcone';

interface KeyStation {
  x: number;
  zCenter: number;
  ry: number;
  rzTop: number;
  rzBot: number;
  boxiness: number;
  zone: ZoneTag;
}

interface FuselagePlan {
  keyStations: KeyStation[];
  subdivisions: number[];
  xCabinFront: number;
  xOmniEnd: number;
  xOmniFrameEnd: number;
  xConeBase: number;
  xNoseGear: number;
  xMainGear: number;
  xStrutCabin: number;
  xExhaust: number;
  xIntakeMid: number;
}

function computePchipSlopes(xs: number[], ys: number[]): number[] {
  const n = xs.length;
  const slopes = new Array<number>(n).fill(0);
  if (n < 2) return slopes;

  const h = new Array<number>(n - 1);
  const delta = new Array<number>(n - 1);
  for (let i = 0; i < n - 1; i++) {
    h[i] = Math.max(1e-6, xs[i + 1] - xs[i]);
    delta[i] = (ys[i + 1] - ys[i]) / h[i];
  }

  for (let i = 1; i < n - 1; i++) {
    if (delta[i - 1] * delta[i] > 0) {
      const w1 = 2 * h[i] + h[i - 1];
      const w2 = h[i] + 2 * h[i - 1];
      slopes[i] = (w1 + w2) / (w1 / delta[i - 1] + w2 / delta[i]);
    } else {
      slopes[i] = 0.0;
    }
  }

  slopes[0] = delta[0];
  if (Math.abs(slopes[0]) > 2 * Math.abs(delta[0])) slopes[0] = 2 * delta[0];
  slopes[n - 1] = delta[n - 2];
  if (Math.abs(slopes[n - 1]) > 2 * Math.abs(delta[n - 2])) slopes[n - 1] = 2 * delta[n - 2];
  return slopes;
}

function evalHermite(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  m0: number,
  m1: number,
  t: number,
): number {
  const h = x1 - x0;
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * y0 +
    (t3 - 2 * t2 + t) * h * m0 +
    (-2 * t3 + 3 * t2) * y1 +
    (t3 - t2) * h * m1
  );
}

/**
 * Single source-of-truth key station plan used by both the 3D fuselage mesh loft
 * and getFuselageAnchors().
 */
function buildFuselagePlan(c: AircraftConfig): FuselagePlan {
  const L = Math.max(2.5, c.fuselage_length_m);
  const R = c.fuselage_diameter_m * 0.5;
  const rRatio = R / 0.575;
  const { xTailEnd } = getTailBoundsX(c);

  const bodyLen = Math.max(2.0, L - X_COWL_FRONT);
  const effEnd = Math.max(L, xTailEnd + 0.14);

  // Pin front cowling nose to X_COWL_FRONT = 0.34 m; scale cabin & tailboom aft
  const cowlScale = Math.min(1.35, Math.max(0.75, bodyLen / 7.94));
  const xIntakeStart = X_COWL_FRONT + 0.04 * cowlScale;
  const xIntakeEnd = X_COWL_FRONT + 0.27 * cowlScale;
  const xMidCowl = X_COWL_FRONT + 0.095 * bodyLen;
  const xWindshieldBase = X_COWL_FRONT + 0.160 * bodyLen;
  const xCabinFront = X_COWL_FRONT + 0.226 * bodyLen;
  const xAPillarEnd = X_COWL_FRONT + 0.234 * bodyLen;
  const xBPillarStart = X_COWL_FRONT + 0.314 * bodyLen;
  const xBPillarEnd = X_COWL_FRONT + 0.326 * bodyLen;
  const xCabinRear = X_COWL_FRONT + 0.412 * bodyLen;
  const xCPillarEnd = X_COWL_FRONT + 0.422 * bodyLen;
  const xOmniEnd = X_COWL_FRONT + 0.485 * bodyLen;
  const xOmniFrameEnd = X_COWL_FRONT + 0.493 * bodyLen;

  const xBoomMid = xOmniFrameEnd + 0.52 * (effEnd - xOmniFrameEnd);
  const xConeBase = Math.max(xBoomMid + 0.12, effEnd - 0.22);
  const xConeMid = effEnd - 0.07;
  const xConeTip = effEnd;

  // Vertical cabin height scales smoothly with fuselage_diameter_m while maintaining floor clearance
  const cabinHeight = Math.min(
    1.52,
    Math.max(0.56, 1.195 * (0.45 + 0.55 * rRatio)),
  );
  const zScale = cabinHeight / 1.195;

  const zCabinRoof = 0.035;
  const zCabinFloor = zCabinRoof - cabinHeight; // -1.160 at baseline
  const zCabC = 0.5 * (zCabinRoof + zCabinFloor);
  const rzCab = 0.5 * (zCabinRoof - zCabinFloor);

  const keyStations: KeyStation[] = [
    { x: X_COWL_FRONT, zCenter: -0.60, ry: R * 0.44, rzTop: 0.21 * zScale, rzBot: 0.24 * zScale, boxiness: 0.12, zone: 'nose' },
    { x: xIntakeStart, zCenter: -0.62, ry: R * 0.76, rzTop: 0.24 * zScale, rzBot: 0.36 * zScale, boxiness: 0.38, zone: 'intake' },
    { x: xIntakeEnd, zCenter: -0.63, ry: R * 0.84, rzTop: 0.25 * zScale, rzBot: 0.40 * zScale, boxiness: 0.45, zone: 'cowl' },
    { x: xMidCowl, zCenter: -0.65, ry: R * 0.93, rzTop: 0.30 * zScale, rzBot: 0.46 * zScale, boxiness: 0.60, zone: 'cowl' },
    { x: xWindshieldBase, zCenter: -0.71, ry: R * 0.97, rzTop: 0.37 * zScale, rzBot: 0.44 * zScale, boxiness: 0.76, zone: 'windshield' },
    { x: xCabinFront, zCenter: zCabC, ry: R * 1.02, rzTop: rzCab, rzBot: rzCab, boxiness: 0.92, zone: 'a_pillar' },
    { x: xAPillarEnd, zCenter: zCabC, ry: R * 1.02, rzTop: rzCab, rzBot: rzCab, boxiness: 0.92, zone: 'cabin_front' },
    { x: xBPillarStart, zCenter: zCabC, ry: R * 1.03, rzTop: rzCab, rzBot: rzCab, boxiness: 0.92, zone: 'b_pillar' },
    { x: xBPillarEnd, zCenter: zCabC, ry: R * 1.03, rzTop: rzCab, rzBot: rzCab, boxiness: 0.92, zone: 'cabin_rear' },
    { x: xCabinRear, zCenter: zCabC, ry: R * 0.99, rzTop: rzCab - 0.015 * zScale, rzBot: rzCab - 0.015 * zScale, boxiness: 0.88, zone: 'c_pillar' },
    { x: xCPillarEnd, zCenter: zCabC - 0.01, ry: R * 0.97, rzTop: rzCab - 0.025 * zScale, rzBot: rzCab - 0.025 * zScale, boxiness: 0.85, zone: 'omni_vision' },
    { x: xOmniEnd, zCenter: -0.61, ry: R * 0.68, rzTop: 0.34 * zScale, rzBot: 0.45 * zScale, boxiness: 0.48, zone: 'omni_frame' },
    { x: xOmniFrameEnd, zCenter: -0.61, ry: R * 0.65, rzTop: 0.32 * zScale, rzBot: 0.43 * zScale, boxiness: 0.44, zone: 'tailboom' },
    { x: xBoomMid, zCenter: -0.60, ry: R * 0.41, rzTop: 0.24 * zScale, rzBot: 0.29 * zScale, boxiness: 0.22, zone: 'tailboom' },
    { x: xConeBase, zCenter: -0.60, ry: R * 0.17, rzTop: 0.14 * zScale, rzBot: 0.14 * zScale, boxiness: 0.05, zone: 'tailcone' },
    { x: xConeMid, zCenter: -0.60, ry: R * 0.09, rzTop: 0.075 * zScale, rzBot: 0.075 * zScale, boxiness: 0.0, zone: 'tailcone' },
    { x: xConeTip, zCenter: -0.60, ry: 0.016, rzTop: 0.016, rzBot: 0.016, boxiness: 0.0, zone: 'tailcone' },
  ];

  return {
    keyStations,
    subdivisions: [2, 2, 4, 4, 5, 1, 5, 1, 5, 1, 4, 1, 7, 7, 3, 2],
    xCabinFront,
    xOmniEnd,
    xOmniFrameEnd,
    xConeBase,
    xNoseGear: X_COWL_FRONT + 0.074 * bodyLen,
    xMainGear: X_COWL_FRONT + 0.338 * bodyLen,
    xStrutCabin: X_COWL_FRONT + 0.245 * bodyLen,
    xExhaust: X_COWL_FRONT + 0.135 * bodyLen,
    xIntakeMid: 0.5 * (xIntakeStart + xIntakeEnd),
  };
}

/**
 * Evaluate exact interpolated cross-section parameters at axial coordinate x.
 */
function evalStationAtX(keys: KeyStation[], xQuery: number): KeyStation {
  const xs = keys.map((k) => k.x);
  if (xQuery <= xs[0]) return keys[0];
  if (xQuery >= xs[xs.length - 1]) return keys[keys.length - 1];

  let idx = 0;
  for (let i = 0; i < xs.length - 1; i++) {
    if (xQuery >= xs[i] && xQuery <= xs[i + 1]) {
      idx = i;
      break;
    }
  }

  const k1 = keys[idx];
  const k2 = keys[idx + 1];
  const t = (xQuery - k1.x) / Math.max(1e-6, k2.x - k1.x);
  const linearBoom = k1.zone === 'tailboom' || k1.zone === 'omni_vision';

  if (linearBoom) {
    return {
      x: xQuery,
      zCenter: k1.zCenter + t * (k2.zCenter - k1.zCenter),
      ry: Math.max(0.008, k1.ry + t * (k2.ry - k1.ry)),
      rzTop: Math.max(0.008, k1.rzTop + t * (k2.rzTop - k1.rzTop)),
      rzBot: Math.max(0.008, k1.rzBot + t * (k2.rzBot - k1.rzBot)),
      boxiness: k1.boxiness + t * (k2.boxiness - k1.boxiness),
      zone: k1.zone,
    };
  }

  const mZ = computePchipSlopes(xs, keys.map((k) => k.zCenter));
  const mRy = computePchipSlopes(xs, keys.map((k) => k.ry));
  const mRzTop = computePchipSlopes(xs, keys.map((k) => k.rzTop));
  const mRzBot = computePchipSlopes(xs, keys.map((k) => k.rzBot));
  const mBox = computePchipSlopes(xs, keys.map((k) => k.boxiness));

  return {
    x: xQuery,
    zCenter: evalHermite(k1.x, k2.x, k1.zCenter, k2.zCenter, mZ[idx], mZ[idx + 1], t),
    ry: Math.max(0.008, evalHermite(k1.x, k2.x, k1.ry, k2.ry, mRy[idx], mRy[idx + 1], t)),
    rzTop: Math.max(0.008, evalHermite(k1.x, k2.x, k1.rzTop, k2.rzTop, mRzTop[idx], mRzTop[idx + 1], t)),
    rzBot: Math.max(0.008, evalHermite(k1.x, k2.x, k1.rzBot, k2.rzBot, mRzBot[idx], mRzBot[idx + 1], t)),
    boxiness: Math.min(0.96, Math.max(0.0, evalHermite(k1.x, k2.x, k1.boxiness, k2.boxiness, mBox[idx], mBox[idx + 1], t))),
    zone: k1.zone,
  };
}

/**
 * Evaluate exact 3D point on the fuselage skin at station st and radial angle thetaRad.
 */
function evalSkinPoint(
  st: KeyStation,
  thetaRad: number,
  radialScale = 1.0,
): [number, number, number] {
  const exp = 2.0 / (1.0 + st.boxiness * 1.45);
  const cosT = Math.cos(thetaRad);
  const sinT = Math.sin(thetaRad);
  const yUnit = Math.sign(cosT) * Math.pow(Math.abs(cosT), exp);
  const zUnit = Math.sign(sinT) * Math.pow(Math.abs(sinT), exp);
  const y = st.ry * yUnit * radialScale;
  const rz = zUnit >= 0 ? st.rzTop : st.rzBot;
  const z = st.zCenter + rz * zUnit * radialScale;
  return [st.x, y, z];
}

export interface FuselageAnchors {
  spinnerPos: [number, number, number];
  spinnerRadius: number;
  spinnerLength: number;
  propHubX: number;
  intakeLeftPos: [number, number, number];
  intakeRightPos: [number, number, number];
  exhaustPos: [number, number, number];
  noseGearTopPos: [number, number, number];
  noseWheelCenterPos: [number, number, number];
  mainGearTopLeftPos: [number, number, number];
  mainGearTopRightPos: [number, number, number];
  mainWheelLeftCenterPos: [number, number, number];
  mainWheelRightCenterPos: [number, number, number];
  strutLowerLeftPos: [number, number, number];
  strutLowerRightPos: [number, number, number];
  xCabinFront: number;
  xOmniEnd: number;
}

/**
 * Single source-of-truth parametric fuselage attachment coordinates computed directly
 * from the lofted PCHIP fuselage stations. Zero hardcoded nose/belly offsets.
 */
export function getFuselageAnchors(c: AircraftConfig): FuselageAnchors {
  const plan = buildFuselagePlan(c);
  const noseSt = plan.keyStations[0];
  const intakeSt = evalStationAtX(plan.keyStations, plan.xIntakeMid);
  const exhaustSt = evalStationAtX(plan.keyStations, plan.xExhaust);
  const noseGearSt = evalStationAtX(plan.keyStations, plan.xNoseGear);
  const mainGearSt = evalStationAtX(plan.keyStations, plan.xMainGear);
  const strutSt = evalStationAtX(plan.keyStations, plan.xStrutCabin);

  // Spinner base sits 0.03 m INSIDE X_COWL_FRONT (0.34 m) so zero gap is possible
  const spinnerLength = 0.37;
  const spinnerTipX = X_COWL_FRONT + 0.03 - spinnerLength; // 0.00 m at all lengths!
  const spinnerRadius = Math.min(
    0.38,
    Math.max(0.085, Math.min(noseSt.ry, noseSt.rzTop) * 0.96),
  );
  const propHubX = X_COWL_FRONT - 0.085;

  // Intakes locked directly onto front cowling flanks
  const intakeRightPos = evalSkinPoint(intakeSt, 0.04, 0.85);
  const intakeLeftPos = evalSkinPoint(intakeSt, Math.PI - 0.04, 0.85);

  // Exhaust stub anchored slightly inside lower-right firewall belly
  const exhaustSkin = evalSkinPoint(exhaustSt, -Math.PI * 0.42, 0.92);
  const exhaustPos: [number, number, number] = [
    exhaustSkin[0],
    exhaustSkin[1],
    exhaustSkin[2],
  ];

  // Nose gear top anchored cleanly inside the actual lower cowling belly
  const noseBellyZ = noseGearSt.zCenter - noseGearSt.rzBot;
  const noseGearTopPos: [number, number, number] = [
    plan.xNoseGear,
    0.0,
    Math.min(noseGearSt.zCenter - 0.04, noseBellyZ + Math.min(0.14, noseGearSt.rzBot * 0.35)),
  ];
  const noseWheelCenterPos: [number, number, number] = [
    plan.xNoseGear,
    0.0,
    Z_FLOOR + NOSE_WHEEL_RADIUS,
  ];

  // Main gear top anchored slightly inside lower cabin corners
  const mainCornerRight = evalSkinPoint(mainGearSt, -Math.PI * 0.24, 0.86);
  const mainCornerLeft = evalSkinPoint(mainGearSt, Math.PI + Math.PI * 0.24, 0.86);
  const mainWheelY = Math.max(1.18, mainGearSt.ry + 0.56);
  const mainWheelX = plan.xMainGear + 0.16;

  // Wing strut lower mount anchored inside lower-front cabin corner
  const strutRight = evalSkinPoint(strutSt, -Math.PI * 0.22, 0.88);
  const strutLeft = evalSkinPoint(strutSt, Math.PI + Math.PI * 0.22, 0.88);

  return {
    spinnerPos: [spinnerTipX, 0.0, noseSt.zCenter],
    spinnerRadius,
    spinnerLength,
    propHubX,
    intakeLeftPos,
    intakeRightPos,
    exhaustPos,
    noseGearTopPos,
    noseWheelCenterPos,
    mainGearTopLeftPos: mainCornerLeft,
    mainGearTopRightPos: mainCornerRight,
    mainWheelLeftCenterPos: [mainWheelX, -mainWheelY, Z_FLOOR + MAIN_WHEEL_RADIUS],
    mainWheelRightCenterPos: [mainWheelX, mainWheelY, Z_FLOOR + MAIN_WHEEL_RADIUS],
    strutLowerLeftPos: strutLeft,
    strutLowerRightPos: strutRight,
    xCabinFront: plan.xCabinFront,
    xOmniEnd: plan.xOmniEnd,
  };
}

function densifyStations(keys: KeyStation[], subdivisions: number[]): KeyStation[] {
  const xs = keys.map((k) => k.x);
  const mZ = computePchipSlopes(xs, keys.map((k) => k.zCenter));
  const mRy = computePchipSlopes(xs, keys.map((k) => k.ry));
  const mRzTop = computePchipSlopes(xs, keys.map((k) => k.rzTop));
  const mRzBot = computePchipSlopes(xs, keys.map((k) => k.rzBot));
  const mBox = computePchipSlopes(xs, keys.map((k) => k.boxiness));

  const out: KeyStation[] = [];
  for (let i = 0; i < keys.length - 1; i++) {
    const k1 = keys[i];
    const k2 = keys[i + 1];
    const steps = subdivisions[i] ?? 2;
    const linearBoom = k1.zone === 'tailboom' || k1.zone === 'omni_vision';

    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const x = k1.x + t * (k2.x - k1.x);
      if (linearBoom) {
        out.push({
          x,
          zCenter: k1.zCenter + t * (k2.zCenter - k1.zCenter),
          ry: Math.max(0.008, k1.ry + t * (k2.ry - k1.ry)),
          rzTop: Math.max(0.008, k1.rzTop + t * (k2.rzTop - k1.rzTop)),
          rzBot: Math.max(0.008, k1.rzBot + t * (k2.rzBot - k1.rzBot)),
          boxiness: k1.boxiness + t * (k2.boxiness - k1.boxiness),
          zone: k1.zone,
        });
      } else {
        out.push({
          x,
          zCenter: evalHermite(k1.x, k2.x, k1.zCenter, k2.zCenter, mZ[i], mZ[i + 1], t),
          ry: Math.max(0.008, evalHermite(k1.x, k2.x, k1.ry, k2.ry, mRy[i], mRy[i + 1], t)),
          rzTop: Math.max(
            0.008,
            evalHermite(k1.x, k2.x, k1.rzTop, k2.rzTop, mRzTop[i], mRzTop[idxNext(i, keys.length)], t),
          ),
          rzBot: Math.max(
            0.008,
            evalHermite(k1.x, k2.x, k1.rzBot, k2.rzBot, mRzBot[i], mRzBot[idxNext(i, keys.length)], t),
          ),
          boxiness: Math.min(
            0.96,
            Math.max(0.0, evalHermite(k1.x, k2.x, k1.boxiness, k2.boxiness, mBox[i], mBox[idxNext(i, keys.length)], t)),
          ),
          zone: k1.zone,
        });
      }
    }
  }
  out.push({ ...keys[keys.length - 1] });
  return out;
}

function idxNext(i: number, len: number): number {
  return Math.min(len - 1, i + 1);
}

function sampleStationRing(st: KeyStation, nRadial: number): number[][] {
  const ring: number[][] = [];
  const isIntake = st.zone === 'intake';
  const isGlassRecess = st.zone === 'omni_vision';

  for (let k = 0; k < nRadial; k++) {
    const theta = (2.0 * Math.PI * k) / nRadial;
    let radialScale = 1.0;
    const a = ((theta * 180.0) / Math.PI + 360.0) % 360.0;

    if (isIntake && (a >= 338 || a <= 24 || (a >= 156 && a <= 204))) {
      radialScale = 0.84;
    } else if (isGlassRecess && a >= 26 && a <= 154) {
      radialScale = 0.982;
    }

    ring.push(evalSkinPoint(st, theta, radialScale));
  }
  return ring;
}

function classifyQuadMaterial(
  zone: ZoneTag,
  thetaDeg: number,
  xFracInTail: number,
): number {
  const a = ((thetaDeg % 360) + 360) % 360;

  if (zone === 'intake' && (a >= 338 || a <= 24 || (a >= 156 && a <= 204))) {
    return 5;
  }

  if (zone === 'windshield') {
    if (a >= 85 && a <= 95) return 2;
    if (a >= 24 && a <= 156) return 1;
    if ((a >= 16 && a < 24) || (a > 156 && a <= 164)) return 2;
  }

  if (zone === 'a_pillar') {
    if ((a >= 16 && a <= 58) || (a >= 122 && a <= 164)) return 2;
  }

  if (zone === 'cabin_front') {
    if ((a >= 20 && a <= 52) || (a >= 128 && a <= 160)) return 1;
    if (
      (a >= 15 && a < 20) ||
      (a > 52 && a <= 58) ||
      (a >= 122 && a < 128) ||
      (a > 160 && a <= 165)
    ) {
      return 2;
    }
  }

  if (zone === 'b_pillar') {
    if ((a >= 15 && a <= 58) || (a >= 122 && a <= 165)) return 2;
  }

  if (zone === 'cabin_rear') {
    if ((a >= 22 && a <= 50) || (a >= 130 && a <= 158)) return 1;
    if (
      (a >= 16 && a < 22) ||
      (a > 50 && a <= 56) ||
      (a >= 124 && a < 130) ||
      (a > 158 && a <= 164)
    ) {
      return 2;
    }
  }

  if (zone === 'c_pillar') {
    if (a >= 18 && a <= 162) return 2;
  }

  if (zone === 'omni_vision') {
    if (a >= 28 && a <= 152) return 1;
    if ((a >= 20 && a < 28) || (a > 152 && a <= 160)) return 2;
  }

  if (zone === 'omni_frame') {
    if (a >= 22 && a <= 158) return 2;
  }

  if (
    zone === 'cowl' ||
    zone === 'windshield' ||
    zone === 'a_pillar' ||
    zone === 'cabin_front' ||
    zone === 'b_pillar' ||
    zone === 'cabin_rear' ||
    zone === 'c_pillar' ||
    zone === 'omni_vision' ||
    zone === 'omni_frame' ||
    zone === 'tailboom'
  ) {
    const swooshLift = zone === 'tailboom' ? xFracInTail * 14.0 : 0.0;
    const navyLo = -6.0 + swooshLift;
    const navyHi = 6.0 + swooshLift;
    const skyHi = 11.0 + swooshLift;
    const redLo = -11.0 + swooshLift;

    const aRight = a > 180 ? a - 360 : a;
    const aLeft = 180 - a;

    for (const sAng of [aRight, aLeft]) {
      if (sAng >= navyLo && sAng <= navyHi) return 2;
      if (sAng > navyHi && sAng <= skyHi) return 4;
      if (sAng >= redLo && sAng < navyLo) return 3;
    }
  }

  return 0;
}

/**
 * Loft the Cessna 172S fuselage using the shared single-source-of-truth plan.
 */
export function buildFuselageGeometry(c: AircraftConfig): THREE.BufferGeometry {
  const plan = buildFuselagePlan(c);
  const stations = densifyStations(plan.keyStations, plan.subdivisions);
  const nRadial = 36;
  const rings = stations.map((st) => sampleStationRing(st, nRadial));

  const smoothPositions: number[] = [];
  const smoothIndices: number[] = [];
  for (let s = 0; s < stations.length; s++) {
    for (let k = 0; k < nRadial; k++) {
      smoothPositions.push(...rings[s][k]);
    }
  }
  for (let s = 0; s < stations.length - 1; s++) {
    const rowA = s * nRadial;
    const rowB = (s + 1) * nRadial;
    for (let k = 0; k < nRadial; k++) {
      const kNext = (k + 1) % nRadial;
      const a0 = rowA + k;
      const a1 = rowA + kNext;
      const b0 = rowB + k;
      const b1 = rowB + kNext;
      smoothIndices.push(a0, a1, b1, a0, b1, b0);
    }
  }

  const tmpGeom = new THREE.BufferGeometry();
  tmpGeom.setAttribute('position', new THREE.Float32BufferAttribute(smoothPositions, 3));
  tmpGeom.setIndex(smoothIndices);
  tmpGeom.computeVertexNormals();
  const smoothNormAttr = tmpGeom.getAttribute('normal');

  const posBuckets: number[][] = [[], [], [], [], [], []];
  const normBuckets: number[][] = [[], [], [], [], [], []];

  const pushTri = (bucket: number, i0: number, i1: number, i2: number) => {
    const p = posBuckets[bucket];
    const n = normBuckets[bucket];
    p.push(
      smoothPositions[i0 * 3],
      smoothPositions[i0 * 3 + 1],
      smoothPositions[i0 * 3 + 2],
      smoothPositions[i1 * 3],
      smoothPositions[i1 * 3 + 1],
      smoothPositions[i1 * 3 + 2],
      smoothPositions[i2 * 3],
      smoothPositions[i2 * 3 + 1],
      smoothPositions[i2 * 3 + 2],
    );
    n.push(
      smoothNormAttr.getX(i0),
      smoothNormAttr.getY(i0),
      smoothNormAttr.getZ(i0),
      smoothNormAttr.getX(i1),
      smoothNormAttr.getY(i1),
      smoothNormAttr.getZ(i1),
      smoothNormAttr.getX(i2),
      smoothNormAttr.getY(i2),
      smoothNormAttr.getZ(i2),
    );
  };

  for (let s = 0; s < stations.length - 1; s++) {
    const stA = stations[s];
    const rowA = s * nRadial;
    const rowB = (s + 1) * nRadial;
    const xFracInTail = Math.max(
      0,
      Math.min(
        1,
        (stA.x - plan.xOmniFrameEnd) /
          Math.max(0.5, plan.xConeBase - plan.xOmniFrameEnd),
      ),
    );

    for (let k = 0; k < nRadial; k++) {
      const kNext = (k + 1) % nRadial;
      const thetaMidDeg = ((k + 0.5) / nRadial) * 360.0;
      const matIdx = classifyQuadMaterial(stA.zone, thetaMidDeg, xFracInTail);

      const a0 = rowA + k;
      const a1 = rowA + kNext;
      const b0 = rowB + k;
      const b1 = rowB + kNext;
      pushTri(matIdx, a0, a1, b1);
      pushTri(matIdx, a0, b1, b0);
    }
  }

  // Cap front firewall behind spinner (-X outward)
  const frontCenter = [stations[0].x, 0.0, stations[0].zCenter];
  for (let k = 0; k < nRadial; k++) {
    const kNext = (k + 1) % nRadial;
    const p1 = rings[0][kNext];
    const p2 = rings[0][k];
    posBuckets[0].push(...frontCenter, ...p1, ...p2);
    normBuckets[0].push(-1, 0, 0, -1, 0, 0, -1, 0, 0);
  }

  // Close rounded tailcone tip (+X outward)
  const tailIdx = stations.length - 1;
  const tailCenter = [stations[tailIdx].x + 0.008, 0.0, stations[tailIdx].zCenter];
  for (let k = 0; k < nRadial; k++) {
    const kNext = (k + 1) % nRadial;
    const p1 = rings[tailIdx][k];
    const p2 = rings[tailIdx][kNext];
    posBuckets[0].push(...tailCenter, ...p1, ...p2);
    normBuckets[0].push(1, 0, 0, 1, 0, 0, 1, 0, 0);
  }

  tmpGeom.dispose();

  const totalFloats = posBuckets.reduce((acc, b) => acc + b.length, 0);
  const combinedPositions = new Float32Array(totalFloats);
  const combinedNormals = new Float32Array(totalFloats);

  const geom = new THREE.BufferGeometry();
  let floatOffset = 0;
  let vertexOffset = 0;
  for (let matIdx = 0; matIdx < posBuckets.length; matIdx++) {
    const pb = posBuckets[matIdx];
    const nb = normBuckets[matIdx];
    combinedPositions.set(pb, floatOffset);
    combinedNormals.set(nb, floatOffset);
    const vertCount = pb.length / 3;
    geom.addGroup(vertexOffset, vertCount, matIdx);
    floatOffset += pb.length;
    vertexOffset += vertCount;
  }

  geom.setAttribute('position', new THREE.BufferAttribute(combinedPositions, 3));
  geom.setAttribute('normal', new THREE.BufferAttribute(combinedNormals, 3));
  return geom;
}

export function buildSpinnerGeometry(radius = 0.21, length = 0.37): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const n = 16;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const r = radius * Math.pow(t, 0.58);
    const x = t * length;
    pts.push(new THREE.Vector2(r, x));
  }
  const geom = new THREE.LatheGeometry(pts, 32);
  geom.rotateZ(-Math.PI / 2);
  geom.computeVertexNormals();
  return geom;
}

export function buildPropBladeGeometry(tipRadius = 0.88): THREE.BufferGeometry {
  const nSpan = 12;
  const nProfile = 14;
  const ringPts: number[][][] = [];

  for (let s = 0; s <= nSpan; s++) {
    const eta = s / nSpan;
    const r = 0.08 + eta * (tipRadius - 0.08);
    const chord = 0.038 + 0.066 * Math.sin(Math.pow(eta, 0.72) * Math.PI * 0.92);
    const thick = chord * (0.24 - 0.16 * eta);
    const pitchRad = (34.0 - 20.0 * eta) * (Math.PI / 180.0);
    const cosP = Math.cos(pitchRad);
    const sinP = Math.sin(pitchRad);

    const ring: number[][] = [];
    for (let k = 0; k < nProfile; k++) {
      const a = (2.0 * Math.PI * k) / nProfile;
      const localY = 0.5 * chord * Math.cos(a);
      const localX = 0.5 * thick * Math.sin(a);
      const x = localX * cosP - localY * sinP;
      const y = localX * sinP + localY * cosP;
      ring.push([x, y, r]);
    }
    ringPts.push(ring);
  }

  const bodyPos: number[] = [];
  const tipPos: number[] = [];
  for (let s = 0; s < nSpan; s++) {
    const isTipBand = s >= nSpan - 2;
    const target = isTipBand ? tipPos : bodyPos;
    for (let k = 0; k < nProfile; k++) {
      const kNext = (k + 1) % nProfile;
      const a0 = ringPts[s][k];
      const a1 = ringPts[s][kNext];
      const b0 = ringPts[s + 1][k];
      const b1 = ringPts[s + 1][kNext];
      target.push(...a0, ...b0, ...b1, ...a0, ...b1, ...a1);
    }
  }

  const combined = new Float32Array(bodyPos.length + tipPos.length);
  combined.set(bodyPos, 0);
  combined.set(tipPos, bodyPos.length);

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(combined, 3));
  geom.addGroup(0, bodyPos.length / 3, 0);
  geom.addGroup(bodyPos.length / 3, tipPos.length / 3, 1);
  geom.computeVertexNormals();
  return geom;
}

export function buildStrutGeometry(
  p1: [number, number, number],
  p2: [number, number, number],
  radiusTop = 0.024,
  radiusBot = 0.024,
  streamlineScaleX = 1.6,
): THREE.BufferGeometry {
  const v1 = new THREE.Vector3(...p1);
  const v2 = new THREE.Vector3(...p2);
  const dir = new THREE.Vector3().subVectors(v2, v1);
  const len = dir.length();
  const mid = new THREE.Vector3().addVectors(v1, v2).multiplyScalar(0.5);

  const geom = new THREE.CylinderGeometry(radiusTop, radiusBot, len, 12);
  geom.scale(streamlineScaleX, 1.0, 0.85);
  const quat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    dir.normalize(),
  );
  const mat = new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(1, 1, 1));
  geom.applyMatrix4(mat);
  return geom;
}

function nacaLowerSurfaceLocalZ(c: AircraftConfig, xi: number, chord: number): number {
  const { m, p, t } = parseNaca4Code(c.naca_code, c.thickness_ratio);
  const yt =
    5.0 *
    t *
    (0.2969 * Math.sqrt(xi) -
      0.126 * xi -
      0.3516 * xi * xi +
      0.2843 * xi * xi * xi -
      0.1036 * xi * xi * xi * xi);
  let zc = 0.0;
  if (m > 0.0 && p > 0.0 && p < 1.0) {
    if (xi < p) {
      zc = (m / (p * p)) * (2.0 * p * xi - xi * xi);
    } else {
      const omP = 1.0 - p;
      zc = (m / (omP * omP)) * (1.0 - 2.0 * p + 2.0 * p * xi - xi * xi);
    }
  }
  return (zc - yt) * chord;
}

/**
 * Wing strut endpoints using getFuselageAnchors() for the lower cabin corner mount
 * and exact NACA underwing coordinates at 45% half-span.
 */
export function getWingStrutEndpoints(c: AircraftConfig): {
  left: [[number, number, number], [number, number, number]];
  right: [[number, number, number], [number, number, number]];
} {
  const wd = wingDerived(c);
  const anchors = getFuselageAnchors(c);

  const eta = 0.45;
  const yWing = c.span_m * 0.5 * eta;
  const xLeAtEta = c.x_le_root_m + eta * (wd.x_le_tip - c.x_le_root_m);
  const cAtEta = wd.c_r + eta * (wd.c_t - wd.c_r);
  const xiStrut = 0.34;
  const xWing = xLeAtEta + xiStrut * cAtEta;
  const zLowerLocal = nacaLowerSurfaceLocalZ(c, xiStrut, cAtEta);
  const zWing = eta * wd.z_tip + zLowerLocal + 0.015;

  return {
    right: [anchors.strutLowerRightPos, [xWing, yWing, zWing]],
    left: [anchors.strutLowerLeftPos, [xWing, -yWing, zWing]],
  };
}
