/**
 * Procedural BufferGeometry builders for the Main Wing, Horizontal Tail, and Vertical Tail.
 * Uses the exact coordinate frame of src/physics/vlm.ts:
 *   +X = aft, +Y = starboard, +Z = up
 *   Main wing root LE at (x_le_root_m, 0, 0)
 *   H-tail at z = -0.60 m
 *
 * All sharp creases (trailing edge, wing root dihedral/sweep seam, and wingtip end-caps)
 * use split vertices so smooth shading never pinches or warps.
 */

import * as THREE from 'three';
import { wingDerived } from '../physics/empirical.ts';
import type { AircraftConfig } from '../physics/types.ts';
import { generateNaca4Loop, type AirfoilPoint2D } from './naca.ts';

interface LoftSection {
  xLe: number;
  y: number;
  z: number;
  chord: number;
}

/**
 * Convert a closed NACA loop (which shares TE at index 0) into an open-ended
 * array of 2*n + 1 points where TE appears at both index 0 (upper TE) and index 2*n (lower TE)
 * so vertex normals split cleanly across the sharp trailing edge.
 */
function toSplitTeLoop(loop: AirfoilPoint2D[]): AirfoilPoint2D[] {
  return [...loop, loop[0]];
}

/**
 * Append a lofted half-span surface (exactly 2 stations: inb -> outb) with split TE
 * and an outward-facing tip cap at the outboard station.
 */
function buildSymmetricWingGeometry(
  leftTip: LoftSection,
  root: LoftSection,
  rightTip: LoftSection,
  rawLoop: AirfoilPoint2D[],
  nPointsPerSurface: number,
): THREE.BufferGeometry {
  const loop = toSplitTeLoop(rawLoop);
  const m = loop.length; // 2*n + 1
  const positions: number[] = [];
  const indices: number[] = [];

  const addLoftPair = (secA: LoftSection, secB: LoftSection) => {
    const base = positions.length / 3;
    const dy = secB.y - secA.y;

    for (const sec of [secA, secB]) {
      for (let k = 0; k < m; k++) {
        const pt = loop[k];
        positions.push(
          sec.xLe + pt.x * sec.chord,
          sec.y,
          sec.z + pt.z * sec.chord,
        );
      }
    }

    // Loft segments k = 0 .. m-2 (no wrap across split TE)
    for (let k = 0; k < m - 1; k++) {
      const a0 = base + k;
      const a1 = base + k + 1;
      const b0 = base + m + k;
      const b1 = base + m + k + 1;
      if (dy >= 0) {
        indices.push(a0, b0, b1, a0, b1, a1);
      } else {
        indices.push(a0, a1, b1, a0, b1, b0);
      }
    }
  };

  // Separate left and right half-wings so root sweep/dihedral crease stays crisp
  addLoftPair(leftTip, root);
  addLoftPair(root, rightTip);

  // Separate vertex sets for flat tip caps with true outward normals
  const addTipCap = (sec: LoftSection, outwardPositiveY: boolean) => {
    const base = positions.length / 3;
    for (let k = 0; k < rawLoop.length; k++) {
      const pt = rawLoop[k];
      positions.push(
        sec.xLe + pt.x * sec.chord,
        sec.y,
        sec.z + pt.z * sec.chord,
      );
    }

    const n = nPointsPerSurface;
    // TE tip triangle: (0, 2n-1, 1) has outward +Y normal
    if (outwardPositiveY) {
      indices.push(base + 0, base + (2 * n - 1), base + 1);
    } else {
      indices.push(base + 0, base + 1, base + (2 * n - 1));
    }

    // Interior chordwise quads from upper(i) to lower(2n - i)
    for (let i = 1; i < n - 1; i++) {
      const u0 = base + i;
      const u1 = base + i + 1;
      const l0 = base + (2 * n - i);
      const l1 = base + (2 * n - (i + 1));
      if (outwardPositiveY) {
        indices.push(u0, l1, u1, u0, l0, l1);
      } else {
        indices.push(u0, u1, l1, u0, l1, l0);
      }
    }

    // LE tip triangle: (n-1, n+1, n) has outward +Y normal
    if (outwardPositiveY) {
      indices.push(base + (n - 1), base + (n + 1), base + n);
    } else {
      indices.push(base + (n - 1), base + n, base + (n + 1));
    }
  };

  addTipCap(leftTip, false);
  addTipCap(rightTip, true);

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Build the symmetric Main Wing geometry from AircraftConfig.
 */
export function buildMainWingGeometry(c: AircraftConfig): THREE.BufferGeometry {
  const wd = wingDerived(c);
  const nPts = 22;
  const loop = generateNaca4Loop(c.naca_code, nPts, c.thickness_ratio);
  const halfSpan = c.span_m * 0.5;

  return buildSymmetricWingGeometry(
    { xLe: wd.x_le_tip, y: -halfSpan, z: wd.z_tip, chord: wd.c_t },
    { xLe: c.x_le_root_m, y: 0.0, z: 0.0, chord: wd.c_r },
    { xLe: wd.x_le_tip, y: halfSpan, z: wd.z_tip, chord: wd.c_t },
    loop,
    nPts,
  );
}

/**
 * Build the symmetric Horizontal Tail geometry at z = -0.60 m.
 */
export function buildHorizontalTailGeometry(
  c: AircraftConfig,
): THREE.BufferGeometry {
  const wd = wingDerived(c);
  const nPts = 18;
  const loop = generateNaca4Loop('0009', nPts, c.h_tc_ratio);

  const cH = c.h_area_m2 / c.h_span_m;
  const xLeH = wd.x_ac_w + c.h_arm_m - 0.25 * cH;
  const halfSpan = c.h_span_m * 0.5;
  const zTail = -0.6;

  return buildSymmetricWingGeometry(
    { xLe: xLeH, y: -halfSpan, z: zTail, chord: cH },
    { xLe: xLeH, y: 0.0, z: zTail, chord: cH },
    { xLe: xLeH, y: halfSpan, z: zTail, chord: cH },
    loop,
    nPts,
  );
}

/**
 * Compute tail trailing edge X coordinate so the fuselage tailboom can stay anchored
 * across all sweep angles (-15° to +45°).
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

/**
 * Build the Vertical Tail geometry extending upward from the tailcone centerline.
 */
export function buildVerticalTailGeometry(
  c: AircraftConfig,
): THREE.BufferGeometry {
  const wd = wingDerived(c);
  const nPts = 18;
  const rawLoop = generateNaca4Loop('0009', nPts, c.v_tc_ratio);
  const loop = toSplitTeLoop(rawLoop);
  const m = loop.length;

  const cH = c.h_area_m2 / c.h_span_m;
  const xLeH = wd.x_ac_w + c.h_arm_m - 0.25 * cH;

  const taperV = 0.55;
  const cVMean = c.v_area_m2 / c.v_span_m;
  const cVRoot = (2.0 * cVMean) / (1.0 + taperV);
  const cVTip = cVRoot * taperV;
  const xLeVRoot = xLeH - 0.25 * cVRoot;
  const xLeVTip = xLeVRoot + c.v_span_m * Math.tan((28.0 * Math.PI) / 180.0);
  const zRoot = -0.62;
  const zTip = zRoot + c.v_span_m;

  const vSections = [
    { xLe: xLeVRoot, z: zRoot, chord: cVRoot },
    { xLe: xLeVTip, z: zTip, chord: cVTip },
  ];

  const positions: number[] = [];
  const indices: number[] = [];

  for (let s = 0; s < vSections.length; s++) {
    const sec = vSections[s];
    for (let k = 0; k < m; k++) {
      const pt = loop[k];
      positions.push(sec.xLe + pt.x * sec.chord, pt.z * sec.chord, sec.z);
    }
  }

  for (let k = 0; k < m - 1; k++) {
    const a0 = k;
    const a1 = k + 1;
    const b0 = m + k;
    const b1 = m + k + 1;
    indices.push(a0, a1, b1, a0, b1, b0);
  }

  // Separate tip cap vertices for +Z outward normal
  const tipBase = positions.length / 3;
  const tipSec = vSections[1];
  for (let k = 0; k < rawLoop.length; k++) {
    const pt = rawLoop[k];
    positions.push(tipSec.xLe + pt.x * tipSec.chord, pt.z * tipSec.chord, tipSec.z);
  }
  indices.push(tipBase + 0, tipBase + 1, tipBase + (2 * nPts - 1));
  for (let i = 1; i < nPts - 1; i++) {
    const u0 = tipBase + i;
    const u1 = tipBase + i + 1;
    const l0 = tipBase + (2 * nPts - i);
    const l1 = tipBase + (2 * nPts - (i + 1));
    indices.push(u0, u1, l1, u0, l1, l0);
  }
  indices.push(tipBase + (nPts - 1), tipBase + nPts, tipBase + (nPts + 1));

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}
