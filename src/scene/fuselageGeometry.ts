/**
 * Procedural Cessna 172S fuselage, flush cockpit glass, dynamic tailboom,
 * anchored wing struts, and sculpted propeller blade/spinner geometry.
 * Coordinate frame: +X = aft, +Y = starboard, +Z = up.
 */

import * as THREE from 'three';
import { wingDerived } from '../physics/empirical.ts';
import type { AircraftConfig } from '../physics/types.ts';
import { parseNaca4Code } from './naca.ts';
import { getTailBoundsX } from './wingGeometry.ts';

interface FuselageStation {
  x: number;
  zCenter: number;
  ry: number;
  rzTop: number;
  rzBot: number;
  boxiness: number; // 0 = ellipse, 1 = rounded rectangle (flat-sided cabin)
  /** Zone tag for multi-material flush cockpit glass */
  zone: 'body' | 'windshield' | 'cabin_front' | 'cabin_rear';
}

/**
 * Evaluate a single ring of N points on a superellipse cross-section.
 */
function sampleStationRing(st: FuselageStation, nRadial: number): number[][] {
  const exp = 2.0 / (1.0 + st.boxiness * 1.35);
  const ring: number[][] = [];
  for (let k = 0; k < nRadial; k++) {
    const theta = (2.0 * Math.PI * k) / nRadial;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    const yUnit = Math.sign(cosT) * Math.pow(Math.abs(cosT), exp);
    const zUnit = Math.sign(sinT) * Math.pow(Math.abs(sinT), exp);

    const y = st.ry * yUnit;
    const rz = zUnit >= 0 ? st.rzTop : st.rzBot;
    const z = st.zCenter + rz * zUnit;
    ring.push([st.x, y, z]);
  }
  return ring;
}

/**
 * Determine whether a quad between station A and B at radial angle thetaMid
 * belongs to flush tinted cockpit glass (material index 1) or painted skin (material index 0).
 */
function isGlassQuad(
  zoneA: FuselageStation['zone'],
  zoneB: FuselageStation['zone'],
  thetaDeg: number,
): boolean {
  // Normalize thetaDeg to [0, 360) where 0 = +Y, 90 = +Z (roof), 180 = -Y, 270 = -Z (belly)
  const a = ((thetaDeg % 360) + 360) % 360;

  // Windshield: upper sloped deck across the front and upper corners
  if (zoneA === 'windshield' && zoneB === 'cabin_front') {
    return a >= 22 && a <= 158;
  }

  // Cabin front & rear side windows (leaving central roof and door pillars painted)
  if (
    (zoneA === 'cabin_front' && zoneB === 'cabin_front') ||
    (zoneA === 'cabin_front' && zoneB === 'cabin_rear')
  ) {
    const onStarboardWindow = a >= 18 && a <= 56;
    const onPortWindow = a >= 124 && a <= 162;
    return onStarboardWindow || onPortWindow;
  }

  // Rear cabin quarter windows tapering toward tailboom
  if (zoneA === 'cabin_rear' && zoneB === 'cabin_rear') {
    const onStarboardWindow = a >= 20 && a <= 48;
    const onPortWindow = a >= 132 && a <= 160;
    return onStarboardWindow || onPortWindow;
  }

  return false;
}

/**
 * Loft the Cessna 172S fuselage with two material groups:
 *   Group 0: Painted fuselage aluminum skin
 *   Group 1: Flush dark-tinted cockpit windshield & cabin side windows
 * Vertex normals are split along material boundaries so glass edges render crisply.
 */
export function buildFuselageGeometry(c: AircraftConfig): THREE.BufferGeometry {
  const R = c.fuselage_diameter_m * 0.5;
  const wd = wingDerived(c);
  const { xTailStart, xTailEnd } = getTailBoundsX(c);

  // Dynamically extend tailboom so H-tail and V-tail never detach at high sweep
  const tailEndX = Math.max(c.fuselage_length_m, xTailEnd + 0.15);

  // Anchor cabin roof and windshield cleanly to wing root LE/TE
  const xCabinStart = c.x_le_root_m - 0.02;
  const xWindshieldBase = Math.max(0.95, xCabinStart - 0.52);
  const xCabinMidPost = xCabinStart + wd.c_r * 0.48;
  const xCabinEnd = Math.min(tailEndX - 2.3, xCabinStart + wd.c_r * 1.02);
  const xRearWindowEnd = Math.min(tailEndX - 1.65, xCabinEnd + 0.65);

  const xTailAnchor = Math.max(xRearWindowEnd + 0.35, Math.min(tailEndX - 0.6, xTailStart - 0.12));
  const xTailMid = xRearWindowEnd + 0.55 * (xTailAnchor - xRearWindowEnd);

  // Wing root seats into cabin roof at z ~ 0.0 (airfoil thickness ~ +/-0.09 m)
  const zCabinRoof = 0.02;
  const zCabinFloor = -1.16;
  const zCabinCenter = 0.5 * (zCabinRoof + zCabinFloor); // -0.57
  const rzCabinHalf = 0.5 * (zCabinRoof - zCabinFloor);  //  0.59

  const stations: FuselageStation[] = [
    // Firewall / cowling front behind spinner (spinner is a separate smooth mesh)
    { x: 0.33, zCenter: -0.60, ry: R * 0.42, rzTop: R * 0.38, rzBot: R * 0.40, boxiness: 0.15, zone: 'body' },
    { x: 0.44, zCenter: -0.62, ry: R * 0.76, rzTop: R * 0.56, rzBot: R * 0.62, boxiness: 0.40, zone: 'body' },
    { x: 1.05, zCenter: -0.64, ry: R * 0.92, rzTop: R * 0.64, rzBot: R * 0.78, boxiness: 0.60, zone: 'body' },
    // Cowl deck / base of windshield
    { x: xWindshieldBase, zCenter: -0.68, ry: R * 0.96, rzTop: 0.36, rzBot: 0.48, boxiness: 0.72, zone: 'windshield' },
    // Windshield top -> flat-sided cabin start (under wing LE)
    { x: xCabinStart, zCenter: zCabinCenter, ry: R * 1.02, rzTop: rzCabinHalf, rzBot: rzCabinHalf, boxiness: 0.90, zone: 'cabin_front' },
    // Mid-cabin B-pillar post (frames front door window & rear cabin window)
    { x: xCabinMidPost - 0.04, zCenter: zCabinCenter, ry: R * 1.03, rzTop: rzCabinHalf, rzBot: rzCabinHalf, boxiness: 0.92, zone: 'cabin_front' },
    { x: xCabinMidPost + 0.04, zCenter: zCabinCenter, ry: R * 1.03, rzTop: rzCabinHalf, rzBot: rzCabinHalf, boxiness: 0.92, zone: 'cabin_rear' },
    // Cabin aft (wing TE)
    { x: xCabinEnd, zCenter: zCabinCenter, ry: R * 0.98, rzTop: rzCabinHalf - 0.02, rzBot: rzCabinHalf - 0.02, boxiness: 0.85, zone: 'cabin_rear' },
    // Rear window taper down into tailboom
    { x: xRearWindowEnd, zCenter: -0.59, ry: R * 0.70, rzTop: 0.36, rzBot: 0.44, boxiness: 0.50, zone: 'body' },
    // Mid tailboom
    { x: xTailMid, zCenter: -0.60, ry: R * 0.46, rzTop: 0.27, rzBot: 0.30, boxiness: 0.25, zone: 'body' },
    // Empennage cradle (always cradles H-tail at z = -0.60 and V-tail root at z = -0.62)
    { x: xTailAnchor, zCenter: -0.60, ry: R * 0.28, rzTop: 0.20, rzBot: 0.22, boxiness: 0.15, zone: 'body' },
    // Tailcone tip
    { x: tailEndX, zCenter: -0.60, ry: R * 0.12, rzTop: 0.12, rzBot: 0.12, boxiness: 0.0, zone: 'body' },
  ];

  const nRadial = 36; // 10 deg angular increments for crisp window sill alignments
  const rings = stations.map((st) => sampleStationRing(st, nRadial));

  const bodyPositions: number[] = [];
  const bodyNormals: number[] = [];
  const glassPositions: number[] = [];
  const glassNormals: number[] = [];

  // Precompute smooth station-grid normals on the continuous fuselage surface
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

  const pushTri = (
    posArr: number[],
    normArr: number[],
    i0: number,
    i1: number,
    i2: number,
  ) => {
    posArr.push(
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
    normArr.push(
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
    const stB = stations[s + 1];
    const rowA = s * nRadial;
    const rowB = (s + 1) * nRadial;

    for (let k = 0; k < nRadial; k++) {
      const kNext = (k + 1) % nRadial;
      const thetaMidDeg = ((k + 0.5) / nRadial) * 360.0;
      const glass = isGlassQuad(stA.zone, stB.zone, thetaMidDeg);

      const a0 = rowA + k;
      const a1 = rowA + kNext;
      const b0 = rowB + k;
      const b1 = rowB + kNext;

      if (glass) {
        pushTri(glassPositions, glassNormals, a0, a1, b1);
        pushTri(glassPositions, glassNormals, a0, b1, b0);
      } else {
        pushTri(bodyPositions, bodyNormals, a0, a1, b1);
        pushTri(bodyPositions, bodyNormals, a0, b1, b0);
      }
    }
  }

  // Cap front firewall at station 0 (-X outward normal)
  const frontCenter = [stations[0].x, 0.0, stations[0].zCenter];
  for (let k = 0; k < nRadial; k++) {
    const kNext = (k + 1) % nRadial;
    const p1 = rings[0][kNext];
    const p2 = rings[0][k];
    bodyPositions.push(...frontCenter, ...p1, ...p2);
    bodyNormals.push(-1, 0, 0, -1, 0, 0, -1, 0, 0);
  }

  // Cap tailcone tip (+X outward normal)
  const tailIdx = stations.length - 1;
  const tailCenter = [stations[tailIdx].x, 0.0, stations[tailIdx].zCenter];
  for (let k = 0; k < nRadial; k++) {
    const kNext = (k + 1) % nRadial;
    const p1 = rings[tailIdx][k];
    const p2 = rings[tailIdx][kNext];
    bodyPositions.push(...tailCenter, ...p1, ...p2);
    bodyNormals.push(1, 0, 0, 1, 0, 0, 1, 0, 0);
  }

  tmpGeom.dispose();

  const bodyVertexCount = bodyPositions.length / 3;
  const glassVertexCount = glassPositions.length / 3;

  const combinedPositions = new Float32Array(
    bodyPositions.length + glassPositions.length,
  );
  combinedPositions.set(bodyPositions, 0);
  combinedPositions.set(glassPositions, bodyPositions.length);

  const combinedNormals = new Float32Array(
    bodyNormals.length + glassNormals.length,
  );
  combinedNormals.set(bodyNormals, 0);
  combinedNormals.set(glassNormals, bodyNormals.length);

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(combinedPositions, 3));
  geom.setAttribute('normal', new THREE.BufferAttribute(combinedNormals, 3));
  geom.addGroup(0, bodyVertexCount, 0);
  geom.addGroup(bodyVertexCount, glassVertexCount, 1);
  return geom;
}

/**
 * Build a streamlined parabolic propeller spinner cone aligned along +X (nose at x=0, base at x=0.35).
 */
export function buildSpinnerGeometry(radius = 0.21, length = 0.35): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const n = 14;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const r = radius * Math.pow(t, 0.62);
    const x = t * length;
    pts.push(new THREE.Vector2(r, x));
  }
  const geom = new THREE.LatheGeometry(pts, 28);
  // Rotate LatheGeometry (axis +Y) so nose tip is at x=0 and base is at x=length
  geom.rotateZ(-Math.PI / 2);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Build a single tapered, twisted airfoil-like propeller blade along +Z (from r=0.08 to r=0.90 m).
 */
export function buildPropBladeGeometry(
  tipRadius = 0.90,
): THREE.BufferGeometry {
  const nSpan = 10;
  const nProfile = 14;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let s = 0; s <= nSpan; s++) {
    const eta = s / nSpan;
    const r = 0.08 + eta * (tipRadius - 0.08);
    // Tapered planform: narrow root shank -> broad mid-blade -> rounded tip
    const chord =
      0.042 + 0.068 * Math.sin(Math.pow(eta, 0.72) * Math.PI * 0.92);
    const thick = chord * (0.24 - 0.16 * eta);
    const pitchRad = (34.0 - 20.0 * eta) * (Math.PI / 180.0);
    const cosP = Math.cos(pitchRad);
    const sinP = Math.sin(pitchRad);

    for (let k = 0; k < nProfile; k++) {
      const a = (2.0 * Math.PI * k) / nProfile;
      const localY = 0.5 * chord * Math.cos(a);
      const localX = 0.5 * thick * Math.sin(a);
      const x = localX * cosP - localY * sinP;
      const y = localX * sinP + localY * cosP;
      positions.push(x, y, r);
    }
  }

  for (let s = 0; s < nSpan; s++) {
    const rowA = s * nProfile;
    const rowB = (s + 1) * nProfile;
    for (let k = 0; k < nProfile; k++) {
      const kNext = (k + 1) % nProfile;
      const a0 = rowA + k;
      const a1 = rowA + kNext;
      const b0 = rowB + k;
      const b1 = rowB + kNext;
      indices.push(a0, b0, b1, a0, b1, a1);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Build a streamlined cylinder/strut connecting two 3D points in physics coordinates.
 */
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

/**
 * Evaluate exact lower-surface Z offset of the NACA 4-digit airfoil at chord fraction xi.
 */
function nacaLowerSurfaceLocalZ(
  c: AircraftConfig,
  xi: number,
  chord: number,
): number {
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
 * Compute wing strut endpoints locked inside the lower cabin and on the swept/dihedraled
 * underwing skin at ~42% half-span across all Wingspan and Sweep values.
 */
export function getWingStrutEndpoints(c: AircraftConfig): {
  left: [[number, number, number], [number, number, number]];
  right: [[number, number, number], [number, number, number]];
} {
  const wd = wingDerived(c);
  const eta = 0.42;
  const yWing = c.span_m * 0.5 * eta;
  const xLeAtEta = c.x_le_root_m + eta * (wd.x_le_tip - c.x_le_root_m);
  const cAtEta = wd.c_r + eta * (wd.c_t - wd.c_r);
  const xiStrut = 0.34;
  const xWing = xLeAtEta + xiStrut * cAtEta;
  const zLowerLocal = nacaLowerSurfaceLocalZ(c, xiStrut, cAtEta);
  // Embed 1.5 cm inside the lower wing skin for zero seam gaps
  const zWing = eta * wd.z_tip + zLowerLocal + 0.015;

  // Lower anchor tucked cleanly inside the lower cabin frame (aligned with main gear bulkhead)
  const xFus = c.x_le_root_m + 0.35 * wd.c_r;
  const yFus = c.fuselage_diameter_m * 0.5 * 0.60;
  const zFus = -1.03;

  return {
    right: [
      [xFus, yFus, zFus],
      [xWing, yWing, zWing],
    ],
    left: [
      [xFus, -yFus, zFus],
      [xWing, -yWing, zWing],
    ],
  };
}
