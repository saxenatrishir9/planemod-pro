/**
 * Procedural NACA 4-digit airfoil cross-section generator.
 * Produces closed, cosine-clustered (x/c, z/c) perimeter loops for 3D lofting.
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

/**
 * Generate a closed NACA 4-digit perimeter loop of 2*nPointsPerSurface points
 * ordered clockwise in the (x, z) side-view plane:
 *   TE (1, 0) -> upper surface -> LE (0, 0) -> lower surface -> just before TE.
 * Note: uses closed trailing-edge coefficient (-0.1036) for watertight 3D lofting.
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
    const yt =
      5.0 *
      t *
      (0.2969 * Math.sqrt(xi) -
        0.126 * xi -
        0.3516 * xi * xi +
        0.2843 * xi * xi * xi -
        0.1036 * xi * xi * xi * xi);

    let zc = 0.0;
    let dzc = 0.0;
    if (m > 0.0 && p > 0.0 && p < 1.0) {
      if (xi < p) {
        zc = (m / (p * p)) * (2.0 * p * xi - xi * xi);
        dzc = ((2.0 * m) / (p * p)) * (p - xi);
      } else {
        const oneMinusP = 1.0 - p;
        zc =
          (m / (oneMinusP * oneMinusP)) *
          (1.0 - 2.0 * p + 2.0 * p * xi - xi * xi);
        dzc = ((2.0 * m) / (oneMinusP * oneMinusP)) * (p - xi);
      }
    }

    const theta = Math.atan(dzc);
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);

    upper[i] = {
      x: xi - yt * sinT,
      z: zc + yt * cosT,
    };
    lower[i] = {
      x: xi + yt * sinT,
      z: zc - yt * cosT,
    };
  }

  // Closed loop without duplicating LE (i = 0) or TE (i = n):
  // TE -> upper (n down to 0) -> lower (1 up to n-1)
  const loop: AirfoilPoint2D[] = [];
  for (let i = n; i >= 0; i--) {
    loop.push(upper[i]);
  }
  for (let i = 1; i < n; i++) {
    loop.push(lower[i]);
  }
  return loop;
}
