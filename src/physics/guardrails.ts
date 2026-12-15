/**
 * Real-world physical feasibility, geometric clearance, structural, and stability guardrails.
 * Pure strict-SI module with zero React/DOM/Three.js dependencies, sharing exact vertical
 * offsets (`getAirframeVerticalOffsets`) and hangar floor plane with the 3D scene.
 */

import {
  RHO0,
  getAirframeVerticalOffsets,
  stallSpeed,
  type PerformanceMetrics,
} from './empirical.ts';
import type {
  AircraftConfig,
  AtmosphereState,
  DesignGuardrail,
  FlightState,
  PresetId,
  WeightBreakdown,
  WingDerivedGeometry,
} from './types.ts';

const DEG_TO_RAD = Math.PI / 180.0;
const RAD_TO_DEG = 180.0 / Math.PI;
const AVGAS_DENSITY_KG_M3 = 720.0;

export interface GuardrailAeroState {
  static_margin: number;
  mach: number;
  atmosphere: AtmosphereState;
}

/**
 * Local hangar ground-plane Z [m] in aircraft coordinates, matching `fuselageGeometry.ts`.
 */
function getGroundPlaneZ(c: AircraftConfig): number {
  const presetId: PresetId = c.presetId ?? 'c172s';
  if (presetId === 'ask21') {
    const rRatio = (c.fuselage_diameter_m * 0.5) / 0.36;
    const zS = Math.min(2.0, Math.max(0.65, rRatio));
    return -0.55 - 0.36 * zS - 0.095;
  }
  if (presetId === 'velis_electro') {
    const rRatio = (c.fuselage_diameter_m * 0.5) / 0.575;
    const zScale = Math.min(1.45, Math.max(0.52, 0.45 + 0.55 * rRatio));
    return Math.min(-0.52 - 0.88, -1.005 * zScale - 0.42);
  }
  return -1.9;
}

export interface GuardrailMetrics {
  staticTipClearanceM: number;
  bank5TipClearanceM: number;
  propClearanceM: number | null;
  tailRotationAngleDeg: number | null;
  arLimit: number;
  vv: number;
  vvMin: number;
  easMs: number;
  vFeEasMs: number;
  maxWingFuelKg: number;
}

/**
 * Compute all physical clearance, structural, and stability guardrail metrics in strict SI.
 */
export function computeGuardrailMetrics(
  config: AircraftConfig,
  wd: WingDerivedGeometry,
  weights: WeightBreakdown,
  aero: GuardrailAeroState,
  flight: FlightState,
): GuardrailMetrics {
  const presetId: PresetId = config.presetId ?? 'c172s';
  const { zWingRoot } = getAirframeVerticalOffsets(config);
  const zFloor = getGroundPlaneZ(config);

  const velisDroopZ =
    presetId === 'velis_electro'
      ? -Math.min(0.28, Math.max(0.18, wd.c_t * 0.4))
      : 0.0;
  const zWingTip = zWingRoot + wd.z_tip + velisDroopZ;
  const staticTipClearanceM = zWingTip - zFloor;
  const bank5Drop = 0.5 * config.span_m * Math.sin(5.0 * DEG_TO_RAD);
  const bank5TipClearanceM = staticTipClearanceM - bank5Drop;

  let propClearanceM: number | null = null;
  if (config.propulsionType !== 'glider') {
    const propHubZ =
      presetId === 'velis_electro'
        ? -0.52
        : presetId === 'ask21'
          ? -0.71
          : -0.6;
    const baseRadius =
      presetId === 'sr22'
        ? 0.94
        : presetId === 'velis_electro'
          ? 0.69
          : presetId === 'ask21'
            ? 0.78
            : 0.88;
    const basePower =
      presetId === 'sr22'
        ? 231167.0
        : presetId === 'velis_electro'
          ? 57600.0
          : 134226.0;
    const propRadius =
      baseRadius * Math.pow(Math.max(0.2, config.max_power_sl_w / basePower), 0.2);
    propClearanceM = propHubZ - propRadius - zFloor;
  }

  const cH = config.h_area_m2 / Math.max(0.1, config.h_span_m);
  const xLeHConv = wd.x_ac_w + config.h_arm_m - 0.25 * cH;
  const cVMean = config.v_area_m2 / Math.max(0.1, config.v_span_m);
  const cVRoot = (2.0 * cVMean) / 1.55;
  const xLeVRoot = xLeHConv - 0.25 * cVRoot;
  const xTeVRoot = xLeVRoot + cVRoot;

  let tailRotationAngleDeg: number | null = null;
  if (config.propulsionType !== 'glider') {
    const bodyLen = Math.max(2.0, config.fuselage_length_m - 0.34);
    let xMainWheel = 0.34 + 0.338 * bodyLen + 0.16;
    if (presetId === 'sr22') {
      xMainWheel = 0.34 + 0.365 * bodyLen + 0.16;
    } else if (presetId === 'velis_electro') {
      const xWindshieldBase = 0.34 + 0.105 * bodyLen;
      const xCabinFront = Math.max(
        xWindshieldBase + 0.28,
        Math.min(0.34 + 0.34 * bodyLen, config.x_le_root_m),
      );
      const xCabinMid = Math.min(
        xCabinFront + Math.max(0.28, 0.34 * wd.c_r),
        0.34 + 0.4 * bodyLen,
      );
      const xDoorEnd = Math.max(
        xCabinMid + 0.22,
        Math.min(
          0.34 + 0.44 * bodyLen,
          xCabinFront + Math.max(0.55, 0.72 * wd.c_r),
        ),
      );
      xMainWheel = xDoorEnd + 0.04;
    }

    const effEnd = Math.max(config.fuselage_length_m, xTeVRoot + 0.14);
    const xTailLow = Math.max(xMainWheel + 0.5, effEnd - 0.22);
    const zTailConeBot =
      -0.6 -
      (presetId === 'velis_electro'
        ? Math.max(0.075, config.fuselage_diameter_m * 0.5 * 0.22) * 0.86
        : 0.14);
    let rotAngleDeg =
      Math.atan2(Math.max(0.0, zTailConeBot - zFloor), xTailLow - xMainWheel) *
      RAD_TO_DEG;

    if (presetId === 'velis_electro') {
      const ventDepth = Math.min(0.14, config.v_span_m * 0.11);
      const xVentLow = Math.max(
        xMainWheel + 0.5,
        xLeVRoot + 0.3 * cVRoot + 0.38 * cVRoot,
      );
      const zVentBot = -0.62 - ventDepth;
      const ventAngleDeg =
        Math.atan2(Math.max(0.0, zVentBot - zFloor), xVentLow - xMainWheel) *
        RAD_TO_DEG;
      rotAngleDeg = Math.min(rotAngleDeg, ventAngleDeg);
    }
    tailRotationAngleDeg = rotAngleDeg;
  }

  const arLimit =
    config.material === 'cfrp' || config.material === 'fiberglass' ? 35.0 : 20.0;
  const vTailArm = Math.max(0.1, config.h_arm_m);
  const vv =
    (config.v_area_m2 * vTailArm) /
    Math.max(0.1, config.area_m2 * config.span_m);
  const vvMin = config.propulsionType === 'glider' ? 0.015 : 0.025;

  const flapDefDeg = config.flapDeflectionDeg ?? 0.0;
  const easMs =
    flight.airspeed_ms * Math.sqrt(Math.max(0.01, aero.atmosphere.rho) / RHO0);
  const vStallCleanSl = stallSpeed(
    weights.weight_n,
    RHO0,
    config.area_m2,
    config.cl_max_section,
    wd.sweep_rad,
    0.0,
  );
  const vFeFactor = flapDefDeg > 15.0 ? 1.58 : 2.05;
  const vFeEasMs = vFeFactor * vStallCleanSl;

  const maxWingFuelKg =
    0.32 *
    0.68 *
    config.thickness_ratio *
    config.area_m2 *
    wd.mac *
    AVGAS_DENSITY_KG_M3;

  return {
    staticTipClearanceM,
    bank5TipClearanceM,
    propClearanceM,
    tailRotationAngleDeg,
    arLimit,
    vv,
    vvMin,
    easMs,
    vFeEasMs,
    maxWingFuelKg,
  };
}

/**
 * Evaluate real-world physical, geometric, structural, and stability guardrails in strict SI.
 */
export function evaluateDesignGuardrails(
  config: AircraftConfig,
  wd: WingDerivedGeometry,
  weights: WeightBreakdown,
  aero: GuardrailAeroState,
  flight: FlightState,
  perf: PerformanceMetrics,
): DesignGuardrail[] {
  const guardrails: DesignGuardrail[] = [];
  const { zWingRoot } = getAirframeVerticalOffsets(config);
  const zFloor = getGroundPlaneZ(config);
  const metrics = computeGuardrailMetrics(config, wd, weights, aero, flight);

  // 1. Wingtip ground strike (static < 0.10 m or strikes under 5 deg landing roll bank)
  if (metrics.staticTipClearanceM < 0.1 || metrics.bank5TipClearanceM < 0.0) {
    const criticalClearance =
      metrics.staticTipClearanceM < 0.1
        ? metrics.staticTipClearanceM
        : metrics.bank5TipClearanceM;
    guardrails.push({
      id: 'WINGTIP_GROUND_STRIKE',
      severity: 'critical',
      title: 'Wingtip Ground Strike',
      detail:
        metrics.staticTipClearanceM < 0.1
          ? 'Static wingtip clearance is below 0.10 m above the runway.'
          : 'Wingtip strikes the runway under a 5 deg landing roll bank.',
      metricSi: criticalClearance,
      metricKind: 'length',
    });
  }

  // 2. Deployed trailing-edge flap ground strike (< 0.10 m clearance)
  const flapDefDeg = config.flapDeflectionDeg ?? 0.0;
  if (flapDefDeg > 0.0) {
    const halfSpan = Math.max(config.span_m * 0.5, 0.5);
    const etaFlapIn = Math.min(
      0.16,
      Math.max(0.08, (config.fuselage_diameter_m * 0.48) / halfSpan),
    );
    const etaFlapOut = Math.min(
      0.76,
      Math.max(etaFlapIn + 0.04, config.flapSpanFraction ?? 0.5),
    );
    const cf = Math.min(0.38, Math.max(0.12, config.flapChordRatio ?? 0.25));
    const defRad = flapDefDeg * DEG_TO_RAD;
    const tDef = Math.min(1.0, Math.max(0.0, flapDefDeg / 40.0));
    const flapType = config.flapType ?? 'slotted';
    const dzFrac =
      flapType === 'fowler'
        ? 0.038 * tDef
        : flapType === 'slotted'
          ? 0.022 * tDef
          : 0.0;

    const flapTeZ = (eta: number) => {
      const cLocal = wd.c_r + eta * (wd.c_t - wd.c_r);
      return (
        zWingRoot +
        eta * wd.z_tip -
        (cf * Math.sin(defRad) + dzFrac) * cLocal
      );
    };
    const flapClearance =
      Math.min(flapTeZ(etaFlapIn), flapTeZ(etaFlapOut)) - zFloor;
    if (flapClearance < 0.1) {
      guardrails.push({
        id: 'FLAP_GROUND_STRIKE',
        severity: 'critical',
        title: 'Flap Ground Strike',
        detail:
          'Deployed trailing-edge flap tip drops below 0.10 m ground clearance.',
        metricSi: flapClearance,
        metricKind: 'length',
      });
    }
  }

  // 3. Powered propeller ground clearance (< 0.18 m / FAR 23 7 in minimum)
  if (metrics.propClearanceM !== null && metrics.propClearanceM < 0.18) {
    guardrails.push({
      id: 'PROP_GROUND_STRIKE',
      severity: 'critical',
      title: 'Prop Ground Clearance',
      detail:
        'Propeller tip ground clearance is below the FAR 23 0.18 m (7 in) minimum.',
      metricSi: metrics.propClearanceM,
      metricKind: 'length',
    });
  }

  // 4. Detached geometry (wing/tail past fuselage length or H-tail colliding with wing TE)
  const xWingTeRoot = config.x_le_root_m + wd.c_r;
  const cH = config.h_area_m2 / Math.max(0.1, config.h_span_m);
  const xLeHConv = wd.x_ac_w + config.h_arm_m - 0.25 * cH;
  const cVMean = config.v_area_m2 / Math.max(0.1, config.v_span_m);
  const cVRoot = (2.0 * cVMean) / 1.55;
  const xLeVRoot = xLeHConv - 0.25 * cVRoot;
  const xTeVRoot = xLeVRoot + cVRoot;
  const isTTail = (config.tailConfig ?? 'conventional') === 't_tail';
  const xLeH = isTTail
    ? xLeVRoot +
      0.94 * config.v_span_m * Math.tan(28.0 * DEG_TO_RAD) -
      0.04 * cH
    : xLeHConv;
  const xTeH = xLeH + cH;
  const xTailAttach = Math.max(xTeVRoot, isTTail ? xLeH + 0.25 * cH : xTeH);

  const wingDetached =
    config.x_le_root_m < 0.34 || xWingTeRoot > config.fuselage_length_m;
  const tailDetached =
    xLeVRoot > config.fuselage_length_m ||
    xTailAttach > config.fuselage_length_m ||
    xTeH > config.fuselage_length_m + 0.25;
  const wingTailCollision = xLeH <= xWingTeRoot;

  if (wingDetached || tailDetached || wingTailCollision) {
    guardrails.push({
      id: 'DETACHED_GEOMETRY',
      severity: 'critical',
      title: 'Detached Geometry',
      detail: wingTailCollision
        ? 'Horizontal tail leading edge overlaps or collides with the main wing trailing edge.'
        : 'Wing or empennage extends beyond the fuselage structural envelope.',
    });
  }

  // 5. Flap structural overspeed (V_FE exceeded when flaps deployed)
  if (
    flapDefDeg > 0.0 &&
    Number.isFinite(perf.v_stall_ms) &&
    metrics.easMs > metrics.vFeEasMs
  ) {
    guardrails.push({
      id: 'FLAP_OVERSPEED',
      severity: 'critical',
      title: 'Flap Overspeed (VFE)',
      detail:
        'Equivalent airspeed exceeds structural flap-extended speed limit VFE.',
      metricSi: metrics.vFeEasMs,
      metricKind: 'airspeed',
    });
  }

  // 6. Structural aspect ratio limit (flutter / spar bending feasibility)
  if (wd.ar > metrics.arLimit) {
    guardrails.push({
      id: 'STRUCTURAL_AR_LIMIT',
      severity: 'critical',
      title: 'Structural AR Limit',
      detail: `Aspect ratio exceeds structural/flutter limit (${metrics.arLimit.toFixed(0)}) for ${config.material}.`,
      metricSi: wd.ar,
      metricKind: 'ratio',
    });
  }

  // 7. Tailstrike risk on takeoff rotation (< 9 deg static clearance angle for tricycle airplanes)
  if (
    metrics.tailRotationAngleDeg !== null &&
    metrics.tailRotationAngleDeg < 9.0
  ) {
    guardrails.push({
      id: 'TAILSTRIKE_RISK',
      severity: 'warning',
      title: 'Tailstrike Risk',
      detail:
        'Static takeoff rotation clearance angle is below 9 deg at aft fuselage/skid.',
      metricSi: metrics.tailRotationAngleDeg,
      metricKind: 'angle',
    });
  }

  // 8. Over-stable pitch trim / flare authority (Static Margin > 35%)
  if (aero.static_margin > 0.35) {
    guardrails.push({
      id: 'OVER_STABLE',
      severity: 'warning',
      title: 'Over-Stable (SM > 35%)',
      detail:
        'Excessive static margin reduces elevator pitch and landing flare authority.',
      metricSi: aero.static_margin,
      metricKind: 'percent',
    });
  }

  // 9. Low yaw stability (Vertical tail volume coefficient V_v < 0.025 powered / 0.015 glider)
  if (metrics.vv < metrics.vvMin) {
    guardrails.push({
      id: 'LOW_YAW_STABILITY',
      severity: 'warning',
      title: 'Low Yaw Stability',
      detail: `Vertical tail volume coefficient Vv is below ${metrics.vvMin.toFixed(3)}.`,
      metricSi: metrics.vv,
      metricKind: 'ratio',
    });
  }

  // 10. Spiral instability (low-wing strong anhedral or severe overall anhedral)
  if (
    (config.wingMount === 'low' && config.dihedral_deg <= -4.0) ||
    config.dihedral_deg <= -7.0
  ) {
    guardrails.push({
      id: 'SPIRAL_INSTABILITY',
      severity: 'warning',
      title: 'Spiral Instability',
      detail:
        'Strong negative dihedral causes lateral-directional spiral divergence.',
      metricSi: config.dihedral_deg,
      metricKind: 'angle',
    });
  }

  // 11. Compressibility regime (Mach > 0.50 invalidates incompressible VLM)
  if (aero.mach > 0.5) {
    guardrails.push({
      id: 'COMPRESSIBILITY_REGIME',
      severity: 'warning',
      title: 'Compressibility Regime',
      detail:
        'Mach > 0.50 exceeds incompressible VLM and subsonic drag polar assumptions.',
      metricSi: aero.mach,
      metricKind: 'ratio',
    });
  }

  // 12. Fuel mass exceeds plausible internal wing tank volume
  if (
    config.propulsionType !== 'glider' &&
    config.propulsionType !== 'electric' &&
    config.fuel_mass_kg > 0.0 &&
    config.fuel_mass_kg > metrics.maxWingFuelKg
  ) {
    guardrails.push({
      id: 'FUEL_VOLUME_EXCEEDED',
      severity: 'warning',
      title: 'Fuel > Wing Capacity',
      detail:
        'Fuel mass exceeds plausible internal wing tank volume at 720 kg/m3.',
      metricSi: metrics.maxWingFuelKg,
      metricKind: 'mass',
    });
  }

  return guardrails;
}
