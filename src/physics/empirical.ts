/**
 * Empirical & closed-form SI physics:
 * - ISA Atmosphere (troposphere lapse + tropopause clamp + Sutherland viscosity)
 * - Wing derived geometry
 * - Torenbeek fuselage wetted area & Raymer C_D0 buildup
 * - Flap high-lift, drag, and pitching moment models (Glauert + Raymer/DATCOM)
 * - Coupled structural weight snowball loop
 * - Generalized propulsion (fixed-pitch, constant-speed, electric, glider),
 *   V_S0/V_S1, RoC/Sink Rate, and Breguet / Battery range & endurance
 */

import {
  MATERIAL_FACTORS,
  type AircraftConfig,
  type AtmosphereState,
  type FlapType,
  type FlightState,
  type PresetId,
  type PropulsionType,
  type WeightBreakdown,
  type WingDerivedGeometry,
} from './types.ts';

export const G0 = 9.80665;
export const R_AIR = 287.058;
export const GAMMA = 1.4;
export const T0 = 288.15;
export const P0 = 101325.0;
export const RHO0 = 1.225;
export const LAPSE = 0.0065;
export const H_TROPOPAUSE = 11000.0;
export const T_TROPOPAUSE = 216.65;
export const V_CRUISE_REF_MS = 63.0;

const DEG_TO_RAD = Math.PI / 180.0;

/**
 * Compute ISA atmospheric properties at geometric altitude h_m [m].
 * Troposphere up to 11,000 m, isothermal stratosphere above.
 */
export function isaAtmosphere(h_m: number): AtmosphereState {
  let T: number;
  let P: number;
  if (h_m <= H_TROPOPAUSE) {
    T = T0 - LAPSE * h_m;
    P = P0 * Math.pow(T / T0, G0 / (R_AIR * LAPSE));
  } else {
    T = T_TROPOPAUSE;
    const pTrop = P0 * Math.pow(T / T0, G0 / (R_AIR * LAPSE));
    P = pTrop * Math.exp((-G0 * (h_m - H_TROPOPAUSE)) / (R_AIR * T));
  }
  const rho = P / (R_AIR * T);
  const mu =
    1.716e-5 *
    Math.pow(T / 273.15, 1.5) *
    ((273.15 + 110.4) / (T + 110.4));
  const a_ms = Math.sqrt(GAMMA * R_AIR * T);
  return { T_K: T, P_Pa: P, rho, mu, a_ms };
}

/**
 * Compute derived trapezoidal wing parameters (AR, chords, MAC, tip coordinates, wing AC).
 */
export function wingDerived(c: AircraftConfig): WingDerivedGeometry {
  const b = c.span_m;
  const S = c.area_m2;
  const lam = c.taper_ratio;

  const ar = (b * b) / S;
  const c_r = (2.0 * S) / (b * (1.0 + lam));
  const c_t = c_r * lam;
  const mac = ((2.0 / 3.0) * c_r * (1.0 + lam + lam * lam)) / (1.0 + lam);

  const sweep_rad = c.sweep_qc_deg * DEG_TO_RAD;
  const dihedral_rad = c.dihedral_deg * DEG_TO_RAD;

  const y_tip = b / 2.0;
  const x_qc_root = c.x_le_root_m + 0.25 * c_r;
  const x_le_tip = x_qc_root + y_tip * Math.tan(sweep_rad) - 0.25 * c_t;
  const z_tip = y_tip * Math.tan(dihedral_rad);

  const y_mac = ((b / 6.0) * (1.0 + 2.0 * lam)) / (1.0 + lam);
  const tan_le = (x_le_tip - c.x_le_root_m) / y_tip;
  const x_ac_w = c.x_le_root_m + y_mac * tan_le + 0.25 * mac;

  return {
    ar,
    c_r,
    c_t,
    mac,
    sweep_rad,
    dihedral_rad,
    x_le_tip,
    z_tip,
    x_ac_w,
  };
}

/**
 * Torenbeek approximation for fuselage wetted area [m^2].
 */
export function fuselageWettedArea(l_f: number, d_f: number): number {
  const f = l_f / Math.max(d_f, 1e-6);
  const finenessTerm = Math.max(0.05, 1.0 - 2.0 / f);
  return (
    Math.PI *
    d_f *
    l_f *
    Math.pow(finenessTerm, 2.0 / 3.0) *
    (1.0 + 1.0 / (f * f))
  );
}

export const FLAP_HINGE_EFFICIENCY: Record<FlapType, number> = {
  plain: 0.6,
  slotted: 0.78,
  fowler: 0.88,
};

const FLAP_DRAG_FACTOR: Record<FlapType, number> = {
  plain: 1.8,
  slotted: 1.5,
  fowler: 1.65,
};

const FLAP_CLMAX_SECTION_REF: Record<FlapType, number> = {
  plain: 0.9,
  slotted: 1.3,
  fowler: 1.6,
};

/**
 * Glauert thin-airfoil flap effectiveness factor tau(c_f/c) and hinge angle theta_f [rad].
 * theta_f = arccos(2*(c_f/c) - 1), tau = 1 - (theta_f - sin(theta_f))/pi.
 */
export function glauertFlapEffectiveness(flapChordRatio: number): {
  tau: number;
  thetaF: number;
} {
  const cf = Math.min(0.99, Math.max(0.01, flapChordRatio));
  const thetaF = Math.acos(2.0 * cf - 1.0);
  const tau = 1.0 - (thetaF - Math.sin(thetaF)) / Math.PI;
  return { tau, thetaF };
}

const TAU_REF_025 = glauertFlapEffectiveness(0.25).tau;

/**
 * Effective flap deflection [deg] with C^1-smooth separation saturation above 25 deg.
 */
export function effectiveFlapDeflectionDeg(deflectionDeg: number): number {
  if (!Number.isFinite(deflectionDeg) || deflectionDeg <= 0.0) return 0.0;
  if (deflectionDeg <= 25.0) return deflectionDeg;
  return 25.0 + 12.0 * Math.tanh((deflectionDeg - 25.0) / 12.0);
}

/**
 * Inboard flapped wing area ratio S_flapped / S for trapezoidal wing (0 -> eta_f).
 */
export function flappedAreaRatio(
  flapSpanFraction: number,
  taperRatio: number,
): number {
  const etaF = Math.min(1.0, Math.max(0.0, flapSpanFraction));
  return (etaF * (2.0 - etaF * (1.0 - taperRatio))) / (1.0 + taperRatio);
}

/**
 * Cosine of flap hinge-line sweep angle cos(Lambda_hl).
 */
export function flapHingeCosSweep(
  c: AircraftConfig,
  wd: WingDerivedGeometry,
): number {
  const cf = Math.min(0.99, Math.max(0.01, c.flapChordRatio ?? 0.25));
  const xiHinge = 1.0 - cf;
  const halfSpan = Math.max(c.span_m * 0.5, 1e-6);
  const tanHl =
    (wd.x_le_tip - c.x_le_root_m + xiHinge * (wd.c_t - wd.c_r)) / halfSpan;
  return 1.0 / Math.sqrt(1.0 + tanHl * tanHl);
}

/**
 * Local section Delta c_{l,max} on flapped strips (0 when flapDeflectionDeg === 0).
 */
export function flapSectionDeltaClMax(c: AircraftConfig): number {
  const defDeg = c.flapDeflectionDeg ?? 0.0;
  if (defDeg <= 0.0) return 0.0;
  const flapType: FlapType = c.flapType ?? 'slotted';
  const cf = c.flapChordRatio ?? 0.25;
  const defScale = Math.tanh(defDeg / 22.0) / Math.tanh(30.0 / 22.0);
  const tauRatio = glauertFlapEffectiveness(cf).tau / TAU_REF_025;
  return FLAP_CLMAX_SECTION_REF[flapType] * defScale * tauRatio;
}

/**
 * Raymer/DATCOM 3D Delta C_{L,max} from flaps (0 when flapDeflectionDeg === 0).
 */
export function flapDeltaClMax(
  c: AircraftConfig,
  wd: WingDerivedGeometry,
): number {
  const defDeg = c.flapDeflectionDeg ?? 0.0;
  if (defDeg <= 0.0) return 0.0;
  const deltaClSec = flapSectionDeltaClMax(c);
  const areaRatio = flappedAreaRatio(c.flapSpanFraction ?? 0.5, c.taper_ratio);
  const cosLambdaHl = flapHingeCosSweep(c, wd);
  return 0.9 * deltaClSec * areaRatio * cosLambdaHl;
}

/**
 * Raymer/DATCOM flap parasite drag increment Delta C_{D0,flap} (0 when deflection === 0).
 */
export function flapDeltaCd0(c: AircraftConfig): number {
  const defDeg = c.flapDeflectionDeg ?? 0.0;
  if (defDeg <= 0.0) return 0.0;
  const flapType: FlapType = c.flapType ?? 'slotted';
  const cf = Math.min(0.99, Math.max(0.01, c.flapChordRatio ?? 0.25));
  const areaRatio = flappedAreaRatio(c.flapSpanFraction ?? 0.5, c.taper_ratio);
  const sinDelta = Math.sin(defDeg * DEG_TO_RAD);
  return (
    FLAP_DRAG_FACTOR[flapType] *
    Math.pow(cf, 1.38) *
    areaRatio *
    sinDelta *
    sinDelta
  );
}

/**
 * Glauert/DATCOM nose-down flap pitching moment increment Delta C_{m,flap} (0 when deflection === 0).
 */
export function flapDeltaCm(
  c: AircraftConfig,
  wd: WingDerivedGeometry,
): number {
  const defDeg = c.flapDeflectionDeg ?? 0.0;
  if (defDeg <= 0.0) return 0.0;
  const flapType: FlapType = c.flapType ?? 'slotted';
  const cf = Math.min(0.99, Math.max(0.01, c.flapChordRatio ?? 0.25));
  const etaSpan = Math.min(1.0, Math.max(0.0, c.flapSpanFraction ?? 0.5));
  const etaF = FLAP_HINGE_EFFICIENCY[flapType];
  const deltaEffRad = effectiveFlapDeflectionDeg(defDeg) * DEG_TO_RAD;
  const { thetaF } = glauertFlapEffectiveness(cf);
  const areaRatio = flappedAreaRatio(etaSpan, c.taper_ratio);
  const cFlapMean = wd.c_r * (1.0 - 0.5 * etaSpan * (1.0 - c.taper_ratio));
  const kFowler = flapType === 'fowler' ? 1.25 : 1.0;
  const deltaCmSec = -Math.sin(thetaF) * (1.0 - cf) * etaF * deltaEffRad;
  return (
    deltaCmSec * areaRatio * (cFlapMean / Math.max(wd.mac, 1e-6)) * kFowler
  );
}

/**
 * Effective 3D wing C_{L,max} including flap high-lift increment.
 */
export function effectiveClMax3d(
  c: AircraftConfig,
  wd: WingDerivedGeometry,
): number {
  return (
    0.9 * c.cl_max_section * Math.cos(wd.sweep_rad) + flapDeltaClMax(c, wd)
  );
}

/**
 * Effective battery mass [kg] for electric propulsion (auto-derived from fuel_mass_kg when batteryMassKg <= 0).
 */
export function effectiveBatteryMassKg(c: AircraftConfig): number {
  const batt = c.batteryMassKg ?? 0.0;
  if (batt > 0.0) return batt;
  return Math.max(0.0, c.fuel_mass_kg);
}

/**
 * Single source-of-truth vertical z-offsets [m] for main wing root and H-tail
 * shared between the 3D VLM solver and procedural 3D geometry.
 */
export function getAirframeVerticalOffsets(c: AircraftConfig): {
  zWingRoot: number;
  zHTail: number;
  cabinHeight: number;
} {
  const rRatio = (c.fuselage_diameter_m * 0.5) / 0.575;
  const cabinHeight = Math.min(
    1.52,
    Math.max(0.56, 1.195 * (0.45 + 0.55 * rRatio)),
  );
  const wingMount = c.wingMount ?? 'high';
  const tailConfig = c.tailConfig ?? 'conventional';
  const zWingRoot =
    wingMount === 'low'
      ? -(cabinHeight - 0.18 * (cabinHeight / 1.195))
      : wingMount === 'mid'
        ? -0.45 * cabinHeight
        : 0.0;
  const zHTail =
    tailConfig === 't_tail' ? -0.62 + 0.94 * c.v_span_m : -0.6;
  return { zWingRoot, zHTail, cabinHeight };
}

export interface PresetWeightAnchor {
  S0: number;
  AR0: number;
  tc0: number;
  Nz0: number;
  mtot0: number;
  f0: number;
  swetF0: number;
  stail0: number;
  pmax0: number;
  kMatBase: number;
  wingBaseKg: number;
  fusBaseKg: number;
  tailBaseKg: number;
  propBaseKg: number;
  sysBaseKg: number;
}

const PRESET_WEIGHT_ANCHORS: Record<PresetId, PresetWeightAnchor> = {
  c172s: {
    S0: 16.17,
    AR0: (11.0 * 11.0) / 16.17,
    tc0: 0.12,
    Nz0: 5.7,
    mtot0: 1157.0,
    f0: 8.28 / 1.15,
    swetF0: fuselageWettedArea(8.28, 1.15),
    stail0: 3.35 + 1.73,
    pmax0: 134226.0,
    kMatBase: 1.0,
    wingBaseKg: 105.0,
    fusBaseKg: 135.0,
    tailBaseKg: 22.0,
    propBaseKg: 175.0,
    sysBaseKg: 306.0,
  },
  sr22: {
    S0: 13.46,
    AR0: (11.68 * 11.68) / 13.46,
    tc0: 0.12,
    Nz0: 5.7,
    mtot0: 1633.0,
    f0: 7.92 / 1.24,
    swetF0: fuselageWettedArea(7.92, 1.24),
    stail0: 2.65 + 1.5,
    pmax0: 231167.0,
    kMatBase: 0.85,
    wingBaseKg: 165.0,
    fusBaseKg: 215.0,
    tailBaseKg: 35.0,
    propBaseKg: 245.0,
    sysBaseKg: 380.0,
  },
  ask21: {
    S0: 17.95,
    AR0: (17.0 * 17.0) / 17.95,
    tc0: 0.14,
    Nz0: 6.5,
    mtot0: 550.0,
    f0: 8.35 / 0.72,
    swetF0: fuselageWettedArea(8.35, 0.72),
    stail0: 2.2 + 1.35,
    pmax0: 20000.0,
    kMatBase: 0.93,
    wingBaseKg: 175.0,
    fusBaseKg: 112.0,
    tailBaseKg: 18.0,
    propBaseKg: 0.0,
    sysBaseKg: 55.0,
  },
  velis_electro: {
    S0: 9.51,
    AR0: (10.71 * 10.71) / 9.51,
    tc0: 0.12,
    Nz0: 5.7,
    mtot0: 600.0,
    f0: 6.47 / 1.08,
    swetF0: fuselageWettedArea(6.47, 1.08),
    stail0: 1.55 + 1.05,
    pmax0: 57600.0,
    kMatBase: 0.85,
    wingBaseKg: 72.0,
    fusBaseKg: 82.0,
    tailBaseKg: 14.0,
    propBaseKg: 52.0,
    sysBaseKg: 68.0,
  },
};

export interface PresetDragProfile {
  gearDragArea: number;
  strutDragArea: number;
  coolingDragArea: number;
  laminarScale: number;
}

const PRESET_DRAG_PROFILES: Record<PresetId, PresetDragProfile> = {
  c172s: {
    gearDragArea: 0.162,
    strutDragArea: 0.045,
    coolingDragArea: 0.04,
    laminarScale: 1.0,
  },
  sr22: {
    gearDragArea: 0.065,
    strutDragArea: 0.0,
    coolingDragArea: 0.025,
    laminarScale: 0.92,
  },
  ask21: {
    gearDragArea: 0.012,
    strutDragArea: 0.0,
    coolingDragArea: 0.0,
    laminarScale: 0.62,
  },
  velis_electro: {
    gearDragArea: 0.068,
    strutDragArea: 0.0,
    coolingDragArea: 0.008,
    laminarScale: 0.85,
  },
};

export function getPresetWeightAnchor(presetId: PresetId): PresetWeightAnchor {
  return PRESET_WEIGHT_ANCHORS[presetId] ?? PRESET_WEIGHT_ANCHORS.c172s;
}

export function getPresetDragProfile(presetId: PresetId): PresetDragProfile {
  return PRESET_DRAG_PROFILES[presetId] ?? PRESET_DRAG_PROFILES.c172s;
}

/**
 * Coupled structural weight snowball loop anchored to the active aircraft class baseline.
 * C172S reproduces exact v1 (743 kg empty). Iterates until |Delta m_tot| < 0.01 kg.
 */
export function coupledWeight(
  c: AircraftConfig,
  wd: WingDerivedGeometry,
): WeightBreakdown {
  const presetId: PresetId = c.presetId ?? 'c172s';
  const anchor = PRESET_WEIGHT_ANCHORS[presetId] ?? PRESET_WEIGHT_ANCHORS.c172s;
  const k_mat = MATERIAL_FACTORS[c.material] / anchor.kMatBase;
  const { S0, AR0, tc0, Nz0, mtot0, f0, swetF0, stail0, pmax0 } = anchor;

  const f = c.fuselage_length_m / c.fuselage_diameter_m;
  const swet_f = fuselageWettedArea(c.fuselage_length_m, c.fuselage_diameter_m);

  const m_fuselage_kg =
    k_mat *
    anchor.fusBaseKg *
    Math.pow(swet_f / swetF0, 1.086) *
    Math.pow(f0 / f, 0.051);
  const m_tail_kg =
    k_mat *
    anchor.tailBaseKg *
    Math.pow((c.h_area_m2 + c.v_area_m2) / stail0, 0.85);
  const m_prop_kg =
    anchor.propBaseKg > 0
      ? anchor.propBaseKg * Math.pow(c.max_power_sl_w / pmax0, 0.78)
      : 0.0;
  const m_systems_kg = anchor.sysBaseKg;

  const wingGeomFactor =
    k_mat *
    anchor.wingBaseKg *
    Math.pow(c.area_m2 / S0, 0.758) *
    Math.pow(wd.ar / AR0, 0.6) *
    Math.pow(1.0 / Math.cos(wd.sweep_rad), 0.9) *
    Math.pow(tc0 / c.thickness_ratio, 0.3);

  const propulsionType: PropulsionType = c.propulsionType ?? 'fixed_pitch';
  const energyMassKg =
    propulsionType === 'electric' ? effectiveBatteryMassKg(c) : c.fuel_mass_kg;

  let m_tot = mtot0;
  let m_wing_kg = wingGeomFactor;
  let m_empty_kg =
    m_wing_kg + m_fuselage_kg + m_tail_kg + m_prop_kg + m_systems_kg;

  for (let i = 0; i < 50; i++) {
    m_wing_kg =
      wingGeomFactor * Math.pow((c.ult_load_factor * m_tot) / (Nz0 * mtot0), 0.49);
    m_empty_kg =
      m_wing_kg + m_fuselage_kg + m_tail_kg + m_prop_kg + m_systems_kg;
    const m_new = m_empty_kg + energyMassKg + c.payload_mass_kg;
    if (Math.abs(m_new - m_tot) < 0.01) {
      m_tot = m_new;
      break;
    }
    m_tot = m_new;
  }

  return {
    m_empty_kg,
    m_tot_kg: m_tot,
    m_wing_kg,
    m_fuselage_kg,
    m_tail_kg,
    m_prop_kg,
    m_systems_kg,
    weight_n: m_tot * G0,
  };
}

/**
 * Raymer component buildup for zero-lift parasite drag coefficient C_D0 (including flaps).
 */
export function parasiteDragCd0(
  c: AircraftConfig,
  wd: WingDerivedGeometry,
  atm: AtmosphereState,
  airspeed_ms: number,
): number {
  const { rho, mu, a_ms } = atm;
  const V = airspeed_ms;
  const M = V / a_ms;

  const cf = (re: number): number => {
    const logRe = Math.log10(Math.max(re, 1e4));
    return (
      0.455 /
      (Math.pow(logRe, 2.58) * Math.pow(1.0 + 0.144 * M * M, 0.65))
    );
  };

  const re_w = (rho * V * wd.mac) / mu;
  const re_f = (rho * V * c.fuselage_length_m) / mu;
  const c_h = c.h_area_m2 / c.h_span_m;
  const c_v = c.v_area_m2 / c.v_span_m;
  const re_h = (rho * V * c_h) / mu;
  const re_v = (rho * V * c_v) / mu;

  const tc_w = c.thickness_ratio;
  const xcm = c.max_thickness_loc;
  const machSweepFactor = Math.max(
    1.0,
    1.34 * Math.pow(M, 0.18) * Math.pow(Math.cos(wd.sweep_rad), 0.28),
  );
  const machPlainFactor = Math.max(1.0, 1.34 * Math.pow(M, 0.18));

  const ff_w =
    (1.0 + (0.6 / xcm) * tc_w + 100.0 * Math.pow(tc_w, 4)) * machSweepFactor;

  const f = c.fuselage_length_m / c.fuselage_diameter_m;
  const ff_f = 1.0 + 60.0 / Math.pow(f, 3) + f / 400.0;

  const ff_h =
    (1.0 + (0.6 / 0.3) * c.h_tc_ratio + 100.0 * Math.pow(c.h_tc_ratio, 4)) *
    machPlainFactor;
  const ff_v =
    (1.0 + (0.6 / 0.3) * c.v_tc_ratio + 100.0 * Math.pow(c.v_tc_ratio, 4)) *
    machPlainFactor;

  const s_exp = Math.max(
    0.5 * c.area_m2,
    c.area_m2 - wd.c_r * c.fuselage_diameter_m,
  );
  const swet_w = s_exp * (1.977 + 0.52 * tc_w);
  const swet_f = fuselageWettedArea(c.fuselage_length_m, c.fuselage_diameter_m);
  const swet_h = c.h_area_m2 * (1.977 + 0.52 * c.h_tc_ratio);
  const swet_v = c.v_area_m2 * (1.977 + 0.52 * c.v_tc_ratio);

  const cleanArea =
    cf(re_w) * ff_w * 1.0 * swet_w +
    cf(re_f) * ff_f * 1.0 * swet_f +
    cf(re_h) * ff_h * 1.04 * swet_h +
    cf(re_v) * ff_v * 1.04 * swet_v;

  const presetId: PresetId = c.presetId ?? 'c172s';
  const dragProf = PRESET_DRAG_PROFILES[presetId] ?? PRESET_DRAG_PROFILES.c172s;

  const cd0Clean = (dragProf.laminarScale * 1.07 * cleanArea) / c.area_m2;
  const f_gear = c.retractable_gear ? 0.0 : dragProf.gearDragArea;
  const f_strut = (c.wingMount ?? 'high') === 'low' ? 0.0 : dragProf.strutDragArea;
  const f_cool =
    (c.propulsionType ?? 'fixed_pitch') === 'glider'
      ? 0.0
      : dragProf.coolingDragArea;
  return cd0Clean + (f_gear + f_strut + f_cool) / c.area_m2 + flapDeltaCd0(c);
}

/**
 * Gagg-Farrar altitude power lapse for naturally aspirated piston engine [W].
 */
export function shaftPowerAvailable(
  max_power_sl_w: number,
  rho: number,
): number {
  return max_power_sl_w * Math.max(0.0, (rho / RHO0 - 0.12) / 0.88);
}

/**
 * Generalized shaft & propulsive power available [W] across propulsion architectures:
 * - fixed_pitch: Gagg-Farrar lapse + speed-ratio RPM & advance-ratio efficiency derate
 * - constant_speed: Gagg-Farrar lapse + 100% governed RPM + gentle low-speed prop roll-off
 * - electric: zero altitude lapse + smooth prop efficiency curve
 * - glider: zero thrust power (P_avail = 0)
 */
export function propPowerAvailable(
  max_power_sl_w: number,
  prop_efficiency: number,
  rho: number,
  airspeed_ms: number,
  propulsionType: PropulsionType = 'fixed_pitch',
  propDesignCruiseMs: number = V_CRUISE_REF_MS,
): { p_shaft_w: number; p_avail_w: number } {
  if (propulsionType === 'glider') {
    return { p_shaft_w: 0.0, p_avail_w: 0.0 };
  }

  const vCruise = Math.max(propDesignCruiseMs, 1.0);
  const r_v = Math.min(1.0, Math.max(0.25, airspeed_ms / vCruise));

  if (propulsionType === 'constant_speed') {
    const p_shaft_w = shaftPowerAvailable(max_power_sl_w, rho);
    const k_eta = Math.pow(r_v, 0.44);
    const p_avail_w = prop_efficiency * k_eta * p_shaft_w;
    return { p_shaft_w, p_avail_w };
  }

  if (propulsionType === 'electric') {
    const p_shaft_w = max_power_sl_w;
    const k_eta = Math.pow(r_v, 0.44);
    const p_avail_w = prop_efficiency * k_eta * p_shaft_w;
    return { p_shaft_w, p_avail_w };
  }

  // Default: fixed_pitch (exact v1 calibrated model)
  const p_shaft_base = shaftPowerAvailable(max_power_sl_w, rho);
  const k_rpm = 0.78 + 0.22 * r_v;
  const k_eta = Math.pow(r_v, 0.57);
  const p_shaft_w = p_shaft_base * k_rpm;
  const p_avail_w = prop_efficiency * k_eta * p_shaft_w;
  return { p_shaft_w, p_avail_w };
}

/**
 * Stall speed V_S1 / V_S0 [m/s] using 3D wing CL_max estimate (plus optional flap Delta CL_max).
 */
export function stallSpeed(
  weight_n: number,
  rho: number,
  area_m2: number,
  cl_max_section: number,
  sweep_rad: number,
  delta_cl_max_flap = 0.0,
): number {
  const cl_max_3d = Math.max(
    0.1,
    0.9 * cl_max_section * Math.cos(sweep_rad) + delta_cl_max_flap,
  );
  return Math.sqrt((2.0 * weight_n) / (rho * area_m2 * cl_max_3d));
}

export interface FieldPerformanceMetrics {
  takeoffGroundRollM: number | null;
  takeoffDistance50ftM: number | null;
  landingGroundRollM: number;
  landingDistance50ftM: number;
}

const OBSTACLE_50FT_M = 15.24;
const MU_ROLL_DRY = 0.04;
const MU_BRAKE_DRY = 0.4;
const APPROACH_GLIDE_RAD = 3.0 * DEG_TO_RAD;

/**
 * Compute paved dry-runway Takeoff & Landing ground roll and 50 ft obstacle distances [m].
 * Returns null for takeoff metrics on unpowered gliders or when net thrust/climb is non-positive.
 */
export function computeFieldPerformance(
  c: AircraftConfig,
  atm: AtmosphereState,
  wd: WingDerivedGeometry,
  weights: WeightBreakdown,
): FieldPerformanceMetrics {
  const propulsionType: PropulsionType = c.propulsionType ?? 'fixed_pitch';
  const propDesignCruiseMs = c.propDesignCruiseMs ?? V_CRUISE_REF_MS;
  const deltaClMax = flapDeltaClMax(c, wd);
  const clMax3d = effectiveClMax3d(c, wd);
  const vStall = stallSpeed(
    weights.weight_n,
    atm.rho,
    c.area_m2,
    c.cl_max_section,
    wd.sweep_rad,
    deltaClMax,
  );

  const kFree = 1.0 / (Math.PI * Math.max(wd.ar, 0.5) * 0.8);
  const kGround = 0.85 * kFree;

  // --- Takeoff ---
  let takeoffGroundRollM: number | null = null;
  let takeoffDistance50ftM: number | null = null;

  if (propulsionType !== 'glider') {
    const vLof = 1.15 * vStall;
    const vAvgTo = 0.7 * vLof;
    const vClimb = 1.2 * vStall;

    const qAvg = 0.5 * atm.rho * vAvgTo * vAvgTo;
    const clGr = Math.min(0.6 * clMax3d, 0.35 + 0.55 * deltaClMax);
    const cd0Avg = parasiteDragCd0(c, wd, atm, vAvgTo);
    const cdGr = cd0Avg + kGround * clGr * clGr;
    const liftAvg = qAvg * c.area_m2 * clGr;
    const dragAvg = qAvg * c.area_m2 * cdGr;
    const rollResAvg = MU_ROLL_DRY * Math.max(0.0, weights.weight_n - liftAvg);

    const pAvailAvg = propPowerAvailable(
      c.max_power_sl_w,
      c.prop_efficiency,
      atm.rho,
      vAvgTo,
      propulsionType,
      propDesignCruiseMs,
    ).p_avail_w;
    const thrustAvg = vAvgTo > 0.0 ? pAvailAvg / vAvgTo : 0.0;
    const fNet = thrustAvg - dragAvg - rollResAvg;

    if (Number.isFinite(fNet) && fNet > 0.0) {
      const qClimb = 0.5 * atm.rho * vClimb * vClimb;
      const clClimb = weights.weight_n / Math.max(qClimb * c.area_m2, 1e-6);
      const cd0Climb = parasiteDragCd0(c, wd, atm, vClimb);
      const cdClimb = cd0Climb + kFree * clClimb * clClimb;
      const dragClimb = qClimb * c.area_m2 * cdClimb;
      const pAvailClimb = propPowerAvailable(
        c.max_power_sl_w,
        c.prop_efficiency,
        atm.rho,
        vClimb,
        propulsionType,
        propDesignCruiseMs,
      ).p_avail_w;
      const thrustClimb = vClimb > 0.0 ? pAvailClimb / vClimb : 0.0;
      const sinGamma = (thrustClimb - dragClimb) / weights.weight_n;

      if (Number.isFinite(sinGamma) && sinGamma > 0.005) {
        const sGround =
          (weights.weight_n * vLof * vLof) / (2.0 * G0 * fNet);
        const sinGammaClamped = Math.min(0.95, sinGamma);
        const gamma = Math.asin(sinGammaClamped);
        const cosGamma = Math.cos(gamma);

        // Rotation allowance (1.5 s) + circular transition arc (n = 1.15) + climbout to 50 ft
        const sRot = 1.5 * vLof;
        const rTrans = (vLof * vLof) / (0.15 * G0);
        const hTrans = rTrans * (1.0 - cosGamma);

        let sTrans: number;
        let sClimb: number;
        if (hTrans >= OBSTACLE_50FT_M) {
          sTrans = Math.sqrt(
            Math.max(
              0.0,
              rTrans * rTrans -
                (rTrans - OBSTACLE_50FT_M) * (rTrans - OBSTACLE_50FT_M),
            ),
          );
          sClimb = 0.0;
        } else {
          sTrans = rTrans * sinGammaClamped;
          sClimb = (OBSTACLE_50FT_M - hTrans) / Math.tan(gamma);
        }

        const sTotal = sGround + sRot + sTrans + sClimb;
        if (Number.isFinite(sGround) && Number.isFinite(sTotal)) {
          takeoffGroundRollM = sGround;
          takeoffDistance50ftM = sTotal;
        }
      }
    }
  }

  // --- Landing ---
  const vFlare = 1.15 * vStall;
  const vTd = vFlare;
  const vAvgLdg = 0.7 * vTd;

  // 3 deg approach from 50 ft + circular flare arc (n = 1.25)
  const rFlare = (vFlare * vFlare) / (0.25 * G0);
  const hFlare = rFlare * (1.0 - Math.cos(APPROACH_GLIDE_RAD));
  const sApp =
    Math.max(0.0, OBSTACLE_50FT_M - hFlare) / Math.tan(APPROACH_GLIDE_RAD);
  const sFlare = rFlare * Math.sin(APPROACH_GLIDE_RAD);

  const qAvgLdg = 0.5 * atm.rho * vAvgLdg * vAvgLdg;
  const clGrLdg = Math.min(0.5 * clMax3d, 0.3 + 0.4 * deltaClMax);
  const cd0Ldg = parasiteDragCd0(c, wd, atm, vAvgLdg);
  const cdLdg = cd0Ldg + kGround * clGrLdg * clGrLdg;
  const liftAvgLdg = qAvgLdg * c.area_m2 * clGrLdg;
  const dragAvgLdg = qAvgLdg * c.area_m2 * cdLdg;
  const brakeAvg =
    MU_BRAKE_DRY * Math.max(0.0, weights.weight_n - liftAvgLdg);
  const decelForce = Math.max(1.0, brakeAvg + dragAvgLdg);

  // 2.0 s touchdown-to-full-braking free roll + constant-deceleration braking roll
  const sFreeRoll = 2.0 * vTd;
  const sBrake = (weights.weight_n * vTd * vTd) / (2.0 * G0 * decelForce);
  const landingGroundRollM = sFreeRoll + sBrake;
  const landingDistance50ftM = sApp + sFlare + landingGroundRollM;

  return {
    takeoffGroundRollM,
    takeoffDistance50ftM,
    landingGroundRollM,
    landingDistance50ftM,
  };
}

export interface PerformanceMetrics {
  p_shaft_w: number;
  p_avail_w: number;
  p_req_w: number;
  roc_ms: number;
  sink_rate_ms: number;
  v_stall_ms: number;
  range_km: number;
  endurance_hr: number;
}

const ELECTRIC_USABLE_FRACTION = 0.85;
const ELECTRIC_MOTOR_ESC_EFF = 0.9;

/**
 * Compute performance metrics (RoC, Sink Rate, V_S, Breguet / Battery Range & Endurance).
 */
export function computePerformance(
  c: AircraftConfig,
  flight: FlightState,
  atm: AtmosphereState,
  wd: WingDerivedGeometry,
  weights: WeightBreakdown,
  cl: number,
  cd_total: number,
  drag_n: number,
): PerformanceMetrics {
  const propulsionType: PropulsionType = c.propulsionType ?? 'fixed_pitch';
  const propDesignCruiseMs = c.propDesignCruiseMs ?? V_CRUISE_REF_MS;

  const { p_shaft_w, p_avail_w } = propPowerAvailable(
    c.max_power_sl_w,
    c.prop_efficiency,
    atm.rho,
    flight.airspeed_ms,
    propulsionType,
    propDesignCruiseMs,
  );
  const p_req_w = drag_n * flight.airspeed_ms;
  const roc_ms = (p_avail_w - p_req_w) / weights.weight_n;
  const sink_rate_ms = p_req_w / weights.weight_n;

  const deltaClMax = flapDeltaClMax(c, wd);
  const v_stall_ms = stallSpeed(
    weights.weight_n,
    atm.rho,
    c.area_m2,
    c.cl_max_section,
    wd.sweep_rad,
    deltaClMax,
  );

  const ld = cd_total > 0 ? cl / cd_total : 0.0;
  let range_km = 0.0;
  let endurance_hr = 0.0;

  if (propulsionType === 'glider') {
    range_km = 0.0;
    endurance_hr = 0.0;
  } else if (propulsionType === 'electric') {
    const mBatt = effectiveBatteryMassKg(c);
    const whPerKg = c.batteryWhPerKg ?? 220.0;
    const eUsableJ =
      ELECTRIC_USABLE_FRACTION * mBatt * whPerKg * 3600.0;
    if (
      cl > 0.05 &&
      cd_total > 0.0 &&
      eUsableJ > 0.0 &&
      weights.weight_n > 0.0 &&
      atm.rho > 0.0
    ) {
      const totalEff = ELECTRIC_MOTOR_ESC_EFF * c.prop_efficiency;
      range_km =
        (totalEff * ld * (eUsableJ / weights.weight_n)) / 1000.0;
      endurance_hr =
        (totalEff *
          eUsableJ *
          (Math.pow(cl, 1.5) / cd_total) *
          Math.sqrt(0.5 * atm.rho * c.area_m2)) /
        (Math.pow(weights.weight_n, 1.5) * 3600.0);
    }
  } else {
    const m_usable = Math.max(0.0, c.fuel_mass_kg - c.reserve_fuel_kg);
    const m_final = weights.m_tot_kg - m_usable;

    if (cl > 0.05 && m_final > 0.0) {
      const propSpecific = c.prop_efficiency / (G0 * c.bsfc_kg_per_ws);
      range_km =
        (propSpecific * ld * Math.log(weights.m_tot_kg / m_final)) / 1000.0;
      endurance_hr =
        (propSpecific *
          (Math.pow(cl, 1.5) / cd_total) *
          Math.sqrt(2.0 * atm.rho * c.area_m2) *
          (1.0 / Math.sqrt(m_final * G0) - 1.0 / Math.sqrt(weights.weight_n))) /
        3600.0;
    }
  }

  return {
    p_shaft_w,
    p_avail_w,
    p_req_w,
    roc_ms,
    sink_rate_ms,
    v_stall_ms,
    range_km,
    endurance_hr,
  };
}
