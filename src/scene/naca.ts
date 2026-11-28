/**
 * Procedural NACA 4-digit airfoil cross-section generator.
 * Produces closed, cosine-clustered (x/c, z/c) perimeter loops for full airfoils
 * as well as chordwise-sliced structural boxes and hinged control surfaces.
 */

export interface AirfoilPoint2D {
  /** Nondimensional chordwise coordinate x/c in [0, 1] (0 = LE, 1 = TE). */
  x: number;
  /** Nondimensional vertical coordinate z/c (+up, -down). */
  z: number;
}

export interface Naca4Params {
  m: number;
  p: number;
  t: number;
}

/**
 * Parse a 4-digit NACA code (e.g., "2412", "0009") into M, P, T fractions.
 */
export function parseNaca4Code(
  code: string,
  thicknessOverride?: number,
): Naca4Params {
  const cleaned = code.trim();
  const isValid = /^\d{4}$/.test(cleaned);
  const m = isValid ? Number(cleaned[0]) * 0.01 : 0.0;
  const p = isValid ? Number(cleaned[1]) * 0.1 : 0.0;
  const codeT = isValid ? Number(cleaned.slice(2, 4)) * 0.01 : 0.12;
  const t =
    thicknessOverride !== undefined && Number.isFinite(thicknessOverride)
      ? Math.max(0.02, thicknessOverride)
      : Math.max(0.02, codeT);
  return { m, p, t };
}

export function evalNaca4AtXi(
  xi: number,
  m: number,
  p: number,
  t: number,
): { upper: AirfoilPoint2D; lower: AirfoilPoint2D; zCamber: number; yt: number } {
  const xc = Math.max(0.0, Math.min(1.0, xi));
  const yt =
    5.0 *
    t *
    (0.2969 * Math.sqrt(xc) -
      0.126 * xc -
      0.3516 * xc * xc +
      0.2843 * xc * xc * xc -
      0.1036 * xc * xc * xc * xc);

  let zc = 0.0;
  let dzc = 0.0;
  if (m > 0.0 && p > 0.0 && p < 1.0) {
    if (xc < p) {
      zc = (m / (p * p)) * (2.0 * p * xc - xc * xc);
      dzc = ((2.0 * m) / (p * p)) * (p - xc);
    } else {
      const oneMinusP = 1.0 - p;
      zc =
        (m / (oneMinusP * oneMinusP)) *
        (1.0 - 2.0 * p + 2.0 * p * xc - xc * xc);
      dzc = ((2.0 * m) / (oneMinusP * oneMinusP)) * (p - xc);
    }
  }

  const theta = Math.atan(dzc);
  const sinT = Math.sin(theta);
  const cosT = Math.cos(theta);

  return {
    upper: { x: xc - yt * sinT, z: zc + yt * cosT },
    lower: { x: xc + yt * sinT, z: zc - yt * cosT },
    zCamber: zc,
    yt,
  };
}

/**
 * Generate a closed NACA 4-digit perimeter loop of 2*nPointsPerSurface points
 * ordered TE -> upper surface -> LE -> lower surface -> before TE.
 */
export function generateNaca4Loop(
  code: string,
  nPointsPerSurface = 22,
  thicknessOverride?: number,
): AirfoilPoint2D[] {
  const { m, p, t } = parseNaca4Code(code, thicknessOverride);
  const n = Math.max(8, nPointsPerSurface);

  const upper: AirfoilPoint2D[] = new Array(n + 1);
  const lower: AirfoilPoint2D[] = new Array(n + 1);

  for (let i = 0; i <= n; i++) {
    const xi = 0.5 * (1.0 - Math.cos((Math.PI * i) / n));
    const pt = evalNaca4AtXi(xi, m, p, t);
    upper[i] = pt.upper;
    lower[i] = pt.lower;
  }

  const loop: AirfoilPoint2D[] = [];
  for (let i = n; i >= 0; i--) {
    loop.push(upper[i]);
  }
  for (let i = 1; i < n; i++) {
    loop.push(lower[i]);
  }
  return loop;
}

/**
 * Generate a closed chordwise slice loop over [xiStart, xiEnd] (with 2*n points)
 * for forward wing boxes [0, xiHinge] and hinged control surfaces [xiHinge, 1].
 * Preserves exact airfoil contour with clean rounded/flat hinge edges.
 */
export function generateNaca4SliceLoop(
  code: string,
  xiStart: number,
  xiEnd: number,
  nPointsPerSurface = 10,
  thicknessOverride?: number,
  roundedFrontHinge = false,
): AirfoilPoint2D[] {
  const { m, p, t } = parseNaca4Code(code, thicknessOverride);
  const n = Math.max(4, nPointsPerSurface);

  const upper: AirfoilPoint2D[] = new Array(n + 1);
  const lower: AirfoilPoint2D[] = new Array(n + 1);

  for (let i = 0; i <= n; i++) {
    const s = i / n;
    // Slight cosine clustering near LE when xiStart === 0
    const u = xiStart === 0 ? 0.5 * (1.0 - Math.cos(Math.PI * s)) : s;
    const xi = xiStart + u * (xiEnd - xiStart);
    const pt = evalNaca4AtXi(xi, m, p, t);
    upper[i] = pt.upper;
    lower[i] = pt.lower;
  }

  const loop: AirfoilPoint2D[] = [];
  for (let i = n; i >= 0; i--) {
    loop.push(upper[i]);
  }
  if (roundedFrontHinge) {
    const nose = evalNaca4AtXi(xiStart, m, p, t);
    loop.push({ x: xiStart - Math.min(0.014, nose.yt * 0.75), z: nose.zCamber });
  }
  const startLower = xiStart === 0 ? 1 : 0;
  for (let i = startLower; i <= n; i++) {
    // Avoid duplicating TE point when xiEnd === 1
    if (xiEnd === 1 && i === n) continue;
    loop.push(lower[i]);
  }
  return loop;
}
