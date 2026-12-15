/**
 * Custom Horseshoe Vortex Lattice Method (VLM) in strict SI units.
 * - Main wing + horizontal tail (high-wing configuration: H-tail at z = -0.60 m).
 * - NACA 4-digit camber-line slope applied at 3/4-chord collocation points.
 * - Trailing vortices aligned with body +x axis (matching ASB align_trailing_vortices_with_wind=False).
 * - Symmetric half-span formulation (spanwise_resolution=12, chordwise_resolution=4 per surface => N=96).
 * - Float64Array + Gaussian elimination with partial pivoting solving alpha and alpha + dAlpha together.
 */

import {
  FLAP_HINGE_EFFICIENCY,
  effectiveFlapDeflectionDeg,
  flapSectionDeltaClMax,
  getAirframeVerticalOffsets,
  glauertFlapEffectiveness,
} from './empirical.ts';
import type {
  AircraftConfig,
  FlapType,
  FlightState,
  VlmOutput,
  WingDerivedGeometry,
} from './types.ts';

const FOUR_PI = 4.0 * Math.PI;
const CORE_EPS_SQ = 1e-10;
const DEG_TO_RAD = Math.PI / 180.0;

interface Panel {
  // Bound vortex endpoints (right half-aircraft, inboard -> outboard)
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  // Bound vortex midpoint
  vx: number;
  vy: number;
  vz: number;
  // Bound vector (B - A)
  dlx: number;
  dly: number;
  dlz: number;
  // Collocation point (3/4 panel chord)
  cx: number;
  cy: number;
  cz: number;
  // Unit normal vector (including dihedral and camber slope)
  nx: number;
  ny: number;
  nz: number;
  // Surface & strip indexing (0 = main wing, 1 = h-tail)
  surfaceId: number;
  stripId: number;
  stripChord: number;
  stripDy: number;
}

/**
 * Parse a 4-digit NACA code (e.g. "2412") into maximum camber M and camber position P.
 */
function parseNaca4Camber(code: string): { m: number; p: number } {
  const cleaned = code.trim();
  if (cleaned.length !== 4 || !/^\d{4}$/.test(cleaned)) {
    return { m: 0.0, p: 0.0 };
  }
  const m = Number(cleaned[0]) * 0.01;
  const p = Number(cleaned[1]) * 0.1;
  return { m, p };
}

/**
 * Mean camber height z_c/c at nondimensional chordwise station xi in [0, 1].
 */
function naca4CamberZ(xi: number, m: number, p: number): number {
  if (m <= 0.0 || p <= 0.0 || p >= 1.0) {
    return 0.0;
  }
  if (xi < p) {
    return (m / (p * p)) * (2.0 * p * xi - xi * xi);
  }
  return (m / ((1.0 - p) * (1.0 - p))) * (1.0 - 2.0 * p + 2.0 * p * xi - xi * xi);
}

interface WingFlapPanelConfig {
  etaSpan: number;
  deltaAlpha0LRad: number;
  fowlerExtMax: number;
}

/**
 * Build cosine-spaced spanwise, uniform chordwise panels for a symmetric trapezoidal surface.
 */
function buildSurfacePanels(
  surfaceId: number,
  xLeRoot: number,
  zRoot: number,
  cRoot: number,
  xLeTip: number,
  yTip: number,
  zTip: number,
  cTip: number,
  nSpan: number,
  nChord: number,
  nacaCode: string,
  flapCfg?: WingFlapPanelConfig,
): {
  panels: Panel[];
  stripY: number[];
  stripChord: number[];
  stripDy: number[];
  stripFlapWeight: number[];
} {
  const { m, p } = parseNaca4Camber(nacaCode);
  const panels: Panel[] = [];
  const stripY: number[] = [];
  const stripChord: number[] = [];
  const stripDy: number[] = [];
  const stripFlapWeight: number[] = [];

  const etaNodes = new Float64Array(nSpan + 1);
  for (let j = 0; j <= nSpan; j++) {
    etaNodes[j] = 0.5 * (1.0 - Math.cos((Math.PI * j) / nSpan));
  }

  const xiNodes = new Float64Array(nChord + 1);
  for (let i = 0; i <= nChord; i++) {
    xiNodes[i] = i / nChord;
  }

  // Dihedral angle of the surface
  const dyTotal = yTip;
  const dzTotal = zTip - zRoot;
  const hypYz = Math.hypot(dyTotal, dzTotal);
  const cosDih = hypYz > 0 ? dyTotal / hypYz : 1.0;
  const sinDih = hypYz > 0 ? dzTotal / hypYz : 0.0;

  for (let j = 0; j < nSpan; j++) {
    const etaA = etaNodes[j];
    const etaB = etaNodes[j + 1];
    const etaM = 0.5 * (etaA + etaB);

    const xLeA = xLeRoot + etaA * (xLeTip - xLeRoot);
    const yA = etaA * yTip;
    const zA = zRoot + etaA * (zTip - zRoot);
    const cA = cRoot + etaA * (cTip - cRoot);

    const xLeB = xLeRoot + etaB * (xLeTip - xLeRoot);
    const yB = etaB * yTip;
    const zB = zRoot + etaB * (zTip - zRoot);
    const cB = cRoot + etaB * (cTip - cRoot);

    const xLeM = 0.5 * (xLeA + xLeB);
    const yM = etaM * yTip;
    const zM = 0.5 * (zA + zB);
    const cM = 0.5 * (cA + cB);
    const dy = yB - yA;

    const flapWeight =
      flapCfg && flapCfg.etaSpan > 0.0
        ? Math.max(0.0, Math.min(etaB, flapCfg.etaSpan) - etaA) /
          Math.max(etaB - etaA, 1e-9)
        : 0.0;
    const chordExt =
      flapCfg && flapWeight > 0.0 ? 1.0 + flapWeight * flapCfg.fowlerExtMax : 1.0;
    const cAPanel = cA * chordExt;
    const cBPanel = cB * chordExt;
    const cMPanel = cM * chordExt;
    const deltaThetaFlap =
      flapCfg && flapWeight > 0.0 ? flapWeight * flapCfg.deltaAlpha0LRad : 0.0;

    stripY.push(yM);
    stripChord.push(cM);
    stripDy.push(dy);
    stripFlapWeight.push(flapWeight);

    for (let i = 0; i < nChord; i++) {
      const xiA = xiNodes[i];
      const xiB = xiNodes[i + 1];
      const xiV = xiA + 0.25 * (xiB - xiA);
      const xiC = xiA + 0.75 * (xiB - xiA);

      const ax = xLeA + xiV * cAPanel;
      const ay = yA;
      const az = zA;

      const bx = xLeB + xiV * cBPanel;
      const by = yB;
      const bz = zB;

      const vx = 0.5 * (ax + bx);
      const vy = 0.5 * (ay + by);
      const vz = 0.5 * (az + bz);

      const cx = xLeM + xiC * cMPanel;
      const cy = yM;
      const cz = zM;

      const slope = (naca4CamberZ(xiB, m, p) - naca4CamberZ(xiA, m, p)) / (xiB - xiA);
      const thetaC = Math.atan(slope) + deltaThetaFlap;
      const cosTc = Math.cos(thetaC);
      const sinTc = Math.sin(thetaC);

      // Normal vector perpendicular to cambered chord line and spanwise axis
      const nx = -sinTc;
      const ny = -cosTc * sinDih;
      const nz = cosTc * cosDih;

      panels.push({
        ax,
        ay,
        az,
        bx,
        by,
        bz,
        vx,
        vy,
        vz,
        dlx: bx - ax,
        dly: by - ay,
        dlz: bz - az,
        cx,
        cy,
        cz,
        nx,
        ny,
        nz,
        surfaceId,
        stripId: j,
        stripChord: cM,
        stripDy: dy,
      });
    }
  }

  return { panels, stripY, stripChord, stripDy, stripFlapWeight };
}

/**
 * Velocity induced at point (px, py, pz) by a single unit-circulation horseshoe
 * (bound segment A->B plus semi-infinite +x trailing legs from +inf->A and B->+inf).
 * Accumulates into out[0..2].
 */
function addSingleHorseshoeVelocity(
  px: number,
  py: number,
  pz: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  out: Float64Array,
): void {
  // 1. Bound segment A -> B
  const r1x = px - ax;
  const r1y = py - ay;
  const r1z = pz - az;
  const r2x = px - bx;
  const r2y = py - by;
  const r2z = pz - bz;

  const r1 = Math.sqrt(r1x * r1x + r1y * r1y + r1z * r1z);
  const r2 = Math.sqrt(r2x * r2x + r2y * r2y + r2z * r2z);

  if (r1 > 1e-7 && r2 > 1e-7) {
    const crx = r1y * r2z - r1z * r2y;
    const cry = r1z * r2x - r1x * r2z;
    const crz = r1x * r2y - r1y * r2x;
    const crossSq = crx * crx + cry * cry + crz * crz;
    if (crossSq > 1e-12) {
      const dot = r1x * r2x + r1y * r2y + r1z * r2z;
      const denom = r1 * r2 * (r1 * r2 + dot) + CORE_EPS_SQ;
      const fac = (r1 + r2) / (FOUR_PI * denom);
      out[0] += fac * crx;
      out[1] += fac * cry;
      out[2] += fac * crz;
    }
  }

  // 2. Incoming trailing leg (+inf -> A along -x): (r1 x u_x) / (4*pi*r1*(r1 - r1x))
  //    r1 x (1,0,0) = (0, r1z, -r1y)
  const d1PerpSq = r1y * r1y + r1z * r1z;
  if (d1PerpSq > 1e-12 && r1 > 1e-7) {
    const rMinusRx = r1x >= 0.0 ? d1PerpSq / (r1 + r1x) : r1 - r1x;
    const denom1 = r1 * rMinusRx + CORE_EPS_SQ;
    const fac1 = 1.0 / (FOUR_PI * denom1);
    out[1] += fac1 * r1z;
    out[2] -= fac1 * r1y;
  }

  // 3. Outgoing trailing leg (B -> +inf along +x): -(r2 x u_x) / (4*pi*r2*(r2 - r2x))
  //    -(r2 x (1,0,0)) = (0, -r2z, r2y)
  const d2PerpSq = r2y * r2y + r2z * r2z;
  if (d2PerpSq > 1e-12 && r2 > 1e-7) {
    const rMinusRx = r2x >= 0.0 ? d2PerpSq / (r2 + r2x) : r2 - r2x;
    const denom2 = r2 * rMinusRx + CORE_EPS_SQ;
    const fac2 = 1.0 / (FOUR_PI * denom2);
    out[1] -= fac2 * r2z;
    out[2] += fac2 * r2y;
  }
}

/**
 * Velocity induced at (px, py, pz) by panel k AND its left-wing mirror across y=0.
 * Writes [vx, vy, vz] into out[0..2].
 */
function symmetricHorseshoeVelocity(
  px: number,
  py: number,
  pz: number,
  p: Panel,
  out: Float64Array,
): void {
  out[0] = 0.0;
  out[1] = 0.0;
  out[2] = 0.0;

  // Right half-aircraft horseshoe
  addSingleHorseshoeVelocity(
    px,
    py,
    pz,
    p.ax,
    p.ay,
    p.az,
    p.bx,
    p.by,
    p.bz,
    out,
  );

  // Left half-aircraft mirror horseshoe: evaluate right horseshoe at (px, -py, pz)
  // and negate y-velocity component.
  const tmpY = out[1];
  out[1] = 0.0;
  addSingleHorseshoeVelocity(
    px,
    -py,
    pz,
    p.ax,
    p.ay,
    p.az,
    p.bx,
    p.by,
    p.bz,
    out,
  );
  out[1] = tmpY - out[1];
}

/**
 * Solve A * X = B in-place via Gaussian elimination with partial pivoting.
 * A is n x n (row-major Float64Array), B is n x mCols (row-major Float64Array).
 */
function solveLinearSystem(
  A: Float64Array,
  B: Float64Array,
  n: number,
  mCols: number,
): void {
  for (let k = 0; k < n; k++) {
    // Partial pivot search
    let pivotRow = k;
    let pivotVal = Math.abs(A[k * n + k]);
    for (let i = k + 1; i < n; i++) {
      const v = Math.abs(A[i * n + k]);
      if (v > pivotVal) {
        pivotVal = v;
        pivotRow = i;
      }
    }

    if (pivotRow !== k) {
      for (let j = k; j < n; j++) {
        const tmp = A[k * n + j];
        A[k * n + j] = A[pivotRow * n + j];
        A[pivotRow * n + j] = tmp;
      }
      for (let c = 0; c < mCols; c++) {
        const tmp = B[k * mCols + c];
        B[k * mCols + c] = B[pivotRow * mCols + c];
        B[pivotRow * mCols + c] = tmp;
      }
    }

    const diag = A[k * n + k];
    if (Math.abs(diag) < 1e-14) {
      continue;
    }
    const invDiag = 1.0 / diag;

    for (let i = k + 1; i < n; i++) {
      const factor = A[i * n + k] * invDiag;
      if (factor === 0.0) continue;
      A[i * n + k] = 0.0;
      for (let j = k + 1; j < n; j++) {
        A[i * n + j] -= factor * A[k * n + j];
      }
      for (let c = 0; c < mCols; c++) {
        B[i * mCols + c] -= factor * B[k * mCols + c];
      }
    }
  }

  // Back substitution
  for (let i = n - 1; i >= 0; i--) {
    const diag = A[i * n + i];
    const invDiag = Math.abs(diag) < 1e-14 ? 0.0 : 1.0 / diag;
    for (let c = 0; c < mCols; c++) {
      let sum = B[i * mCols + c];
      for (let j = i + 1; j < n; j++) {
        sum -= A[i * n + j] * B[j * mCols + c];
      }
      B[i * mCols + c] = sum * invDiag;
    }
  }
}

export interface VlmSolverResult extends VlmOutput {}

/**
 * Run the custom Horseshoe VLM solver on the wing + horizontal tail configuration.
 */
export function solveVlm(
  c: AircraftConfig,
  wd: WingDerivedGeometry,
  flight: FlightState,
  spanwiseResolution = 12,
  chordwiseResolution = 4,
): VlmSolverResult {
  const cH = c.h_area_m2 / c.h_span_m;
  const xLeH = wd.x_ac_w + c.h_arm_m - 0.25 * cH;
  const { zWingRoot, zHTail } = getAirframeVerticalOffsets(c);

  const flapDeflectionDeg = c.flapDeflectionDeg ?? 0.0;
  let wingFlapCfg: WingFlapPanelConfig | undefined;
  let deltaClMaxSec = 0.0;

  if (flapDeflectionDeg > 0.0) {
    const flapType: FlapType = c.flapType ?? 'slotted';
    const flapChordRatio = c.flapChordRatio ?? 0.25;
    const flapSpanFraction = c.flapSpanFraction ?? 0.5;
    const { tau } = glauertFlapEffectiveness(flapChordRatio);
    const etaF = FLAP_HINGE_EFFICIENCY[flapType];
    const deltaEffDeg = effectiveFlapDeflectionDeg(flapDeflectionDeg);
    const deltaAlpha0LRad = -etaF * tau * deltaEffDeg * DEG_TO_RAD;
    const fowlerExtMax =
      flapType === 'fowler' ? 0.75 * flapChordRatio * (deltaEffDeg / 35.0) : 0.0;
    wingFlapCfg = {
      etaSpan: flapSpanFraction,
      deltaAlpha0LRad,
      fowlerExtMax,
    };
    deltaClMaxSec = flapSectionDeltaClMax(c);
  }

  const wingMesh = buildSurfacePanels(
    0,
    c.x_le_root_m,
    zWingRoot,
    wd.c_r,
    wd.x_le_tip,
    c.span_m * 0.5,
    zWingRoot + wd.z_tip,
    wd.c_t,
    spanwiseResolution,
    chordwiseResolution,
    c.naca_code,
    wingFlapCfg,
  );

  const tailMesh = buildSurfacePanels(
    1,
    xLeH,
    zHTail,
    cH,
    xLeH,
    c.h_span_m * 0.5,
    zHTail,
    cH,
    spanwiseResolution,
    chordwiseResolution,
    '0009',
  );

  const panels = wingMesh.panels.concat(tailMesh.panels);
  const n = panels.length;

  const alpha1 = flight.alpha_deg * DEG_TO_RAD;
  const dAlpha = 1e-4; // rad finite difference for Cm_alpha and x_np
  const alpha2 = alpha1 + dAlpha;

  const cos1 = Math.cos(alpha1);
  const sin1 = Math.sin(alpha1);
  const cos2 = Math.cos(alpha2);
  const sin2 = Math.sin(alpha2);

  // Assemble AIC matrix A (n x n) and 2-column RHS B (n x 2) for unit freestream speed
  const A = new Float64Array(n * n);
  const B = new Float64Array(n * 2);
  const velBuf = new Float64Array(3);

  for (let i = 0; i < n; i++) {
    const pi = panels[i];
    const rowOffset = i * n;
    for (let k = 0; k < n; k++) {
      symmetricHorseshoeVelocity(pi.cx, pi.cy, pi.cz, panels[k], velBuf);
      A[rowOffset + k] =
        velBuf[0] * pi.nx + velBuf[1] * pi.ny + velBuf[2] * pi.nz;
    }
    B[i * 2] = -(cos1 * pi.nx + sin1 * pi.nz);
    B[i * 2 + 1] = -(cos2 * pi.nx + sin2 * pi.nz);
  }

  solveLinearSystem(A, B, n, 2);

  // Compute Kutta-Joukowski forces at bound midpoints for both alpha1 and alpha2
  // (using normalized velocity V_inf = 1; forces scale as q_dyn * 2 -> coefficients directly!)
  let fx1 = 0.0;
  let fz1 = 0.0;
  let my1 = 0.0;

  let fx2 = 0.0;
  let fz2 = 0.0;
  let my2 = 0.0;

  const wingStripLift = new Float64Array(spanwiseResolution);

  for (let i = 0; i < n; i++) {
    const pi = panels[i];
    const gam1 = B[i * 2];
    const gam2 = B[i * 2 + 1];

    let vix1 = 0.0;
    let viy1 = 0.0;
    let viz1 = 0.0;
    let vix2 = 0.0;
    let viy2 = 0.0;
    let viz2 = 0.0;

    for (let k = 0; k < n; k++) {
      symmetricHorseshoeVelocity(pi.vx, pi.vy, pi.vz, panels[k], velBuf);
      const gk1 = B[k * 2];
      const gk2 = B[k * 2 + 1];
      vix1 += velBuf[0] * gk1;
      viy1 += velBuf[1] * gk1;
      viz1 += velBuf[2] * gk1;
      vix2 += velBuf[0] * gk2;
      viy2 += velBuf[1] * gk2;
      viz2 += velBuf[2] * gk2;
    }

    // Total normalized velocity at bound midpoint i
    const ux1 = cos1 + vix1;
    const uy1 = viy1;
    const uz1 = sin1 + viz1;

    const ux2 = cos2 + vix2;
    const uy2 = viy2;
    const uz2 = sin2 + viz2;

    // Normalized force per unit (rho * V_inf^2) on right-half panel i:
    // F_i / (rho V^2) = gamma_i * (u_i x dl_i)
    const pFx1 = gam1 * (uy1 * pi.dlz - uz1 * pi.dly);
    const pFz1 = gam1 * (ux1 * pi.dly - uy1 * pi.dlx);

    const pFx2 = gam2 * (uy2 * pi.dlz - uz2 * pi.dly);
    const pFz2 = gam2 * (ux2 * pi.dly - uy2 * pi.dlx);

    // Double for symmetric left + right half-aircraft (Fy cancels)
    fx1 += 2.0 * pFx1;
    fz1 += 2.0 * pFz1;
    // Pitching moment M_y = z * F_x - x * F_z (nose-up positive)
    my1 += 2.0 * (pi.vz * pFx1 - (pi.vx - c.x_cg_m) * pFz1);

    fx2 += 2.0 * pFx2;
    fz2 += 2.0 * pFz2;
    my2 += 2.0 * (pi.vz * pFx2 - (pi.vx - c.x_cg_m) * pFz2);

    if (pi.surfaceId === 0) {
      // Lift contribution for right-wing strip (wind axes)
      const pLift1 = -pFx1 * sin1 + pFz1 * cos1;
      wingStripLift[pi.stripId] += pLift1;
    }
  }

  const sRef = c.area_m2;
  const cRef = wd.mac;

  // F_total / (0.5 * rho * V^2 * S_ref) = 2 * (F / (rho V^2)) / S_ref
  const liftNorm1 = -fx1 * sin1 + fz1 * cos1;
  const dragNorm1 = fx1 * cos1 + fz1 * sin1;
  const cl1 = (2.0 * liftNorm1) / sRef;
  const cdi = (2.0 * dragNorm1) / sRef;
  const cm1 = (2.0 * my1) / (sRef * cRef);

  const liftNorm2 = -fx2 * sin2 + fz2 * cos2;
  const cl2 = (2.0 * liftNorm2) / sRef;
  const cm2 = (2.0 * my2) / (sRef * cRef);

  const cl_alpha_per_rad = (cl2 - cl1) / dAlpha;
  const cm_alpha_per_rad = (cm2 - cm1) / dAlpha;

  const static_margin =
    Math.abs(cl_alpha_per_rad) > 1e-9
      ? -cm_alpha_per_rad / cl_alpha_per_rad
      : 0.0;
  const x_np_m = c.x_cg_m + static_margin * cRef;

  // Build spanwise c_l(y) from root-to-tip on right half-wing (mirror for full span)
  const spanwise_y_m: number[] = [];
  const spanwise_cl: number[] = [];
  const spanwise_chord_m: number[] = [];
  let max_section_cl = -Infinity;
  let is_stalled = false;

  // Left half-wing (tip to root)
  for (let j = spanwiseResolution - 1; j >= 0; j--) {
    const stripArea = wingMesh.stripChord[j] * wingMesh.stripDy[j];
    const clStrip = (2.0 * wingStripLift[j]) / stripArea;
    spanwise_y_m.push(-wingMesh.stripY[j]);
    spanwise_cl.push(clStrip);
    spanwise_chord_m.push(wingMesh.stripChord[j]);
    if (clStrip > max_section_cl) max_section_cl = clStrip;
  }
  // Right half-wing (root to tip)
  for (let j = 0; j < spanwiseResolution; j++) {
    const stripArea = wingMesh.stripChord[j] * wingMesh.stripDy[j];
    const clStrip = (2.0 * wingStripLift[j]) / stripArea;
    spanwise_y_m.push(wingMesh.stripY[j]);
    spanwise_cl.push(clStrip);
    spanwise_chord_m.push(wingMesh.stripChord[j]);
    if (clStrip > max_section_cl) max_section_cl = clStrip;
    const localClMax =
      c.cl_max_section + wingMesh.stripFlapWeight[j] * deltaClMaxSec;
    if (clStrip > localClMax) {
      is_stalled = true;
    }
  }

  return {
    cl: cl1,
    cdi,
    cm: cm1,
    cm_alpha_per_rad,
    cl_alpha_per_rad,
    x_np_m,
    static_margin,
    spanwise_y_m,
    spanwise_cl,
    spanwise_chord_m,
    max_section_cl,
    is_stalled,
  };
}
