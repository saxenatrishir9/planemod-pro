/**
 * Procedural BufferGeometry builders for the Main Wing, Horizontal Tail, Vertical Tail,
 * and distinct parametric 3D control surfaces (slotted flaps, ailerons, elevators + trim tab,
 * dorsal fin fillet + rudder with upper horn balance) plus hinge seam lines.
 * Coordinate frame: +X = aft, +Y = starboard, +Z = up.
 */

import * as THREE from 'three';
import {
  getAirframeVerticalOffsets,
  wingDerived,
} from '../physics/empirical.ts';
import type { AircraftConfig, PresetId } from '../physics/types.ts';
import {
  evalNaca4AtXi,
  generateNaca4Loop,
  generateNaca4SliceLoop,
  parseNaca4Code,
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

const VELIS_DROOP_START_ETA = 0.905;

/**
 * Downward wingtip droop Z-offset [m] over the outer ~9.5% span for Pipistrel Velis Electro.
 * Returns 0 for all other presets.
 */
export function getWingTipDroopOffsetZ(c: AircraftConfig, eta: number): number {
  if ((c.presetId ?? 'c172s') !== 'velis_electro' || eta <= VELIS_DROOP_START_ETA) {
    return 0.0;
  }
  const wd = wingDerived(c);
  const droopMax = Math.min(0.28, Math.max(0.18, wd.c_t * 0.4));
  const t = Math.min(
    1.0,
    Math.max(0.0, (eta - VELIS_DROOP_START_ETA) / (1.0 - VELIS_DROOP_START_ETA)),
  );
  return -droopMax * Math.pow(t, 1.55);
}

function appendRoundedTipStations(
  baseTip: LoftSection,
  signY: number,
  tipExtension: number,
  presetId: PresetId = 'c172s',
): LoftSection[] {
  const res: LoftSection[] = [];
  if (presetId === 'sr22') {
    // Sculpted upturned Cirrus wingtip cuff
    const steps = [0.32, 0.65, 0.88, 1.0];
    const liftZ = Math.min(0.16, baseTip.chord * 0.2);
    for (const t of steps) {
      const chordScale = Math.sqrt(Math.max(0.08, 1.0 - t * t * 0.9));
      const newChord = baseTip.chord * chordScale;
      const xShift = (baseTip.chord - newChord) * 0.56;
      res.push({
        xLe: baseTip.xLe + xShift,
        y: baseTip.y + signY * tipExtension * t,
        z: baseTip.z + liftZ * Math.pow(t, 1.55),
        chord: newChord,
      });
    }
    return res;
  }

  if (presetId === 'velis_electro') {
    // Continue Pipistrel downward-drooped swept composite wingtip cap smoothly
    const steps = [0.3, 0.62, 0.86, 1.0];
    const droopZ = Math.min(0.09, baseTip.chord * 0.14);
    for (const t of steps) {
      const chordScale = Math.sqrt(Math.max(0.08, 1.0 - t * t * 0.91));
      const newChord = baseTip.chord * chordScale;
      const xShift = (baseTip.chord - newChord) * 0.68;
      res.push({
        xLe: baseTip.xLe + xShift,
        y: baseTip.y + signY * tipExtension * t,
        z: baseTip.z - droopZ * Math.pow(t, 1.3),
        chord: newChord,
      });
    }
    return res;
  }

  if (presetId === 'ask21') {
    // Slender tapered rounded sailplane wingtip bow
    const steps = [0.35, 0.7, 0.9, 1.0];
    for (const t of steps) {
      const chordScale = Math.sqrt(Math.max(0.06, 1.0 - t * t * 0.93));
      const newChord = baseTip.chord * chordScale;
      const xShift = (baseTip.chord - newChord) * 0.6;
      res.push({
        xLe: baseTip.xLe + xShift,
        y: baseTip.y + signY * tipExtension * t,
        z: baseTip.z + 0.022 * t,
        chord: newChord,
      });
    }
    return res;
  }

  // c172s exact v1 Hoerner rounded tip bow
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

/**
 * Evaluate wingtip nav-light mount position matched to each preset's tip geometry curve.
 */
export function getWingTipNavLightPos(
  c: AircraftConfig,
  signY: -1 | 1,
): [number, number, number] {
  const wd = wingDerived(c);
  const { zWingRoot } = getAirframeVerticalOffsets(c);
  const presetId: PresetId = c.presetId ?? 'c172s';
  const halfSpan = c.span_m * 0.5;
  const tipExt =
    presetId === 'ask21'
      ? Math.min(0.24, wd.c_t * 0.34)
      : presetId === 'velis_electro' || presetId === 'sr22'
        ? Math.min(0.22, wd.c_t * 0.24)
        : Math.min(0.18, wd.c_t * 0.14);
  const y = signY * (halfSpan + tipExt * 0.35);
  const x = wd.x_le_tip + 0.28 * wd.c_t;
  let zTipOff = 0.008;
  if (presetId === 'sr22') zTipOff = Math.min(0.16, wd.c_t * 0.2) * 0.72;
  else if (presetId === 'velis_electro') {
    zTipOff = getWingTipDroopOffsetZ(c, 0.99) - Math.min(0.09, wd.c_t * 0.14) * 0.55;
  } else if (presetId === 'ask21') zTipOff = 0.015;
  const z = zWingRoot + wd.z_tip + zTipOff;
  return [x, y, z];
}

function wingSectionAtEta(
  c: AircraftConfig,
  wd: ReturnType<typeof wingDerived>,
  eta: number,
  signY: number,
  zOffset = 0,
): LoftSection {
  const halfSpan = c.span_m * 0.5;
  const { zWingRoot } = getAirframeVerticalOffsets(c);
  return {
    xLe: c.x_le_root_m + eta * (wd.x_le_tip - c.x_le_root_m),
    y: signY * eta * halfSpan,
    z: zWingRoot + eta * wd.z_tip,
    chord: wd.c_r + eta * (wd.c_t - wd.c_r),
    zOffset,
  };
}

export interface MainWingGeometryBundle {
  wingBodyGeo: THREE.BufferGeometry;
  wingTipAccentGeo: THREE.BufferGeometry | null;
  flapsGeo: THREE.BufferGeometry;
  flapTracksGeo: THREE.BufferGeometry;
  aileronsGeo: THREE.BufferGeometry;
}

function computeWingControlLayout(c: AircraftConfig): {
  etaFlapIn: number;
  etaFlapOut: number;
  etaMidEnd: number;
  xiFlapHinge: number;
} {
  const halfSpan = Math.max(c.span_m * 0.5, 0.5);
  const etaFlapIn = Math.min(
    0.16,
    Math.max(0.08, (c.fuselage_diameter_m * 0.48) / halfSpan),
  );
  const etaFlapOut = Math.min(
    0.76,
    Math.max(etaFlapIn + 0.04, c.flapSpanFraction ?? 0.5),
  );
  const etaMidEnd = etaFlapOut + 0.02;
  const cf = Math.min(0.38, Math.max(0.12, c.flapChordRatio ?? 0.25));
  const xiFlapHinge = 1.0 - cf;
  return { etaFlapIn, etaFlapOut, etaMidEnd, xiFlapHinge };
}

interface FlapKinematics {
  hIn: THREE.Vector3;
  quat: THREE.Quaternion;
  dxTrans: number;
  dzTrans: number;
  cf: number;
}

function computeFlapKinematics(
  secIn: LoftSection,
  secOut: LoftSection,
  xiHinge: number,
  signY: number,
  c: AircraftConfig,
): FlapKinematics {
  const defDeg = c.flapDeflectionDeg ?? 0.0;
  const { m, p, t } = parseNaca4Code(c.naca_code, c.thickness_ratio);
  const { zCamber } = evalNaca4AtXi(xiHinge, m, p, t);

  const hIn = new THREE.Vector3(
    secIn.xLe + xiHinge * secIn.chord,
    secIn.y,
    secIn.z + zCamber * secIn.chord,
  );
  const hOut = new THREE.Vector3(
    secOut.xLe + xiHinge * secOut.chord,
    secOut.y,
    secOut.z + zCamber * secOut.chord,
  );

  const axis =
    signY > 0
      ? hOut.clone().sub(hIn).normalize()
      : hIn.clone().sub(hOut).normalize();
  const thetaRad = (Math.max(0.0, defDeg) * Math.PI) / 180.0;
  const quat = new THREE.Quaternion().setFromAxisAngle(axis, thetaRad);

  const flapType = c.flapType ?? 'slotted';
  const cf = Math.min(0.38, Math.max(0.12, c.flapChordRatio ?? 0.25));
  const tDef = Math.min(1.0, Math.max(0.0, defDeg / 40.0));
  const cMean = 0.5 * (secIn.chord + secOut.chord);

  let dxTrans = 0.0;
  let dzTrans = 0.0;
  if (defDeg > 0.0) {
    if (flapType === 'fowler') {
      // Keep Fowler flap tucked cleanly behind/below wing cove (tight ~1.5-2.5% chord slot)
      dxTrans = tDef * 0.052 * cMean;
      dzTrans = -tDef * 0.038 * cMean;
    } else if (flapType === 'slotted') {
      dxTrans = tDef * 0.018 * cMean;
      dzTrans = -tDef * 0.022 * cMean;
    }
  }

  return { hIn, quat, dxTrans, dzTrans, cf };
}

function applyFlapKinematicsToPoint(
  pt: THREE.Vector3,
  kin: FlapKinematics,
): THREE.Vector3 {
  return pt
    .clone()
    .sub(kin.hIn)
    .applyQuaternion(kin.quat)
    .add(kin.hIn)
    .add(new THREE.Vector3(kin.dxTrans, 0.0, kin.dzTrans));
}

/**
 * Rotate newly appended flap vertices around the 3D swept/dihedraled hinge line
 * and apply slotted/Fowler translation when deflected.
 */
function transformHingedFlapVertices(
  positions: number[],
  startVertexIdx: number,
  kin: FlapKinematics,
  defDeg: number,
): void {
  if (defDeg <= 0.0) return;

  const tmp = new THREE.Vector3();
  const totalVerts = positions.length / 3;
  for (let v = startVertexIdx; v < totalVerts; v++) {
    const idx = v * 3;
    tmp.set(
      positions[idx] - kin.hIn.x,
      positions[idx + 1] - kin.hIn.y,
      positions[idx + 2] - kin.hIn.z,
    );
    tmp.applyQuaternion(kin.quat);
    positions[idx] = tmp.x + kin.hIn.x + kin.dxTrans;
    positions[idx + 1] = tmp.y + kin.hIn.y;
    positions[idx + 2] = tmp.z + kin.hIn.z + kin.dzTrans;
  }
}

/**
 * Append a 3-station metallic flap track / hinge bracket anchored under the wing rear spar
 * and extending cleanly to the deflected flap's underside.
 */
function appendFlapTrackBracket(
  positions: number[],
  indices: number[],
  sec: LoftSection,
  xiHinge: number,
  kin: FlapKinematics,
  c: AircraftConfig,
): void {
  const { m, p, t } = parseNaca4Code(c.naca_code, c.thickness_ratio);
  const xiAnchor = Math.max(0.46, xiHinge - 0.14);
  const xiCove = Math.max(0.55, xiHinge - 0.035);
  const xiFlapMount = Math.min(0.95, xiHinge + 0.34 * kin.cf);

  const lAnchor = evalNaca4AtXi(xiAnchor, m, p, t).lower;
  const lCove = evalNaca4AtXi(xiCove, m, p, t).lower;
  const lMount = evalNaca4AtXi(xiFlapMount, m, p, t).lower;

  const p0 = new THREE.Vector3(
    sec.xLe + lAnchor.x * sec.chord,
    sec.y,
    sec.z + lAnchor.z * sec.chord,
  );
  const p1 = new THREE.Vector3(
    sec.xLe + lCove.x * sec.chord,
    sec.y,
    sec.z + lCove.z * sec.chord,
  );
  const p2Undef = new THREE.Vector3(
    sec.xLe + lMount.x * sec.chord,
    sec.y,
    sec.z + lMount.z * sec.chord,
  );
  const p2 =
    (c.flapDeflectionDeg ?? 0) > 0
      ? applyFlapKinematicsToPoint(p2Undef, kin)
      : p2Undef;

  const defFactor = Math.min(1.0, Math.max(0.0, (c.flapDeflectionDeg ?? 0) / 30.0));
  const halfW = Math.max(0.007, 0.0065 * sec.chord);

  const stations = [
    {
      x: p0.x,
      y: p0.y,
      zTop: p0.z + 0.006 * sec.chord,
      zBot: p0.z - 0.008 * sec.chord,
    },
    {
      x: p1.x,
      y: p1.y,
      zTop: p1.z + 0.01 * sec.chord,
      zBot: p1.z - (0.015 + 0.012 * defFactor) * sec.chord,
    },
    {
      x: p2.x,
      y: p2.y,
      zTop: p2.z + 0.01 * sec.chord,
      zBot: p2.z - 0.01 * sec.chord,
    },
  ];

  const base = positions.length / 3;
  for (const st of stations) {
    positions.push(st.x, st.y - halfW, st.zTop);
    positions.push(st.x, st.y + halfW, st.zTop);
    positions.push(st.x, st.y + halfW, st.zBot);
    positions.push(st.x, st.y - halfW, st.zBot);
  }

  for (let s = 0; s < 2; s++) {
    const rA = base + s * 4;
    const rB = base + (s + 1) * 4;
    for (let k = 0; k < 4; k++) {
      const kNext = (k + 1) % 4;
      indices.push(rA + k, rB + k, rB + kNext, rA + k, rB + kNext, rA + kNext);
    }
  }

  // Front cap (-X) and rear cap (+X)
  indices.push(base, base + 3, base + 2, base, base + 2, base + 1);
  const end = base + 8;
  indices.push(end, end + 1, end + 2, end, end + 2, end + 3);
}

/**
 * Build the Main Wing forward/structural body + distinct animated inboard Flaps + outboard Ailerons.
 */
export function buildMainWingBundle(c: AircraftConfig): MainWingGeometryBundle {
  const wd = wingDerived(c);
  const { etaFlapIn, etaFlapOut, etaMidEnd, xiFlapHinge } =
    computeWingControlLayout(c);

  const fullLoop = generateNaca4Loop(c.naca_code, 22, c.thickness_ratio);
  const flapForwardLoop = generateNaca4SliceLoop(
    c.naca_code,
    0,
    xiFlapHinge - 0.008,
    14,
    c.thickness_ratio,
    false,
  );
  const aileronForwardLoop = generateNaca4SliceLoop(
    c.naca_code,
    0,
    0.77,
    14,
    c.thickness_ratio,
    false,
  );
  const flapLoop = generateNaca4SliceLoop(
    c.naca_code,
    xiFlapHinge,
    1.0,
    8,
    c.thickness_ratio,
    true,
  );
  const aileronLoop = generateNaca4SliceLoop(
    c.naca_code,
    0.78,
    1.0,
    8,
    c.thickness_ratio,
    true,
  );

  const presetId: PresetId = c.presetId ?? 'c172s';
  const halfSpan = c.span_m * 0.5;
  const tipExt =
    presetId === 'ask21'
      ? Math.min(0.24, wd.c_t * 0.34)
      : presetId === 'velis_electro' || presetId === 'sr22'
        ? Math.min(0.22, wd.c_t * 0.24)
        : Math.min(0.18, wd.c_t * 0.14);

  const wingPos: number[] = [];
  const wingIdx: number[] = [];
  const tipAccPos: number[] = [];
  const tipAccIdx: number[] = [];
  const flapPos: number[] = [];
  const flapIdx: number[] = [];
  const trackPos: number[] = [];
  const trackIdx: number[] = [];
  const ailPos: number[] = [];
  const ailIdx: number[] = [];

  for (const signY of [-1, 1]) {
    // 1. Root full-chord bay (eta 0.00 -> etaFlapIn)
    appendHorizontalBay(
      wingPos,
      wingIdx,
      [
        wingSectionAtEta(c, wd, 0.0, signY),
        wingSectionAtEta(c, wd, etaFlapIn, signY),
      ],
      fullLoop,
      false,
      true,
      true,
    );

    // 2. Flap cutout forward wing box (etaFlapIn -> etaFlapOut, chord 0..xiFlapHinge)
    appendHorizontalBay(
      wingPos,
      wingIdx,
      [
        wingSectionAtEta(c, wd, etaFlapIn, signY),
        wingSectionAtEta(c, wd, etaFlapOut, signY),
      ],
      flapForwardLoop,
      true,
      true,
      false,
    );

    // 3. Mid-rib separator (etaFlapOut -> etaMidEnd, full chord)
    appendHorizontalBay(
      wingPos,
      wingIdx,
      [
        wingSectionAtEta(c, wd, etaFlapOut, signY),
        wingSectionAtEta(c, wd, etaMidEnd, signY),
      ],
      fullLoop,
      true,
      true,
      true,
    );

    const etaAilEnd = presetId === 'velis_electro' ? 0.9 : 0.95;

    // 4. Aileron cutout forward wing box (etaMidEnd -> etaAilEnd, chord 0..0.77)
    appendHorizontalBay(
      wingPos,
      wingIdx,
      [
        wingSectionAtEta(c, wd, etaMidEnd, signY),
        wingSectionAtEta(c, wd, etaAilEnd, signY),
      ],
      aileronForwardLoop,
      true,
      true,
      false,
    );

    // 5. Wingtip bay + preset-authentic rounded/cuffed/drooped tip bow (etaAilEnd -> 1.00)
    const tipBaseSec = wingSectionAtEta(
      c,
      wd,
      0.985,
      signY,
      getWingTipDroopOffsetZ(c, 0.985),
    );
    const tipBase: LoftSection = {
      xLe: tipBaseSec.xLe,
      y: signY * (halfSpan - tipExt * 0.35),
      z: tipBaseSec.z + (tipBaseSec.zOffset ?? 0),
      chord: tipBaseSec.chord,
    };
    if (presetId === 'ask21') {
      const tipSplitSec = wingSectionAtEta(c, wd, 0.962, signY);
      appendHorizontalBay(
        wingPos,
        wingIdx,
        [wingSectionAtEta(c, wd, 0.95, signY), tipSplitSec],
        fullLoop,
        true,
        true,
        true,
      );
      appendHorizontalBay(
        tipAccPos,
        tipAccIdx,
        [
          tipSplitSec,
          tipBase,
          ...appendRoundedTipStations(tipBase, signY, tipExt, presetId),
        ],
        fullLoop,
        true,
        true,
        true,
      );
    } else if (presetId === 'velis_electro') {
      const droopStations = [0.9, 0.925, 0.95, 0.975].map((eta) =>
        wingSectionAtEta(c, wd, eta, signY, getWingTipDroopOffsetZ(c, eta)),
      );
      appendHorizontalBay(
        wingPos,
        wingIdx,
        [
          ...droopStations,
          tipBase,
          ...appendRoundedTipStations(tipBase, signY, tipExt, presetId),
        ],
        fullLoop,
        true,
        true,
        true,
      );
    } else {
      appendHorizontalBay(
        wingPos,
        wingIdx,
        [
          wingSectionAtEta(c, wd, 0.95, signY),
          tipBase,
          ...appendRoundedTipStations(tipBase, signY, tipExt, presetId),
        ],
        fullLoop,
        true,
        true,
        true,
      );
    }

    // 6. Animated hinged Flap (flush at 0 deg, rotated around local hinge line + tight slot/Fowler translation)
    const flapStartVert = flapPos.length / 3;
    const etaTrackStart = etaFlapIn + 0.003;
    const etaTrackEnd = etaFlapOut - 0.003;
    const flapSecIn = wingSectionAtEta(c, wd, etaTrackStart, signY);
    const flapSecOut = wingSectionAtEta(c, wd, etaTrackEnd, signY);
    appendHorizontalBay(
      flapPos,
      flapIdx,
      [flapSecIn, flapSecOut],
      flapLoop,
      true,
      true,
      true,
    );
    const flapKin = computeFlapKinematics(
      flapSecIn,
      flapSecOut,
      xiFlapHinge,
      signY,
      c,
    );
    transformHingedFlapVertices(
      flapPos,
      flapStartVert,
      flapKin,
      c.flapDeflectionDeg ?? 0.0,
    );

    // 6b. Metallic flap tracks / hinge brackets (16%, 50%, 84% of flapped span)
    for (const frac of [0.16, 0.5, 0.84]) {
      const etaTrack = etaTrackStart + frac * (etaTrackEnd - etaTrackStart);
      const trackSec = wingSectionAtEta(c, wd, etaTrack, signY);
      appendFlapTrackBracket(
        trackPos,
        trackIdx,
        trackSec,
        xiFlapHinge,
        flapKin,
        c,
      );
    }

    // 7. Outboard Aileron (etaMidEnd+0.005 -> etaAilEnd-0.005)
    appendHorizontalBay(
      ailPos,
      ailIdx,
      [
        wingSectionAtEta(c, wd, etaMidEnd + 0.005, signY),
        wingSectionAtEta(c, wd, etaAilEnd - 0.005, signY),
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
    wingTipAccentGeo: tipAccPos.length > 0 ? makeGeo(tipAccPos, tipAccIdx) : null,
    flapsGeo: makeGeo(flapPos, flapIdx),
    flapTracksGeo: makeGeo(trackPos, trackIdx),
    aileronsGeo: makeGeo(ailPos, ailIdx),
  };
}

export interface HTailGeometryBundle {
  hStabGeo: THREE.BufferGeometry;
  elevatorsGeo: THREE.BufferGeometry;
  trimTabGeo: THREE.BufferGeometry;
}

function computeHTailAnchor(c: AircraftConfig): {
  cH: number;
  xLeH: number;
  zTail: number;
} {
  const wd = wingDerived(c);
  const cH = c.h_area_m2 / c.h_span_m;
  const xLeHConv = wd.x_ac_w + c.h_arm_m - 0.25 * cH;
  const { zHTail } = getAirframeVerticalOffsets(c);

  if ((c.tailConfig ?? 'conventional') === 't_tail') {
    const taperV = 0.55;
    const cVMean = c.v_area_m2 / c.v_span_m;
    const cVRoot = (2.0 * cVMean) / (1.0 + taperV);
    const xLeVRoot = xLeHConv - 0.25 * cVRoot;
    const sweepTan = Math.tan((28.0 * Math.PI) / 180.0);
    const xLeVTop = xLeVRoot + 0.94 * c.v_span_m * sweepTan;
    return {
      cH,
      xLeH: xLeVTop - 0.04 * cH,
      zTail: zHTail,
    };
  }

  return { cH, xLeH: xLeHConv, zTail: zHTail };
}

/**
 * Build the Horizontal Tail stabilizer + distinct left/right Elevators + starboard Pitch Trim Tab.
 */
export function buildHTailBundle(c: AircraftConfig): HTailGeometryBundle {
  const fullLoop = generateNaca4Loop('0009', 16, c.h_tc_ratio);
  const stabLoop = generateNaca4SliceLoop('0009', 0, 0.59, 10, c.h_tc_ratio, false);
  const elevLoop = generateNaca4SliceLoop('0009', 0.60, 1.0, 8, c.h_tc_ratio, true);
  const tabLoop = generateNaca4SliceLoop('0009', 0.85, 1.02, 5, c.h_tc_ratio, true);

  const { cH, xLeH, zTail } = computeHTailAnchor(c);
  const halfSpan = c.h_span_m * 0.5;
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
  const xLeHConv = wd.x_ac_w + c.h_arm_m - 0.25 * cH;
  const { xLeH } = computeHTailAnchor(c);
  const xTeH = xLeH + cH;

  const taperV = 0.55;
  const cVMean = c.v_area_m2 / c.v_span_m;
  const cVRoot = (2.0 * cVMean) / (1.0 + taperV);
  const xLeVRoot = xLeHConv - 0.25 * cVRoot;
  const xTeVRoot = xLeVRoot + cVRoot;

  return {
    xTailStart: Math.min(xLeH, xLeVRoot),
    xTailEnd: Math.max(xTeH, xTeVRoot),
  };
}

export interface VTailGeometryBundle {
  vFinGeo: THREE.BufferGeometry;
  vFinAccentGeo: THREE.BufferGeometry | null;
  rudderGeo: THREE.BufferGeometry;
  rudderAccentGeo: THREE.BufferGeometry | null;
  ventralFinGeo: THREE.BufferGeometry | null;
}

/**
 * Build Vertical Stabilizer + swept Dorsal Fin Fillet + distinct Rudder with upper horn balance.
 * Includes preset accents (ASK-21 high-vis lower rudder, Velis lower fin + ventral skid bumper).
 */
export function buildVTailBundle(c: AircraftConfig): VTailGeometryBundle {
  const wd = wingDerived(c);
  const presetId: PresetId = c.presetId ?? 'c172s';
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
  const vAccPos: number[] = [];
  const vAccIdx: number[] = [];
  const rPos: number[] = [];
  const rIdx: number[] = [];
  const rAccPos: number[] = [];
  const rAccIdx: number[] = [];
  const ventralPos: number[] = [];
  const ventralIdx: number[] = [];

  // 1. Dorsal fin fillet + lower fin base (etaV 0 -> 0.28)
  const xDorsalStart = xLeVRoot - (presetId === 'ask21' || presetId === 'velis_electro' ? 0.52 : 0.82);
  const knee = finAt(0.28);
  const lowerFinHingeX = xLeVRoot + 0.61 * cVRoot;
  const topHinge = finAt(0.84);
  if (presetId === 'velis_electro') {
    // Navy lower stabilizer + dorsal block (etaV 0 -> 0.44), white upper fin (etaV 0.44 -> 0.84)
    const finSplit = finAt(0.44);
    appendVerticalLoft(
      vAccPos,
      vAccIdx,
      [
        { xLe: xDorsalStart, z: zRoot - 0.04, chord: (lowerFinHingeX - xDorsalStart) / 0.61 },
        knee,
      ],
      finFwdLoop,
      false,
      false,
      false,
    );
    appendVerticalLoft(vAccPos, vAccIdx, [knee, finSplit], finFwdLoop, false, true, false);
    appendVerticalLoft(vPos, vIdx, [finSplit, topHinge], finFwdLoop, true, true, false);
  } else {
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
    appendVerticalLoft(vPos, vIdx, [knee, topHinge], finFwdLoop, false, true, false);
  }

  // 3. Forward upper tip fairing ahead of horn balance (etaV 0.84 -> 0.98)
  const hornCapSec = finAt(0.98);
  const fwdCapLoop = generateNaca4SliceLoop('0009', 0, 0.33, 8, c.v_tc_ratio, false);
  appendVerticalLoft(vPos, vIdx, [topHinge, hornCapSec], fwdCapLoop, true, true, false);

  // 4. Rudder (with split lower color block on ASK-21 / Velis Electro)
  const rudBot = finAt(0.06);
  const rudTop = finAt(0.84);
  const accEta =
    presetId === 'ask21' ? 0.44 : presetId === 'velis_electro' ? 0.48 : 0.06;
  if (accEta > 0.06) {
    const rudMid = finAt(accEta);
    appendVerticalLoft(
      rAccPos,
      rAccIdx,
      [
        { ...rudBot, chord: xTeVRoot - rudBot.xLe },
        rudMid,
      ],
      rudderLoop,
      true,
      true,
      true,
    );
    appendVerticalLoft(
      rPos,
      rIdx,
      [rudMid, rudTop],
      rudderLoop,
      true,
      false,
      true,
    );
  } else {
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
  }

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

  // 6. Ventral tail bumper / skid fin neatly attached beneath Velis Electro tailboom
  if (presetId === 'velis_electro') {
    const ventDepth = Math.min(0.14, c.v_span_m * 0.11);
    const ventTop = {
      xLe: xLeVRoot + 0.12 * cVRoot,
      z: zRoot + 0.03,
      chord: cVRoot * 0.72,
    };
    const ventBot = {
      xLe: xLeVRoot + 0.30 * cVRoot,
      z: zRoot - ventDepth,
      chord: cVRoot * 0.38,
    };
    appendVerticalLoft(
      ventralPos,
      ventralIdx,
      [ventBot, ventTop],
      fullLoop,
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
    vFinGeo: makeGeo(vPos, vIdx),
    vFinAccentGeo: vAccPos.length > 0 ? makeGeo(vAccPos, vAccIdx) : null,
    rudderGeo: makeGeo(rPos, rIdx),
    rudderAccentGeo: rAccPos.length > 0 ? makeGeo(rAccPos, rAccIdx) : null,
    ventralFinGeo: ventralPos.length > 0 ? makeGeo(ventralPos, ventralIdx) : null,
  };
}

/**
 * Slim, subtle tapered pylon shown ONLY when x_le_root_m slides far off the cabin roof
 * (forward onto the nose or aft onto the tailboom). Returns null when wing is over cabin roof.
 */
export function buildSubtleWingPylonGeometry(
  c: AircraftConfig,
): THREE.BufferGeometry | null {
  if ((c.wingMount ?? 'high') !== 'high') {
    return null;
  }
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
 * Streamlined Karman wing-root fillets for low-wing composite airframes (e.g. SR22).
 */
export function buildWingRootFilletGeometry(
  c: AircraftConfig,
): THREE.BufferGeometry | null {
  if ((c.wingMount ?? 'high') !== 'low') {
    return null;
  }
  const wd = wingDerived(c);
  const { zWingRoot } = getAirframeVerticalOffsets(c);
  const rFus = c.fuselage_diameter_m * 0.5;
  const fullLoop = generateNaca4Loop(
    c.naca_code,
    18,
    Math.min(0.22, c.thickness_ratio * 1.38),
  );

  const pos: number[] = [];
  const idx: number[] = [];

  for (const signY of [-1, 1]) {
    const secIn: LoftSection = {
      xLe: c.x_le_root_m - 0.16 * wd.c_r,
      y: signY * Math.max(0.18, rFus * 0.56),
      z: zWingRoot + 0.035,
      chord: wd.c_r * 1.24,
    };
    const secMid: LoftSection = {
      xLe: c.x_le_root_m - 0.05 * wd.c_r,
      y: signY * Math.max(0.28, rFus * 0.96),
      z: zWingRoot + 0.014 + Math.min(0.15, (rFus * 0.96) * Math.tan(wd.dihedral_rad)) * 0.65,
      chord: wd.c_r * 1.07,
    };
    const secOut = wingSectionAtEta(
      c,
      wd,
      Math.min(0.13, (rFus * 1.18) / Math.max(0.5, c.span_m * 0.5)),
      signY,
    );
    appendHorizontalBay(pos, idx, [secIn, secMid, secOut], fullLoop, true, true, true);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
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

  const { zWingRoot } = getAirframeVerticalOffsets(c);

  const wingPt = (eta: number, signY: number, xi: number, zBias: number) => {
    const y = signY * eta * halfSpan;
    const xLe = c.x_le_root_m + eta * (wd.x_le_tip - c.x_le_root_m);
    const ch = wd.c_r + eta * (wd.c_t - wd.c_r);
    const z = zWingRoot + eta * wd.z_tip + zBias * ch;
    return [xLe + xi * ch, y, z] as const;
  };

  const { etaFlapIn, etaFlapOut, etaMidEnd, xiFlapHinge } =
    computeWingControlLayout(c);

  const presetId: PresetId = c.presetId ?? 'c172s';
  const etaAilOut = presetId === 'velis_electro' ? 0.895 : 0.945;

  for (const signY of [-1, 1]) {
    // Flap hinge groove (xi = xiFlapHinge - 0.005, eta = etaFlapIn..etaFlapOut)
    const [fx0, fy0, fz0] = wingPt(
      etaFlapIn + 0.003,
      signY,
      xiFlapHinge - 0.005,
      0.036,
    );
    const [fx1, fy1, fz1] = wingPt(
      etaFlapOut - 0.003,
      signY,
      xiFlapHinge - 0.005,
      0.036,
    );
    pushSeg(fx0, fy0, fz0, fx1, fy1, fz1);

    // Aileron hinge groove (xi = 0.775, eta = etaMidEnd..etaAilOut)
    const [ax0, ay0, az0] = wingPt(etaMidEnd + 0.005, signY, 0.775, 0.033);
    const [ax1, ay1, az1] = wingPt(etaAilOut, signY, 0.775, 0.033);
    pushSeg(ax0, ay0, az0, ax1, ay1, az1);
  }

  // H-tail elevator hinge groove (xi = 0.595)
  const { cH, xLeH, zTail } = computeHTailAnchor(c);
  const xLeHConv = wd.x_ac_w + c.h_arm_m - 0.25 * cH;
  const xElev = xLeH + 0.595 * cH;
  const hHalf = c.h_span_m * 0.5 * 0.91;
  const zElev = zTail + 0.036 * cH;
  pushSeg(xElev, -hHalf, zElev, xElev, -0.068 * c.h_span_m * 0.5, zElev);
  pushSeg(xElev, 0.068 * c.h_span_m * 0.5, zElev, xElev, hHalf, zElev);

  // V-tail rudder hinge groove (xi = 0.615)
  const taperV = 0.55;
  const cVMean = c.v_area_m2 / c.v_span_m;
  const cVRoot = (2.0 * cVMean) / (1.0 + taperV);
  const cVTip = cVRoot * taperV;
  const xLeVRoot = xLeHConv - 0.25 * cVRoot;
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
