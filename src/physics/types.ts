/**
 * Strict SI physics types, Cessna 172S baseline preset, and hard input bounds.
 * Zero React/DOM dependencies. Every quantity is strictly in SI units:
 * m, m^2, kg, N, W, Pa, K, s, rad (except explicit *_deg fields).
 */

export type MaterialType = 'aluminum' | 'cfrp' | 'fiberglass' | 'wood_fabric';

export type PresetId = 'c172s' | 'sr22' | 'ask21' | 'velis_electro';

export const PRESET_IDS: readonly PresetId[] = [
  'c172s',
  'sr22',
  'ask21',
  'velis_electro',
];

export type WingMount = 'high' | 'mid' | 'low';

export const WING_MOUNTS: readonly WingMount[] = ['high', 'mid', 'low'];

export type TailConfig = 'conventional' | 't_tail';

export const TAIL_CONFIGS: readonly TailConfig[] = ['conventional', 't_tail'];

export type FlapType = 'plain' | 'slotted' | 'fowler';

export const FLAP_TYPES: readonly FlapType[] = ['plain', 'slotted', 'fowler'];

export type PropulsionType =
  | 'fixed_pitch'
  | 'constant_speed'
  | 'electric'
  | 'glider';

export const PROPULSION_TYPES: readonly PropulsionType[] = [
  'fixed_pitch',
  'constant_speed',
  'electric',
  'glider',
];

export const MATERIAL_FACTORS: Record<MaterialType, number> = {
  aluminum: 1.0,
  cfrp: 0.85,
  fiberglass: 0.93,
  wood_fabric: 1.1,
};

export interface AircraftConfig {
  // Airframe preset & layout (v2)
  presetId: PresetId;
  wingMount: WingMount;
  tailConfig: TailConfig;

  // Wing geometry
  span_m: number;
  area_m2: number;
  taper_ratio: number;
  sweep_qc_deg: number;
  dihedral_deg: number;
  naca_code: string;
  thickness_ratio: number;
  max_thickness_loc: number;
  cl_max_section: number;
  x_le_root_m: number;

  // Flaps & high-lift (v2)
  flapType: FlapType;
  flapDeflectionDeg: number;
  flapSpanFraction: number;
  flapChordRatio: number;

  // Fuselage & empennage
  fuselage_length_m: number;
  fuselage_diameter_m: number;
  h_area_m2: number;
  h_span_m: number;
  h_arm_m: number;
  h_tc_ratio: number;
  v_area_m2: number;
  v_span_m: number;
  v_tc_ratio: number;

  // Landing gear & propulsion
  retractable_gear: boolean;
  propulsionType: PropulsionType;
  propDesignCruiseMs: number;
  max_power_sl_w: number;
  prop_efficiency: number;
  bsfc_kg_per_ws: number;
  batteryMassKg: number;
  batteryWhPerKg: number;

  // Mass & structure
  material: MaterialType;
  payload_mass_kg: number;
  fuel_mass_kg: number;
  reserve_fuel_kg: number;
  ult_load_factor: number;
  x_cg_m: number;
}

export interface FlightState {
  altitude_m: number;
  airspeed_ms: number;
  alpha_deg: number;
}

export interface FullAircraftInput extends AircraftConfig, FlightState {}

export interface InputBound {
  min: number;
  max: number;
}

export type NumericInputKey = Exclude<
  keyof FullAircraftInput,
  | 'presetId'
  | 'wingMount'
  | 'tailConfig'
  | 'naca_code'
  | 'retractable_gear'
  | 'material'
  | 'flapType'
  | 'propulsionType'
>;

export const INPUT_BOUNDS: Record<NumericInputKey, InputBound> = {
  span_m: { min: 5.0, max: 25.0 },
  area_m2: { min: 5.0, max: 40.0 },
  taper_ratio: { min: 0.2, max: 1.0 },
  sweep_qc_deg: { min: -15.0, max: 45.0 },
  dihedral_deg: { min: -10.0, max: 15.0 },
  thickness_ratio: { min: 0.05, max: 0.25 },
  max_thickness_loc: { min: 0.15, max: 0.5 },
  cl_max_section: { min: 0.8, max: 2.5 },
  x_le_root_m: { min: 0.5, max: 6.0 },
  flapDeflectionDeg: { min: 0.0, max: 40.0 },
  flapSpanFraction: { min: 0.1, max: 0.7 },
  flapChordRatio: { min: 0.15, max: 0.35 },
  fuselage_length_m: { min: 4.0, max: 18.0 },
  fuselage_diameter_m: { min: 0.5, max: 3.0 },
  h_area_m2: { min: 0.4, max: 8.0 },
  h_span_m: { min: 1.5, max: 8.0 },
  h_arm_m: { min: 1.5, max: 10.0 },
  h_tc_ratio: { min: 0.04, max: 0.2 },
  v_area_m2: { min: 0.3, max: 5.0 },
  v_span_m: { min: 0.6, max: 4.0 },
  v_tc_ratio: { min: 0.04, max: 0.2 },
  propDesignCruiseMs: { min: 20.0, max: 150.0 },
  max_power_sl_w: { min: 20000.0, max: 600000.0 },
  prop_efficiency: { min: 0.4, max: 0.95 },
  bsfc_kg_per_ws: { min: 3.0e-8, max: 2.0e-7 },
  batteryMassKg: { min: 0.0, max: 500.0 },
  batteryWhPerKg: { min: 100.0, max: 500.0 },
  payload_mass_kg: { min: 0.0, max: 1000.0 },
  fuel_mass_kg: { min: 0.0, max: 600.0 },
  reserve_fuel_kg: { min: 0.0, max: 150.0 },
  ult_load_factor: { min: 2.5, max: 9.0 },
  x_cg_m: { min: 0.5, max: 8.0 },
  altitude_m: { min: 0.0, max: 12000.0 },
  airspeed_ms: { min: 15.0, max: 150.0 },
  alpha_deg: { min: -10.0, max: 20.0 },
};

export const C172S_BASELINE_CONFIG: AircraftConfig = {
  presetId: 'c172s',
  wingMount: 'high',
  tailConfig: 'conventional',
  span_m: 11.0,
  area_m2: 16.17,
  taper_ratio: 0.687,
  sweep_qc_deg: 0.0,
  dihedral_deg: 1.73,
  naca_code: '2412',
  thickness_ratio: 0.12,
  max_thickness_loc: 0.3,
  cl_max_section: 1.55,
  x_le_root_m: 2.15,
  flapType: 'slotted',
  flapDeflectionDeg: 0.0,
  flapSpanFraction: 0.5,
  flapChordRatio: 0.25,
  fuselage_length_m: 8.28,
  fuselage_diameter_m: 1.15,
  h_area_m2: 3.35,
  h_span_m: 3.45,
  h_arm_m: 4.45,
  h_tc_ratio: 0.09,
  v_area_m2: 1.73,
  v_span_m: 1.5,
  v_tc_ratio: 0.09,
  retractable_gear: false,
  propulsionType: 'fixed_pitch',
  propDesignCruiseMs: 63.0,
  max_power_sl_w: 134226.0,
  prop_efficiency: 0.8,
  bsfc_kg_per_ws: 7.604e-8,
  batteryMassKg: 0.0,
  batteryWhPerKg: 220.0,
  material: 'aluminum',
  payload_mass_kg: 270.0,
  fuel_mass_kg: 144.2,
  reserve_fuel_kg: 22.0,
  ult_load_factor: 5.7,
  x_cg_m: 2.65,
};

export const C172S_BASELINE_FLIGHT: FlightState = {
  altitude_m: 2438.4, // 8,000 ft cruise
  airspeed_ms: 63.0,  // ~122 KTAS
  alpha_deg: 2.2,
};

export const C172S_BASELINE: FullAircraftInput = {
  ...C172S_BASELINE_CONFIG,
  ...C172S_BASELINE_FLIGHT,
};

export interface AtmosphereState {
  T_K: number;
  P_Pa: number;
  rho: number;
  mu: number;
  a_ms: number;
}

export interface WingDerivedGeometry {
  ar: number;
  c_r: number;
  c_t: number;
  mac: number;
  sweep_rad: number;
  dihedral_rad: number;
  x_le_tip: number;
  z_tip: number;
  x_ac_w: number;
}

export interface WeightBreakdown {
  m_empty_kg: number;
  m_tot_kg: number;
  m_wing_kg: number;
  m_fuselage_kg: number;
  m_tail_kg: number;
  m_prop_kg: number;
  m_systems_kg: number;
  weight_n: number;
}

export interface VlmOutput {
  cl: number;
  cdi: number;
  cm: number;
  cm_alpha_per_rad: number;
  cl_alpha_per_rad: number;
  x_np_m: number;
  static_margin: number;
  spanwise_y_m: number[];
  spanwise_cl: number[];
  spanwise_chord_m: number[];
  max_section_cl: number;
  is_stalled: boolean;
}

export type GuardrailSeverity = 'critical' | 'warning';

export type GuardrailId =
  | 'WINGTIP_GROUND_STRIKE'
  | 'FLAP_GROUND_STRIKE'
  | 'PROP_GROUND_STRIKE'
  | 'DETACHED_GEOMETRY'
  | 'FLAP_OVERSPEED'
  | 'STRUCTURAL_AR_LIMIT'
  | 'TAILSTRIKE_RISK'
  | 'OVER_STABLE'
  | 'LOW_YAW_STABILITY'
  | 'SPIRAL_INSTABILITY'
  | 'COMPRESSIBILITY_REGIME'
  | 'FUEL_VOLUME_EXCEEDED';

export interface DesignGuardrail {
  id: GuardrailId;
  severity: GuardrailSeverity;
  title: string;
  detail: string;
  metricSi?: number;
  metricKind?: 'length' | 'airspeed' | 'angle' | 'percent' | 'mass' | 'ratio';
}

export interface SolverOutput {
  atmosphere: AtmosphereState;
  wing: WingDerivedGeometry;
  weights: WeightBreakdown;
  mach: number;
  q_pa: number;
  cd0: number;
  delta_cd0_flap: number;
  cl: number;
  cdi: number;
  cd_total: number;
  ld_ratio: number;
  lift_n: number;
  drag_n: number;
  cm: number;
  delta_cm_flap: number;
  cm_alpha_per_rad: number;
  cl_alpha_per_rad: number;
  x_np_m: number;
  static_margin: number;
  spanwise_y_m: number[];
  spanwise_cl: number[];
  spanwise_chord_m: number[];
  max_section_cl: number;
  delta_cl_max_flap: number;
  cl_max_3d: number;
  p_shaft_w: number;
  p_avail_w: number;
  p_req_w: number;
  v_stall_ms: number;
  roc_ms: number;
  sink_rate_ms: number;
  range_km: number;
  endurance_hr: number;
  takeoffGroundRollM: number | null;
  takeoffDistance50ftM: number | null;
  landingGroundRollM: number;
  landingDistance50ftM: number;
  is_stalled: boolean;
  is_unstable: boolean;
  is_power_insufficient: boolean;
  guardrails: DesignGuardrail[];
}

export interface DragPolarPoint {
  alpha_deg: number;
  cl: number;
  cd0: number;
  cdi: number;
  cd_total: number;
  ld_ratio: number;
  is_stalled: boolean;
}

export interface PowerCurvePoint {
  airspeed_ms: number;
  cl_required: number;
  cd_total: number;
  drag_n: number;
  p_req_w: number;
  p_avail_w: number;
  roc_ms: number;
  is_stalled: boolean;
}

/** Clamp a numeric value to its hard input bound. */
export function clampInput(key: NumericInputKey, value: number): number {
  const { min, max } = INPUT_BOUNDS[key];
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}
