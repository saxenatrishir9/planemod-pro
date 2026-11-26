/**
 * Procedural BufferGeometry builders for the Main Wing, Horizontal Tail, Vertical Tail,
 * and distinct parametric 3D control surfaces (slotted flaps, ailerons, elevators + trim tab,
 * dorsal fin fillet + rudder with upper horn balance) plus hinge seam lines.
 * Coordinate frame: +X = aft, +Y = starboard, +Z = up.
 */

import * as THREE from 'three';
import { wingDerived } from '../physics/empirical.ts';
import type { AircraftConfig } from '../physics/types.ts';
import {
  generateNaca4Loop,
  generateNaca4SliceLoop,
  type AirfoilPoint2D,
} from './naca.ts';

interface LoftSection {
  xLe: number;
  y: number;
  z: number;
  chord: number;
  zOffset?: number;
}

function toSplitTeLoop(loop: AirfoilPoint2D[], splitLast = true): AirfoilPoint2D[] {
  return splitLast ? [...loop, loop[0]] : loop;
}

/**
 * Add an end-cap polygon fan around the loop centroid for a horizontal lifting surface (normal +-Y).
 */
function addHorizontalCap(
  positions: number[],
  indices: number[],
  sec: LoftSection,
  rawLoop: AirfoilPoint2D[],
  outwardPositiveY: boolean,
): void {
  const m = rawLoop.length;
  const base = positions.length / 3;
  let sumX = 0;
  let sumZ = 0;
  const zOff = sec.zOffset ?? 0;

  for (let k = 0; k < m; k++) {
    const px = sec.xLe + rawLoop[k].x * sec.chord;
    const pz = sec.z + zOff + rawLoop[k].z * sec.chord;
    positions.push(px, sec.y, pz);
    sumX += px;
    sumZ += pz;
  }

  const centerIdx = positions.length / 3;
  positions.push(sumX / m, sec.y, sumZ / m);

  for (let k = 0; k < m; k++) {
    const kNext = (k + 1) % m;
    if (outwardPositiveY) {
      indices.push(centerIdx, base + kNext, base + k);
    } else {
      indices.push(centerIdx, base + k, base + kNext);
    }
  }
}

/**
 * Add an end-cap polygon fan for a vertical lifting surface (normal +-Z).
 */
function addVerticalCap(
  positions: number[],
  indices: number[],
  xLe: number,
  z: number,
  chord: number,
  rawLoop: AirfoilPoint2D[],
  outwardPositiveZ: boolean,
): void {
  const m = rawLoop.length;
  const base = positions.length / 3;
  let sumX = 0;
  let sumY = 0;

  for (let k = 0; k < m; k++) {
    const px = xLe + rawLoop[k].x * chord;
    const py = rawLoop[k].z * chord;
    positions.push(px, py, z);
    sumX += px;
    sumY += py;
  }

  const centerIdx = positions.length / 3;
  positions.push(sumX / m, sumY / m, z);

  for (let k = 0; k < m; k++) {
    const kNext = (k + 1) % m;
    if (outwardPositiveZ) {
      indices.push(centerIdx, base + k, base + kNext);
    } else {
      indices.push(centerIdx, base + kNext, base + k);
    }
  }
}

/**
 * Loft a multi-station horizontal bay between consecutive spanwise stations and cap both ends.
 */
function appendHorizontalBay(
  positions: number[],
  indices: number[],
  sections: LoftSection[],
  rawLoop: AirfoilPoint2D[],
  capStartOutwardNegY: boolean,
  capEndOutwardPosY: boolean,
  splitTe: boolean,
): void {
  const loop = toSplitTeLoop(rawLoop, splitTe);
  const m = loop.length;
  const base = positions.length / 3;

  for (let s = 0; s < sections.length; s++) {
    const sec = sections[s];
    const zOff = sec.zOffset ?? 0;
    for (let k = 0; k < m; k++) {
      positions.push(
        sec.xLe + loop[k].x * sec.chord,
        sec.y,
        sec.z + zOff + loop[k].z * sec.chord,
      );
    }
  }

  const wrapLim = splitTe ? m - 1 : m;
  for (let s = 0; s < sections.length - 1; s++) {
    const rowA = base + s * m;
    const rowB = base + (s + 1) * m;
    const dy = sections[s + 1].y - sections[s].y;

    for (let k = 0; k < wrapLim; k++) {
      const kNext = (k + 1) % m;
      const a0 = rowA + k;
      const a1 = rowA + kNext;
      const b0 = rowB + k;
      const b1 = rowB + kNext;
      if (dy >= 0) {
        indices.push(a0, b0, b1, a0, b1, a1);
      } else {
        indices.push(a0, a1, b1, a0, b1, b0);
      }
    }
  }

  const dySign = sections[sections.length - 1].y >= sections[0].y;
  if (capStartOutwardNegY) {
    addHorizontalCap(positions, indices, sections[0], rawLoop, !dySign);
  }
  if (capEndOutwardPosY) {
    addHorizontalCap(
      positions,
      indices,
      sections[sections.length - 1],
      rawLoop,
      dySign,
    );
  }
}

function appendRoundedTipStations(
  baseTip: LoftSection,
  signY: number,
  tipExtension: number,
): LoftSection[] {
  const res: LoftSection[] = [];
  const steps = [0.45, 0.82, 1.0];
  for (const t of steps) {
    const chordScale = Math.sqrt(Math.max(0.06, 1.0 - t * t * 0.92));
    const newChord = baseTip.chord * chordScale;
    const xShift = (baseTip.chord - newChord) * 0.42;
    res.push({
      xLe: baseTip.xLe + xShift,
      y: baseTip.y + signY * tipExtension * t,
      z: baseTip.z + 0.012 * t,
      chord: newChord,
    });
  }
  return res;
}

function wingSectionAtEta(
  c: AircraftConfig,
  wd: ReturnType<typeof wingDerived>,
  eta: number,
  signY: number,
  zOffset = 0,
): LoftSection {
  const halfSpan = c.span_m * 0.5;
  return {
    xLe: c.x_le_root_m + eta * (wd.x_le_tip - c.x_le_root_m),
    y: signY * eta * halfSpan,
    z: eta * wd.z_tip,
    chord: wd.c_r + eta * (wd.c_t - wd.c_r),
    zOffset,
  };
}

export interface MainWingGeometryBundle {
  wingBodyGeo: THREE.BufferGeometry;
  flapsGeo: THREE.BufferGeometry;
  aileronsGeo: THREE.BufferGeometry;
}

/**
 * Build the Main Wing forward/structural body + distinct inboard slotted Flaps + outboard Ailerons.
 */
export function buildMainWingBundle(c: AircraftConfig): MainWingGeometryBundle {
  const wd = wingDerived(c);
  const fullLoop = generateNaca4Loop(c.naca_code, 22, c.thickness_ratio);
  const flapForwardLoop = generateNaca4SliceLoop(c.naca_code, 0, 0.74, 14, c.thickness_ratio, false);
  const aileronForwardLoop = generateNaca4SliceLoop(c.naca_code, 0, 0.77, 14, c.thickness_ratio, false);
  const flapLoop = generateNaca4SliceLoop(c.naca_code, 0.75, 1.0, 8, c.thickness_ratio, true);
  const aileronLoop = generateNaca4SliceLoop(c.naca_code, 0.78, 1.0, 8, c.thickness_ratio, true);

  const halfSpan = c.span_m * 0.5;
  const tipExt = Math.min(0.18, wd.c_t * 0.14);

  const wingPos: number[] = [];
  const wingIdx: number[] = [];
  const flapPos: number[] = [];
  const flapIdx: number[] = [];
  const ailPos: number[] = [];
  const ailIdx: number[] = [];

  for (const signY of [-1, 1]) {
    // 1. Root full-chord bay (eta 0.00 -> 0.14)
    appendHorizontalBay(
      wingPos,
      wingIdx,
      [wingSectionAtEta(c, wd, 0.0, signY), wingSectionAtEta(c, wd, 0.14, signY)],
      fullLoop,
      false,
      true,
      true,
    );

    // 2. Flap cutout forward wing box (eta 0.14 -> 0.52, chord 0..0.74)
    appendHorizontalBay(
      wingPos,
      wingIdx,
      [wingSectionAtEta(c, wd, 0.14, signY), wingSectionAtEta(c, wd, 0.52, signY)],
      flapForwardLoop,
      true,
      true,
      false,
    );

    // 3. Mid-rib separator (eta 0.52 -> 0.54, full chord)
    appendHorizontalBay(
      wingPos,
      wingIdx,
      [wingSectionAtEta(c, wd, 0.52, signY), wingSectionAtEta(c, wd, 0.54, signY)],
      fullLoop,
      true,
      true,
      true,
    );

    // 4. Aileron cutout forward wing box (eta 0.54 -> 0.95, chord 0..0.77)
    appendHorizontalBay(
      wingPos,
      wingIdx,
      [wingSectionAtEta(c, wd, 0.54, signY), wingSectionAtEta(c, wd, 0.95, signY)],
      aileronForwardLoop,
      true,
      true,
      false,
    );

    // 5. Wingtip bay + rounded Hoerner tip bow (eta 0.95 -> 1.00)
    const tipBase: LoftSection = {
      ...wingSectionAtEta(c, wd, 0.985, signY),
      y: signY * (halfSpan - tipExt * 0.35),
    };
    appendHorizontalBay(
      wingPos,
      wingIdx,
      [
        wingSectionAtEta(c, wd, 0.95, signY),
        tipBase,
        ...appendRoundedTipStations(tipBase, signY, tipExt),
      ],
      fullLoop,
      true,
      true,
      true,
    );

    // 6. Slotted inboard Flap (eta 0.145 -> 0.515, slightly offset downward for slotted look)
    appendHorizontalBay(
      flapPos,
      flapIdx,
      [
        wingSectionAtEta(c, wd, 0.145, signY, -0.006),
        wingSectionAtEta(c, wd, 0.515, signY, -0.006),
      ],
      flapLoop,
      true,
      true,
      true,
    );

    // 7. Outboard Aileron (eta 0.545 -> 0.945)
    appendHorizontalBay(
      ailPos,
      ailIdx,
      [
        wingSectionAtEta(c, wd, 0.545, signY),
        wingSectionAtEta(c, wd, 0.945, signY),
      ],
      aileronLoop,
      true,
      true,
      true,
    );
  }

  const makeGeo = (pos: number[], idx: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };

  return {
    wingBodyGeo: makeGeo(wingPos, wingIdx),
    flapsGeo: makeGeo(flapPos, flapIdx),
    aileronsGeo: makeGeo(ailPos, ailIdx),
  };
}

export interface HTailGeometryBundle {
  hStabGeo: THREE.BufferGeometry;
  elevatorsGeo: THREE.BufferGeometry;
  trimTabGeo: THREE.BufferGeometry;
}

/**
 * Build the Horizontal Tail stabilizer + distinct left/right Elevators + starboard Pitch Trim Tab.
 */
export function buildHTailBundle(c: AircraftConfig): HTailGeometryBundle {
  const wd = wingDerived(c);
  const fullLoop = generateNaca4Loop('0009', 16, c.h_tc_ratio);
  const stabLoop = generateNaca4SliceLoop('0009', 0, 0.59, 10, c.h_tc_ratio, false);
  const elevLoop = generateNaca4SliceLoop('0009', 0.60, 1.0, 8, c.h_tc_ratio, true);
  const tabLoop = generateNaca4SliceLoop('0009', 0.85, 1.02, 5, c.h_tc_ratio, true);

  const cH = c.h_area_m2 / c.h_span_m;
  const xLeH = wd.x_ac_w + c.h_arm_m - 0.25 * cH;
  const halfSpan = c.h_span_m * 0.5;
  const zTail = -0.6;
  const tipExt = Math.min(0.1, cH * 0.14);

  const hPos: number[] = [];
  const hIdx: number[] = [];
  const ePos: number[] = [];
  const eIdx: number[] = [];
  const tPos: number[] = [];
  const tIdx: number[] = [];

  const sec = (eta: number, signY: number, zOff = 0): LoftSection => ({
    xLe: xLeH,
    y: signY * eta * halfSpan,
    z: zTail,
    chord: cH,
    zOffset: zOff,
  });

  for (const signY of [-1, 1]) {
    // Center root stub (eta 0 -> 0.06)
    appendHorizontalBay(hPos, hIdx, [sec(0, signY), sec(0.06, signY)], fullLoop, false, true, true);

    // Stabilizer forward section (eta 0.06 -> 0.92, chord 0..0.59)
    appendHorizontalBay(hPos, hIdx, [sec(0.06, signY), sec(0.92, signY)], stabLoop, true, true, false);

    // Outboard tip horn + rounded bow (eta 0.92 -> 1.0)
    const tipBase: LoftSection = {
      xLe: xLeH,
      y: signY * (halfSpan - tipExt * 0.35),
      z: zTail,
      chord: cH * 0.94,
    };
    appendHorizontalBay(
      hPos,
      hIdx,
      [sec(0.92, signY), tipBase, ...appendRoundedTipStations(tipBase, signY, tipExt)],
      fullLoop,
      true,
      true,
      true,
    );

    // Distinct elevator (~40% tail chord)
    appendHorizontalBay(ePos, eIdx, [sec(0.068, signY), sec(0.912, signY)], elevLoop, true, true, true);
  }

  // Inset pitch trim tab on starboard (+Y) elevator trailing edge
  appendHorizontalBay(
    tPos,
    tIdx,
    [sec(0.24, 1, -0.003), sec(0.56, 1, -0.003)],
    tabLoop,
    true,
    true,
    true,
  );

  const makeGeo = (pos: number[], idx: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };

  return {
    hStabGeo: makeGeo(hPos, hIdx),
    elevatorsGeo: makeGeo(ePos, eIdx),
    trimTabGeo: makeGeo(tPos, tIdx),
  };
}

/**
 * Compute tail trailing edge X coordinate so the fuselage tailboom stays anchored
 * across all sweep angles (-15 deg to +45 deg).
 */
export function getTailBoundsX(c: AircraftConfig): {
  xTailStart: number;
  xTailEnd: number;
} {
  const wd = wingDerived(c);
  const cH = c.h_area_m2 / c.h_span_m;
  const xLeH = wd.x_ac_w + c.h_arm_m - 0.25 * cH;
  const xTeH = xLeH + cH;

  const taperV = 0.55;
  const cVMean = c.v_area_m2 / c.v_span_m;
  const cVRoot = (2.0 * cVMean) / (1.0 + taperV);
  const xLeVRoot = xLeH - 0.25 * cVRoot;
  const xTeVRoot = xLeVRoot + cVRoot;

  return {
    xTailStart: Math.min(xLeH, xLeVRoot),
    xTailEnd: Math.max(xTeH, xTeVRoot),
  };
}

export interface VTailGeometryBundle {
  vFinGeo: THREE.BufferGeometry;
  rudderGeo: THREE.BufferGeometry;
}

/**
 * Build Vertical Stabilizer + swept Dorsal Fin Fillet + distinct Rudder with upper horn balance.
 */
export function buildVTailBundle(c: AircraftConfig): VTailGeometryBundle {
  const wd = wingDerived(c);
  const fullLoop = generateNaca4Loop('0009', 16, c.v_tc_ratio);
  const finFwdLoop = generateNaca4SliceLoop('0009', 0, 0.61, 10, c.v_tc_ratio, false);
  const rudderLoop = generateNaca4SliceLoop('0009', 0.62, 1.0, 8, c.v_tc_ratio, true);
  const hornLoop = generateNaca4SliceLoop('0009', 0.34, 1.0, 10, c.v_tc_ratio, true);

  const cH = c.h_area_m2 / c.h_span_m;
  const xLeH = wd.x_ac_w + c.h_arm_m - 0.25 * cH;

  const taperV = 0.55;
  const cVMean = c.v_area_m2 / c.v_span_m;
  const cVRoot = (2.0 * cVMean) / (1.0 + taperV);
  const cVTip = cVRoot * taperV;
  const xLeVRoot = xLeH - 0.25 * cVRoot;
  const xTeVRoot = xLeVRoot + cVRoot;
  const sweepTan = Math.tan((28.0 * Math.PI) / 180.0);
  const zRoot = -0.62;
  const zTip = zRoot + c.v_span_m;

  const finAt = (etaV: number) => {
    const z = zRoot + etaV * c.v_span_m;
    const xLe = xLeVRoot + etaV * c.v_span_m * sweepTan;
    const chord = cVRoot + etaV * (cVTip - cVRoot);
    return { xLe, z, chord };
  };

  const appendVerticalLoft = (
    positions: number[],
    indices: number[],
    sections: Array<{ xLe: number; z: number; chord: number }>,
    rawLoop: AirfoilPoint2D[],
    capBot: boolean,
    capTop: boolean,
    splitTe: boolean,
  ) => {
    const loop = toSplitTeLoop(rawLoop, splitTe);
    const m = loop.length;
    const base = positions.length / 3;

    for (const sec of sections) {
      for (let k = 0; k < m; k++) {
        positions.push(sec.xLe + loop[k].x * sec.chord, loop[k].z * sec.chord, sec.z);
      }
    }

    const wrapLim = splitTe ? m - 1 : m;
    for (let s = 0; s < sections.length - 1; s++) {
      const rowA = base + s * m;
      const rowB = base + (s + 1) * m;
      for (let k = 0; k < wrapLim; k++) {
        const kNext = (k + 1) % m;
        indices.push(rowA + k, rowA + kNext, rowB + kNext, rowA + k, rowB + kNext, rowB + k);
      }
    }

    if (capBot) {
      addVerticalCap(positions, indices, sections[0].xLe, sections[0].z, sections[0].chord, rawLoop, false);
    }
    if (capTop) {
      const last = sections[sections.length - 1];
      addVerticalCap(positions, indices, last.xLe, last.z, last.chord, rawLoop, true);
    }
  };

  const vPos: number[] = [];
  const vIdx: number[] = [];
  const rPos: number[] = [];
  const rIdx: number[] = [];

  // 1. Dorsal fin fillet + lower fin base (etaV 0 -> 0.28)
  const xDorsalStart = xLeVRoot - 0.82;
  const knee = finAt(0.28);
  const lowerFinHingeX = xLeVRoot + 0.61 * cVRoot;
  appendVerticalLoft(
    vPos,
    vIdx,
    [
      { xLe: xDorsalStart, z: zRoot - 0.04, chord: (lowerFinHingeX - xDorsalStart) / 0.61 },
      knee,
    ],
    finFwdLoop,
    false,
    false,
    false,
  );

  // 2. Main forward stabilizer box (etaV 0.28 -> 0.84)
  const topHinge = finAt(0.84);
  appendVerticalLoft(vPos, vIdx, [knee, topHinge], finFwdLoop, false, true, false);

  // 3. Forward upper tip fairing ahead of horn balance (etaV 0.84 -> 0.98)
  const hornCapSec = finAt(0.98);
  const fwdCapLoop = generateNaca4SliceLoop('0009', 0, 0.33, 8, c.v_tc_ratio, false);
  appendVerticalLoft(vPos, vIdx, [topHinge, hornCapSec], fwdCapLoop, true, true, false);

  // 4. Lower & mid Rudder (etaV 0.06 -> 0.84, ~38% chord)
  const rudBot = finAt(0.06);
  const rudTop = finAt(0.84);
  appendVerticalLoft(
    rPos,
    rIdx,
    [
      { ...rudBot, chord: (xTeVRoot - rudBot.xLe) },
      rudTop,
    ],
    rudderLoop,
    true,
    false,
    true,
  );

  // 5. Upper aerodynamic Rudder Horn Balance (etaV 0.845 -> 1.00, extending forward to xi = 0.34)
  const hornBot = finAt(0.845);
  const hornTop = { xLe: finAt(1.0).xLe + cVTip * 0.12, z: zTip, chord: cVTip * 0.78 };
  appendVerticalLoft(rPos, rIdx, [hornBot, hornTop], hornLoop, true, true, true);

  // Also add full-chord tiny tailcone collar under rudder (etaV 0 -> 0.05)
  appendVerticalLoft(
    vPos,
    vIdx,
    [
      { xLe: xDorsalStart, z: zRoot - 0.04, chord: xTeVRoot - xDorsalStart },
      finAt(0.05),
    ],
    fullLoop,
    false,
    true,
    true,
  );

  const makeGeo = (pos: number[], idx: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };

  return {
    vFinGeo: makeGeo(vPos, vIdx),
    rudderGeo: makeGeo(rPos, rIdx),
  };
}

/**
 * Slim, subtle tapered pylon shown ONLY when x_le_root_m slides far off the cabin roof
 * (forward onto the nose or aft onto the tailboom). Returns null when wing is over cabin roof.
 */
export function buildSubtleWingPylonGeometry(
  c: AircraftConfig,
): THREE.BufferGeometry | null {
  const wd = wingDerived(c);
  const L = Math.max(2.5, c.fuselage_length_m);
  const bodyLen = Math.max(2.0, L - 0.34);
  const xCabinFront = 0.34 + 0.226 * bodyLen;
  const xOmniEnd = 0.34 + 0.485 * bodyLen;

  const xWingMid = c.x_le_root_m + 0.35 * wd.c_r;
  const overCabin =
    xWingMid >= xCabinFront - 0.05 && xWingMid <= xOmniEnd + 0.05;
  if (overCabin) {
    return null;
  }

  const loop = generateNaca4Loop('0012', 12, 0.18);
  const xLe = c.x_le_root_m + 0.12 * wd.c_r;
  const chord = Math.max(0.45, wd.c_r * 0.72);

  const positions: number[] = [];
  const indices: number[] = [];
  const m = loop.length;

  for (const z of [-0.58, -0.02]) {
    for (let k = 0; k < m; k++) {
      positions.push(xLe + loop[k].x * chord, loop[k].z * chord, z);
    }
  }
  for (let k = 0; k < m; k++) {
    const kNext = (k + 1) % m;
    indices.push(k, kNext, m + kNext, k, m + kNext, m + k);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/**
 * Build crisp dark hinge-line seam grooves around flaps, ailerons, elevators, trim tab, and rudder.
 */
export function buildControlSurfaceSeamsGeometry(
  c: AircraftConfig,
): THREE.BufferGeometry {
  const wd = wingDerived(c);
  const halfSpan = c.span_m * 0.5;
  const pts: number[] = [];

  const pushSeg = (
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
  ) => {
    pts.push(x1, y1, z1, x2, y2, z2);
  };

  const wingPt = (eta: number, signY: number, xi: number, zBias: number) => {
    const y = signY * eta * halfSpan;
    const xLe = c.x_le_root_m + eta * (wd.x_le_tip - c.x_le_root_m);
    const ch = wd.c_r + eta * (wd.c_t - wd.c_r);
    const z = eta * wd.z_tip + zBias * ch;
    return [xLe + xi * ch, y, z] as const;
  };

  for (const signY of [-1, 1]) {
    // Flap hinge groove (xi = 0.745, eta = 0.14..0.52)
    const [fx0, fy0, fz0] = wingPt(0.145, signY, 0.745, 0.036);
    const [fx1, fy1, fz1] = wingPt(0.515, signY, 0.745, 0.036);
    pushSeg(fx0, fy0, fz0, fx1, fy1, fz1);

    // Aileron hinge groove (xi = 0.775, eta = 0.54..0.95)
    const [ax0, ay0, az0] = wingPt(0.545, signY, 0.775, 0.033);
    const [ax1, ay1, az1] = wingPt(0.945, signY, 0.775, 0.033);
    pushSeg(ax0, ay0, az0, ax1, ay1, az1);
  }

  // H-tail elevator hinge groove (xi = 0.595)
  const cH = c.h_area_m2 / c.h_span_m;
  const xLeH = wd.x_ac_w + c.h_arm_m - 0.25 * cH;
  const xElev = xLeH + 0.595 * cH;
  const hHalf = c.h_span_m * 0.5 * 0.91;
  const zElev = -0.6 + 0.036 * cH;
  pushSeg(xElev, -hHalf, zElev, xElev, -0.068 * c.h_span_m * 0.5, zElev);
  pushSeg(xElev, 0.068 * c.h_span_m * 0.5, zElev, xElev, hHalf, zElev);

  // V-tail rudder hinge groove (xi = 0.615)
  const taperV = 0.55;
  const cVMean = c.v_area_m2 / c.v_span_m;
  const cVRoot = (2.0 * cVMean) / (1.0 + taperV);
  const cVTip = cVRoot * taperV;
  const xLeVRoot = xLeH - 0.25 * cVRoot;
  const sweepTan = Math.tan((28.0 * Math.PI) / 180.0);
  const zRoot = -0.62;
  const zTop = zRoot + 0.84 * c.v_span_m;
  const xRudBot = xLeVRoot + 0.06 * c.v_span_m * sweepTan + 0.615 * (cVRoot + 0.06 * (cVTip - cVRoot));
  const xRudTop = xLeVRoot + 0.84 * c.v_span_m * sweepTan + 0.615 * (cVRoot + 0.84 * (cVTip - cVRoot));
  for (const side of [-1, 1]) {
    pushSeg(
      xRudBot,
      side * 0.038 * cVRoot,
      zRoot + 0.06 * c.v_span_m,
      xRudTop,
      side * 0.038 * (cVRoot + 0.84 * (cVTip - cVRoot)),
      zTop,
    );
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return geom;
}
