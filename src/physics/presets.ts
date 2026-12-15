/**
 * PlaneMod Pro v2.0 Fleet Preset Registry.
 * Covers all four propulsion architectures (Fixed-Pitch, Constant-Speed, Electric, Glider)
 * and airframe layouts (High/Low Wing, Conventional/T-Tail) in strict SI units.
 */

import {
  C172S_BASELINE_CONFIG,
  C172S_BASELINE_FLIGHT,
  type AircraftConfig,
  type FlightState,
  type PresetId,
} from './types.ts';

export interface AircraftPreset {
  id: PresetId;
  shortName: string;
  name: string;
  propulsionTag: string;
  summary: string;
  airfoilProxyNote: string;
  config: AircraftConfig;
  flight: FlightState;
}

export const AIRCRAFT_PRESETS: Record<PresetId, AircraftPreset> = {
  c172s: {
    id: 'c172s',
    shortName: 'C172S',
    name: 'Cessna 172S Skyhawk',
    propulsionTag: 'Fixed-Pitch',
    summary: '4-seat high-wing trainer · 180 hp Lycoming IO-360',
    airfoilProxyNote: 'Production airfoil: NACA 2412 (direct analytical match)',
    config: { ...C172S_BASELINE_CONFIG },
    flight: { ...C172S_BASELINE_FLIGHT },
  },

  sr22: {
    id: 'sr22',
    shortName: 'SR22',
    name: 'Cirrus SR22 (G6)',
    propulsionTag: 'Const-Speed',
    summary: 'High-speed composite low-wing · 310 hp Continental IO-550',
    airfoilProxyNote:
      'Production wing: Proprietary John Roncz section — modeled via NACA camber proxy + composite laminar k_lam',
    config: {
      presetId: 'sr22',
      wingMount: 'low',
      tailConfig: 'conventional',
      span_m: 11.68,
      area_m2: 13.46,
      taper_ratio: 0.55,
      sweep_qc_deg: 1.5,
      dihedral_deg: 4.5,
      naca_code: '2412',
      thickness_ratio: 0.12,
      max_thickness_loc: 0.3,
      cl_max_section: 1.62,
      x_le_root_m: 2.02,
      flapType: 'slotted',
      flapDeflectionDeg: 0.0,
      flapSpanFraction: 0.5,
      flapChordRatio: 0.25,
      fuselage_length_m: 7.92,
      fuselage_diameter_m: 1.24,
      h_area_m2: 2.65,
      h_span_m: 3.6,
      h_arm_m: 4.15,
      h_tc_ratio: 0.09,
      v_area_m2: 1.5,
      v_span_m: 1.4,
      v_tc_ratio: 0.09,
      retractable_gear: false,
      propulsionType: 'constant_speed',
      propDesignCruiseMs: 93.0,
      max_power_sl_w: 231167.0,
      prop_efficiency: 0.84,
      bsfc_kg_per_ws: 7.35e-8,
      batteryMassKg: 0.0,
      batteryWhPerKg: 220.0,
      material: 'cfrp',
      payload_mass_kg: 345.0,
      fuel_mass_kg: 248.0,
      reserve_fuel_kg: 30.0,
      ult_load_factor: 5.7,
      x_cg_m: 2.48,
    },
    flight: {
      altitude_m: 2438.4, // 8,000 ft cruise
      airspeed_ms: 91.0, // ~177 KTAS
      alpha_deg: 1.7,
    },
  },

  ask21: {
    id: 'ask21',
    shortName: 'ASK-21',
    name: 'Schleicher ASK-21',
    propulsionTag: 'Glider',
    summary: '2-seat fiberglass training sailplane · T-tail · L/D ~ 33',
    airfoilProxyNote:
      'Production wing: Blended Wortmann FX S02-196 (root) → FX 60-126 (tip) — modeled via NACA camber proxy + laminar drag',
    config: {
      presetId: 'ask21',
      wingMount: 'mid',
      tailConfig: 't_tail',
      span_m: 17.0,
      area_m2: 17.95,
      taper_ratio: 0.42,
      sweep_qc_deg: 0.0,
      dihedral_deg: 4.0,
      naca_code: '4412',
      thickness_ratio: 0.14,
      max_thickness_loc: 0.35,
      cl_max_section: 1.55,
      x_le_root_m: 2.35,
      flapType: 'plain',
      flapDeflectionDeg: 0.0,
      flapSpanFraction: 0.45,
      flapChordRatio: 0.2,
      fuselage_length_m: 8.35,
      fuselage_diameter_m: 0.72,
      h_area_m2: 2.2,
      h_span_m: 3.0,
      h_arm_m: 4.35,
      h_tc_ratio: 0.09,
      v_area_m2: 1.35,
      v_span_m: 1.4,
      v_tc_ratio: 0.09,
      retractable_gear: true,
      propulsionType: 'glider',
      propDesignCruiseMs: 32.0,
      max_power_sl_w: 20000.0, // unused in glider mode
      prop_efficiency: 0.8,
      bsfc_kg_per_ws: 7.604e-8,
      batteryMassKg: 0.0,
      batteryWhPerKg: 220.0,
      material: 'fiberglass',
      payload_mass_kg: 190.0,
      fuel_mass_kg: 0.0,
      reserve_fuel_kg: 0.0,
      ult_load_factor: 6.5,
      x_cg_m: 2.7,
    },
    flight: {
      altitude_m: 1500.0,
      airspeed_ms: 28.0, // ~54 KTAS best glide
      alpha_deg: 4.2,
    },
  },

  velis_electro: {
    id: 'velis_electro',
    shortName: 'Velis Electro',
    name: 'Pipistrel Velis Electro',
    propulsionTag: 'Electric',
    summary: '2-seat EASA-certified electric trainer · T-tail · 57.6 kW',
    airfoilProxyNote:
      'Production wing: IMD 029-b — modeled via NACA camber proxy + laminar drag',
    config: {
      presetId: 'velis_electro',
      wingMount: 'high',
      tailConfig: 't_tail',
      span_m: 10.71,
      area_m2: 9.51,
      taper_ratio: 0.55,
      sweep_qc_deg: 0.0,
      dihedral_deg: 2.0,
      naca_code: '4412',
      thickness_ratio: 0.12,
      max_thickness_loc: 0.35,
      cl_max_section: 1.55,
      x_le_root_m: 1.75,
      flapType: 'slotted',
      flapDeflectionDeg: 0.0,
      flapSpanFraction: 0.5,
      flapChordRatio: 0.25,
      fuselage_length_m: 6.47,
      fuselage_diameter_m: 1.08,
      h_area_m2: 1.55,
      h_span_m: 2.45,
      h_arm_m: 3.65,
      h_tc_ratio: 0.09,
      v_area_m2: 1.05,
      v_span_m: 1.25,
      v_tc_ratio: 0.09,
      retractable_gear: false,
      propulsionType: 'electric',
      propDesignCruiseMs: 46.0,
      max_power_sl_w: 57600.0,
      prop_efficiency: 0.64,
      bsfc_kg_per_ws: 7.604e-8,
      batteryMassKg: 140.0,
      batteryWhPerKg: 195.0,
      material: 'cfrp',
      payload_mass_kg: 172.0,
      fuel_mass_kg: 0.0,
      reserve_fuel_kg: 0.0,
      ult_load_factor: 5.7,
      x_cg_m: 2.1,
    },
    flight: {
      altitude_m: 1000.0,
      airspeed_ms: 46.5, // ~90 KTAS cruise
      alpha_deg: 3.0,
    },
  },
};

export function getAircraftPreset(presetId?: PresetId): AircraftPreset {
  if (presetId && presetId in AIRCRAFT_PRESETS) {
    return AIRCRAFT_PRESETS[presetId];
  }
  return AIRCRAFT_PRESETS.c172s;
}
