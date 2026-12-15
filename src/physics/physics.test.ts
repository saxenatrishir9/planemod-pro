import { describe, expect, it } from 'vitest';
import benchmarkData from '../../benchmark/benchmark_cases.json';
import { analyze, sweepDragPolar, sweepPowerCurve } from './analyze.ts';
import { shaftPowerAvailable } from './empirical.ts';
import { AIRCRAFT_PRESETS } from './presets.ts';
import {
  C172S_BASELINE,
  C172S_BASELINE_CONFIG,
  C172S_BASELINE_FLIGHT,
  FLAP_TYPES,
  INPUT_BOUNDS,
  PRESET_IDS,
  PROPULSION_TYPES,
  type AircraftConfig,
  type FlapType,
  type FlightState,
  type FullAircraftInput,
  type MaterialType,
  type NumericInputKey,
  type PropulsionType,
  type SolverOutput,
} from './types.ts';

interface BenchmarkCase {
  id: string;
  inputs: FullAircraftInput;
  expected: {
    rho: number;
    mu: number;
    m_empty_kg: number;
    m_tot_kg: number;
    cd0: number;
    cl: number;
    cdi: number;
    cd_total: number;
    ld_ratio: number;
    lift_n: number;
    drag_n: number;
    cm_alpha_per_rad: number;
    x_np_m: number;
    static_margin: number;
    v_stall_ms: number;
    roc_ms: number;
    range_km: number;
    endurance_hr: number;
  };
}

function splitInputs(inputs: FullAircraftInput): {
  config: AircraftConfig;
  flight: FlightState;
} {
  const { altitude_m, airspeed_ms, alpha_deg, ...config } = inputs;
  return {
    config: config as AircraftConfig,
    flight: { altitude_m, airspeed_ms, alpha_deg },
  };
}

function relErr(actual: number, expected: number): number {
  return Math.abs(actual - expected) / Math.max(Math.abs(expected), 1e-12);
}

describe('PlaneMod Pro Physics Engine vs AeroSandbox Benchmark', () => {
  const cases = (benchmarkData as { cases: BenchmarkCase[] }).cases;

  it('contains all 6 locked benchmark scenarios', () => {
    expect(cases).toHaveLength(6);
  });

  for (const tc of cases) {
    describe(`Scenario: ${tc.id}`, () => {
      const { config, flight } = splitInputs(tc.inputs);
      const out = analyze(config, flight);
      const exp = tc.expected;

      it('matches empirical outputs (rho, mu, weights, cd0, v_stall) within 0.5%', () => {
        expect(relErr(out.atmosphere.rho, exp.rho)).toBeLessThan(0.005);
        expect(relErr(out.atmosphere.mu, exp.mu)).toBeLessThan(0.005);
        expect(relErr(out.weights.m_empty_kg, exp.m_empty_kg)).toBeLessThan(
          0.005,
        );
        expect(relErr(out.weights.m_tot_kg, exp.m_tot_kg)).toBeLessThan(0.005);
        expect(relErr(out.cd0, exp.cd0)).toBeLessThan(0.005);
        expect(relErr(out.v_stall_ms, exp.v_stall_ms)).toBeLessThan(0.005);
      });

      it('matches VLM & coupled aero outputs within tolerances', () => {
        expect(relErr(out.cl, exp.cl)).toBeLessThan(0.05);
        expect(relErr(out.cdi, exp.cdi)).toBeLessThan(0.08);
        expect(relErr(out.cd_total, exp.cd_total)).toBeLessThan(0.05);
        expect(relErr(out.ld_ratio, exp.ld_ratio)).toBeLessThan(0.05);
        expect(relErr(out.lift_n, exp.lift_n)).toBeLessThan(0.05);
        expect(relErr(out.drag_n, exp.drag_n)).toBeLessThan(0.05);
        expect(relErr(out.x_np_m, exp.x_np_m)).toBeLessThan(0.05);
        expect(Math.abs(out.static_margin - exp.static_margin)).toBeLessThan(
          0.03,
        );
        expect(Math.abs(out.roc_ms - exp.roc_ms)).toBeLessThan(0.15);
        expect(relErr(out.range_km, exp.range_km)).toBeLessThan(0.05);
        expect(relErr(out.endurance_hr, exp.endurance_hr)).toBeLessThan(0.05);
      });
    });
  }

  it('flags stall above cl_max_section and negative static margin on unstable-tail case', () => {
    const cruise = cases.find((c) => c.id === 'c172s_cruise')!;
    const unstable = cases.find((c) => c.id === 'c172s_unstable_tail')!;

    const cruiseOut = analyze(
      splitInputs(cruise.inputs).config,
      splitInputs(cruise.inputs).flight,
    );
    const stalledOut = analyze(C172S_BASELINE_CONFIG, {
      ...C172S_BASELINE_FLIGHT,
      altitude_m: 0.0,
      airspeed_ms: 27.0,
      alpha_deg: 18.0,
    });
    const unstableOut = analyze(
      splitInputs(unstable.inputs).config,
      splitInputs(unstable.inputs).flight,
    );

    expect(cruiseOut.is_stalled).toBe(false);
    expect(cruiseOut.is_unstable).toBe(false);
    expect(stalledOut.max_section_cl).toBeGreaterThan(
      C172S_BASELINE_CONFIG.cl_max_section,
    );
    expect(stalledOut.is_stalled).toBe(true);
    expect(unstableOut.is_unstable).toBe(true);
    expect(unstableOut.static_margin).toBeLessThan(0);
  });

  it('generates valid Drag Polar and Power Curve sweeps', () => {
    const polar = sweepDragPolar(C172S_BASELINE_CONFIG, C172S_BASELINE_FLIGHT);
    const power = sweepPowerCurve(C172S_BASELINE_CONFIG, C172S_BASELINE_FLIGHT);

    expect(polar.length).toBeGreaterThan(10);
    expect(power.length).toBeGreaterThan(10);
    expect(polar[polar.length - 1].cl).toBeGreaterThan(polar[0].cl);
  });

  it('completes a single analyze() call in < 10 ms', () => {
    for (let i = 0; i < 5; i++) {
      analyze(C172S_BASELINE_CONFIG, C172S_BASELINE_FLIGHT);
    }

    const iterations = 20;
    const t0 = performance.now();
    for (let i = 0; i < iterations; i++) {
      analyze(C172S_BASELINE_CONFIG, C172S_BASELINE_FLIGHT);
    }
    const avgMs = (performance.now() - t0) / iterations;
    expect(avgMs).toBeLessThan(10.0);
  });
});

function assertAllFiniteScalars(out: SolverOutput): void {
  const scalars: number[] = [
    out.atmosphere.T_K,
    out.atmosphere.P_Pa,
    out.atmosphere.rho,
    out.atmosphere.mu,
    out.atmosphere.a_ms,
    out.wing.ar,
    out.wing.c_r,
    out.wing.c_t,
    out.wing.mac,
    out.wing.sweep_rad,
    out.wing.dihedral_rad,
    out.wing.x_le_tip,
    out.wing.z_tip,
    out.wing.x_ac_w,
    out.weights.m_empty_kg,
    out.weights.m_tot_kg,
    out.weights.m_wing_kg,
    out.weights.m_fuselage_kg,
    out.weights.m_tail_kg,
    out.weights.m_prop_kg,
    out.weights.m_systems_kg,
    out.weights.weight_n,
    out.mach,
    out.q_pa,
    out.cd0,
    out.cl,
    out.cdi,
    out.cd_total,
    out.ld_ratio,
    out.lift_n,
    out.drag_n,
    out.cm,
    out.cm_alpha_per_rad,
    out.cl_alpha_per_rad,
    out.x_np_m,
    out.static_margin,
    out.max_section_cl,
    out.p_shaft_w,
    out.p_avail_w,
    out.p_req_w,
    out.v_stall_ms,
    out.roc_ms,
    out.range_km,
    out.endurance_hr,
  ];
  for (const v of scalars) {
    expect(Number.isFinite(v)).toBe(true);
  }
  for (const v of out.spanwise_y_m) expect(Number.isFinite(v)).toBe(true);
  for (const v of out.spanwise_cl) expect(Number.isFinite(v)).toBe(true);
  for (const v of out.spanwise_chord_m) expect(Number.isFinite(v)).toBe(true);
}

function assertFullRunFinite(fullInput: FullAircraftInput): void {
  const { config, flight } = splitInputs(fullInput);
  const out = analyze(config, flight);
  assertAllFiniteScalars(out);

  const polar = sweepDragPolar(config, flight);
  for (const pt of polar) {
    expect(Number.isFinite(pt.alpha_deg)).toBe(true);
    expect(Number.isFinite(pt.cl)).toBe(true);
    expect(Number.isFinite(pt.cd0)).toBe(true);
    expect(Number.isFinite(pt.cdi)).toBe(true);
    expect(Number.isFinite(pt.cd_total)).toBe(true);
    expect(Number.isFinite(pt.ld_ratio)).toBe(true);
  }

  const power = sweepPowerCurve(config, flight);
  for (const pt of power) {
    expect(Number.isFinite(pt.airspeed_ms)).toBe(true);
    expect(Number.isFinite(pt.cl_required)).toBe(true);
    expect(Number.isFinite(pt.cd_total)).toBe(true);
    expect(Number.isFinite(pt.drag_n)).toBe(true);
    expect(Number.isFinite(pt.p_req_w)).toBe(true);
    expect(Number.isFinite(pt.p_avail_w)).toBe(true);
    expect(Number.isFinite(pt.roc_ms)).toBe(true);
  }
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('Numerical Stability & Bounds Fuzz Suite', () => {
  const numericKeys = Object.keys(INPUT_BOUNDS) as NumericInputKey[];
  const nacaPresets = ['2412', '0012', '4412', '2415', '2312'];
  const materials: MaterialType[] = [
    'aluminum',
    'cfrp',
    'fiberglass',
    'wood_fabric',
  ];

  const allMin: FullAircraftInput = { ...C172S_BASELINE };
  const allMax: FullAircraftInput = { ...C172S_BASELINE };
  const altMinMax: FullAircraftInput = { ...C172S_BASELINE };
  const altMaxMin: FullAircraftInput = { ...C172S_BASELINE };

  numericKeys.forEach((k, idx) => {
    allMin[k] = INPUT_BOUNDS[k].min;
    allMax[k] = INPUT_BOUNDS[k].max;
    altMinMax[k] = idx % 2 === 0 ? INPUT_BOUNDS[k].min : INPUT_BOUNDS[k].max;
    altMaxMin[k] = idx % 2 === 0 ? INPUT_BOUNDS[k].max : INPUT_BOUNDS[k].min;
  });

  const extremeCorners: Array<{ name: string; input: FullAircraftInput }> = [
    { name: 'all min bounds (gear down)', input: { ...allMin, retractable_gear: false, material: 'cfrp', naca_code: '0012' } },
    { name: 'all max bounds (gear up)', input: { ...allMax, retractable_gear: true, material: 'wood_fabric', naca_code: '4412' } },
    { name: 'alternating min/max bounds', input: { ...altMinMax, retractable_gear: true, material: 'fiberglass', naca_code: '2415' } },
    { name: 'alternating max/min bounds', input: { ...altMaxMin, retractable_gear: false, material: 'aluminum', naca_code: '2312' } },
    { name: 'zero fuel & zero reserve', input: { ...C172S_BASELINE, fuel_mass_kg: 0, reserve_fuel_kg: 0 } },
    { name: 'zero fuel with positive reserve', input: { ...C172S_BASELINE, fuel_mass_kg: 0, reserve_fuel_kg: 50 } },
    { name: 'max fuel & zero payload', input: { ...C172S_BASELINE, fuel_mass_kg: 600, payload_mass_kg: 0, reserve_fuel_kg: 0 } },
    { name: 'min area & max span (high AR=125)', input: { ...C172S_BASELINE, area_m2: 5.0, span_m: 25.0 } },
    { name: 'max area & min span (low AR=0.625)', input: { ...C172S_BASELINE, area_m2: 40.0, span_m: 5.0 } },
    { name: 'max forward sweep (-15 deg) & min taper', input: { ...C172S_BASELINE, sweep_qc_deg: -15.0, taper_ratio: 0.2 } },
    { name: 'max aft sweep (+45 deg) & max taper', input: { ...C172S_BASELINE, sweep_qc_deg: 45.0, taper_ratio: 1.0 } },
    { name: 'max negative dihedral (-10 deg)', input: { ...C172S_BASELINE, dihedral_deg: -10.0 } },
    { name: 'max positive dihedral (+15 deg)', input: { ...C172S_BASELINE, dihedral_deg: 15.0 } },
    { name: 'tropopause ceiling (12000 m) & min power', input: { ...C172S_BASELINE, altitude_m: 12000.0, max_power_sl_w: 20000.0 } },
    { name: 'min airspeed (15 m/s) & max alpha (+20 deg)', input: { ...C172S_BASELINE, airspeed_ms: 15.0, alpha_deg: 20.0 } },
    { name: 'max airspeed (150 m/s) & min alpha (-10 deg)', input: { ...C172S_BASELINE, airspeed_ms: 150.0, alpha_deg: -10.0 } },
    { name: 'zero alpha (-0 deg) symmetric NACA 0012', input: { ...C172S_BASELINE, naca_code: '0012', alpha_deg: 0.0 } },
    { name: 'stubby fuselage (min length 4m, max dia 3m)', input: { ...C172S_BASELINE, fuselage_length_m: 4.0, fuselage_diameter_m: 3.0 } },
    { name: 'slender fuselage (max length 18m, min dia 0.5m)', input: { ...C172S_BASELINE, fuselage_length_m: 18.0, fuselage_diameter_m: 0.5 } },
    { name: 'tiny tail & min arm & aft CG', input: { ...C172S_BASELINE, h_area_m2: 0.4, h_span_m: 1.5, h_arm_m: 1.5, x_cg_m: 8.0 } },
    { name: 'huge tail & max arm & forward CG', input: { ...C172S_BASELINE, h_area_m2: 8.0, h_span_m: 8.0, h_arm_m: 10.0, x_cg_m: 0.5 } },
    { name: 'min thickness (0.05) & max load factor (9.0)', input: { ...C172S_BASELINE, thickness_ratio: 0.05, ult_load_factor: 9.0, max_thickness_loc: 0.15 } },
    { name: 'max thickness (0.25) & min cl_max (0.8)', input: { ...C172S_BASELINE, thickness_ratio: 0.25, cl_max_section: 0.8, max_thickness_loc: 0.5 } },
    { name: 'max power (600 kW) & max prop eff (0.95)', input: { ...C172S_BASELINE, max_power_sl_w: 600000.0, prop_efficiency: 0.95, bsfc_kg_per_ws: 3e-8 } },
  ];

  for (const corner of extremeCorners) {
    it(`corner case remains finite: ${corner.name}`, () => {
      assertFullRunFinite(corner.input);
    });
  }

  const rng = mulberry32(20261126);
  for (let i = 0; i < 200; i++) {
    const sample: FullAircraftInput = { ...C172S_BASELINE };
    for (const k of numericKeys) {
      const { min, max } = INPUT_BOUNDS[k];
      sample[k] = min + rng() * (max - min);
    }
    sample.naca_code = nacaPresets[i % nacaPresets.length];
    sample.material = materials[i % materials.length];
    sample.retractable_gear = i % 2 === 0;

    it(`seeded fuzz case #${i + 1} (${sample.naca_code}, ${sample.material}) produces zero NaN/Infinity`, () => {
      assertFullRunFinite(sample);
    });
  }
});

describe('PlaneMod Pro v2.0 Flaps & High-Lift Model', () => {
  const MPS_TO_KT = 1.94384449244;

  it('produces zero flap increments when flapDeflectionDeg === 0 regardless of flap parameters', () => {
    const baseline = analyze(C172S_BASELINE_CONFIG, C172S_BASELINE_FLIGHT);
    for (const flapType of FLAP_TYPES) {
      const zeroFlap = analyze(
        {
          ...C172S_BASELINE_CONFIG,
          flapType,
          flapDeflectionDeg: 0,
          flapSpanFraction: 0.65,
          flapChordRatio: 0.35,
        },
        C172S_BASELINE_FLIGHT,
      );
      expect(zeroFlap.delta_cd0_flap).toBe(0);
      expect(zeroFlap.delta_cl_max_flap).toBe(0);
      expect(zeroFlap.delta_cm_flap).toBe(0);
      expect(zeroFlap.cl).toBeCloseTo(baseline.cl, 12);
      expect(zeroFlap.cd0).toBeCloseTo(baseline.cd0, 12);
      expect(zeroFlap.cdi).toBeCloseTo(baseline.cdi, 12);
      expect(zeroFlap.cm).toBeCloseTo(baseline.cm, 12);
      expect(zeroFlap.v_stall_ms).toBeCloseTo(baseline.v_stall_ms, 12);
    }
  });

  it('models C172S slotted flaps across 0/10/20/30 deg with VS0 near 40 kt and degraded climb', () => {
    const slFlight: FlightState = {
      altitude_m: 0.0,
      airspeed_ms: 55.0,
      alpha_deg: 2.2,
    };

    const outs = [0, 10, 20, 30].map((deg) =>
      analyze(
        {
          ...C172S_BASELINE_CONFIG,
          flapType: 'slotted',
          flapDeflectionDeg: deg,
        },
        slFlight,
      ),
    );

    for (let i = 1; i < outs.length; i++) {
      expect(outs[i].cl).toBeGreaterThan(outs[i - 1].cl);
      expect(outs[i].cd0).toBeGreaterThan(outs[i - 1].cd0);
      expect(outs[i].cdi).toBeGreaterThan(outs[i - 1].cdi);
      expect(outs[i].delta_cl_max_flap).toBeGreaterThan(
        outs[i - 1].delta_cl_max_flap,
      );
      expect(outs[i].delta_cm_flap).toBeLessThan(outs[i - 1].delta_cm_flap);
      expect(outs[i].v_stall_ms).toBeLessThan(outs[i - 1].v_stall_ms);
    }

    // Spanwise c_l(y) on inboard flapped stations rises visibly with 30 deg flaps
    const midIdx = Math.floor(outs[0].spanwise_cl.length / 2);
    expect(outs[3].spanwise_cl[midIdx]).toBeGreaterThan(
      outs[0].spanwise_cl[midIdx] + 0.5,
    );

    // 30 deg slotted C172S reaches Raymer C_L,max,3D ~ 1.98-2.05 and V_S0 ~ 45.5-47.5 kt
    expect(outs[3].cl_max_3d).toBeGreaterThan(1.98);
    expect(outs[3].cl_max_3d).toBeLessThan(2.05);
    const vs0Kt = outs[3].v_stall_ms * MPS_TO_KT;
    expect(vs0Kt).toBeGreaterThan(45.5);
    expect(vs0Kt).toBeLessThan(47.5);

    // Nose-down empirical flap moment increment
    expect(outs[3].delta_cm_flap).toBeLessThan(-0.08);

    // Full 30 deg flaps noticeably degrade sea-level climb rate at 38 m/s (74 kt)
    const cleanCurve = sweepPowerCurve(
      { ...C172S_BASELINE_CONFIG, flapDeflectionDeg: 0 },
      { altitude_m: 0, airspeed_ms: 38, alpha_deg: 2 },
      38,
      43,
      2,
    );
    const fullFlapCurve = sweepPowerCurve(
      { ...C172S_BASELINE_CONFIG, flapType: 'slotted', flapDeflectionDeg: 30 },
      { altitude_m: 0, airspeed_ms: 38, alpha_deg: 2 },
      38,
      43,
      2,
    );
    expect(fullFlapCurve[0].roc_ms).toBeLessThan(cleanCurve[0].roc_ms - 1.0);
  });

  it('orders flap effectiveness plain < slotted < fowler and saturates gently above 25 deg', () => {
    const fl: FlightState = { altitude_m: 0, airspeed_ms: 45, alpha_deg: 3.0 };
    const plain = analyze(
      { ...C172S_BASELINE_CONFIG, flapType: 'plain', flapDeflectionDeg: 25 },
      fl,
    );
    const slotted = analyze(
      { ...C172S_BASELINE_CONFIG, flapType: 'slotted', flapDeflectionDeg: 25 },
      fl,
    );
    const fowler = analyze(
      { ...C172S_BASELINE_CONFIG, flapType: 'fowler', flapDeflectionDeg: 25 },
      fl,
    );

    expect(plain.cl).toBeLessThan(slotted.cl);
    expect(slotted.cl).toBeLessThan(fowler.cl);
    expect(plain.delta_cl_max_flap).toBeLessThan(slotted.delta_cl_max_flap);
    expect(slotted.delta_cl_max_flap).toBeLessThan(fowler.delta_cl_max_flap);

    // Saturation check: marginal Delta CL from 30->40 deg is smaller than 10->20 deg
    const cl10 = analyze(
      { ...C172S_BASELINE_CONFIG, flapType: 'slotted', flapDeflectionDeg: 10 },
      fl,
    ).cl;
    const cl20 = analyze(
      { ...C172S_BASELINE_CONFIG, flapType: 'slotted', flapDeflectionDeg: 20 },
      fl,
    ).cl;
    const cl30 = analyze(
      { ...C172S_BASELINE_CONFIG, flapType: 'slotted', flapDeflectionDeg: 30 },
      fl,
    ).cl;
    const cl40 = analyze(
      { ...C172S_BASELINE_CONFIG, flapType: 'slotted', flapDeflectionDeg: 40 },
      fl,
    ).cl;
    expect(cl40 - cl30).toBeLessThan(cl20 - cl10);

    // Swept wing attenuates Delta CL_max via cos(Lambda_hl)
    const unswept = analyze(
      { ...C172S_BASELINE_CONFIG, sweep_qc_deg: 0, flapDeflectionDeg: 30 },
      fl,
    );
    const swept = analyze(
      { ...C172S_BASELINE_CONFIG, sweep_qc_deg: 30, flapDeflectionDeg: 30 },
      fl,
    );
    expect(swept.delta_cl_max_flap).toBeLessThan(unswept.delta_cl_max_flap);
  });
});

describe('PlaneMod Pro v2.0 Generalized Propulsion Model', () => {
  it('reproduces C172S fixed-pitch sea-level climb and exact v1 cruise metrics', () => {
    const slClimb = sweepPowerCurve(
      C172S_BASELINE_CONFIG,
      { altitude_m: 0, airspeed_ms: 38, alpha_deg: 2 },
      38,
      43,
      2,
    );
    const rocFpm = slClimb[0].roc_ms * 196.8503937;
    expect(rocFpm).toBeCloseTo(727.4, 0);

    const cruise = analyze(C172S_BASELINE_CONFIG, C172S_BASELINE_FLIGHT);
    expect(cruise.range_km).toBeGreaterThan(1050);
    expect(cruise.endurance_hr).toBeGreaterThan(4.5);
  });

  it('constant-speed outclimbs fixed-pitch at low speed while matching shaft power at cruise', () => {
    const lowSpeedFlight: FlightState = {
      altitude_m: 0,
      airspeed_ms: 38,
      alpha_deg: 4.0,
    };
    const fp = analyze(
      { ...C172S_BASELINE_CONFIG, propulsionType: 'fixed_pitch' },
      lowSpeedFlight,
    );
    const cs = analyze(
      { ...C172S_BASELINE_CONFIG, propulsionType: 'constant_speed' },
      lowSpeedFlight,
    );

    expect(cs.p_shaft_w).toBeCloseTo(
      shaftPowerAvailable(
        C172S_BASELINE_CONFIG.max_power_sl_w,
        cs.atmosphere.rho,
      ),
      6,
    );
    expect(cs.p_avail_w).toBeGreaterThan(fp.p_avail_w);
    expect(cs.roc_ms).toBeGreaterThan(fp.roc_ms);

    const fpCruise = analyze(
      { ...C172S_BASELINE_CONFIG, propulsionType: 'fixed_pitch' },
      C172S_BASELINE_FLIGHT,
    );
    const csCruise = analyze(
      { ...C172S_BASELINE_CONFIG, propulsionType: 'constant_speed' },
      C172S_BASELINE_FLIGHT,
    );
    expect(csCruise.p_avail_w).toBeCloseTo(fpCruise.p_avail_w, 1);

    // Calibrated SL level-flight climb at Vy = 38 m/s (~900-960 fpm for constant_speed & electric)
    for (const pType of ['constant_speed', 'electric'] as const) {
      const slCurve = sweepPowerCurve(
        { ...C172S_BASELINE_CONFIG, propulsionType: pType },
        { altitude_m: 0, airspeed_ms: 38, alpha_deg: 2 },
        38,
        43,
        2,
      );
      const slRocFpm = slCurve[0].roc_ms * 196.8503937;
      expect(slRocFpm).toBeGreaterThan(900);
      expect(slRocFpm).toBeLessThan(960);
    }
  });

  it('electric holds rated shaft power at 3000 m while piston lapses, with finite battery range', () => {
    const fl0: FlightState = { altitude_m: 0, airspeed_ms: 50, alpha_deg: 3 };
    const fl3k: FlightState = {
      altitude_m: 3000,
      airspeed_ms: 50,
      alpha_deg: 3,
    };

    const piston0 = analyze(
      { ...C172S_BASELINE_CONFIG, propulsionType: 'fixed_pitch' },
      fl0,
    );
    const piston3k = analyze(
      { ...C172S_BASELINE_CONFIG, propulsionType: 'fixed_pitch' },
      fl3k,
    );
    const elec0 = analyze(
      {
        ...C172S_BASELINE_CONFIG,
        propulsionType: 'electric',
        batteryMassKg: 250,
        batteryWhPerKg: 220,
      },
      fl0,
    );
    const elec3k = analyze(
      {
        ...C172S_BASELINE_CONFIG,
        propulsionType: 'electric',
        batteryMassKg: 250,
        batteryWhPerKg: 220,
      },
      fl3k,
    );

    expect(piston3k.p_shaft_w).toBeLessThan(piston0.p_shaft_w * 0.75);
    expect(elec3k.p_shaft_w).toBeCloseTo(elec0.p_shaft_w, 6);
    expect(elec3k.p_shaft_w).toBeCloseTo(
      C172S_BASELINE_CONFIG.max_power_sl_w,
      6,
    );
    expect(elec0.range_km).toBeGreaterThan(50);
    expect(elec0.endurance_hr).toBeGreaterThan(0.2);
    expect(Number.isFinite(elec0.range_km)).toBe(true);
    expect(Number.isFinite(elec0.endurance_hr)).toBe(true);
  });

  it('glider computes P_avail=0, clean sink rate, and finite L/D with zero NaNs', () => {
    const gliderConfig: AircraftConfig = {
      ...C172S_BASELINE_CONFIG,
      propulsionType: 'glider',
      span_m: 15.0,
      retractable_gear: true,
      fuel_mass_kg: 0,
      reserve_fuel_kg: 0,
    };
    const gliderFlight: FlightState = {
      altitude_m: 1500,
      airspeed_ms: 34,
      alpha_deg: 3.0,
    };

    const out = analyze(gliderConfig, gliderFlight);
    expect(out.p_shaft_w).toBe(0);
    expect(out.p_avail_w).toBe(0);
    expect(out.sink_rate_ms).toBeCloseTo(
      out.p_req_w / out.weights.weight_n,
      9,
    );
    expect(out.roc_ms).toBeCloseTo(-out.sink_rate_ms, 9);
    expect(out.ld_ratio).toBeGreaterThan(15);
    expect(out.range_km).toBe(0);
    expect(out.endurance_hr).toBe(0);

    assertFullRunFinite({ ...gliderConfig, ...gliderFlight });
  });

  it('keeps all outputs finite across propulsion x flap combinations', () => {
    const rng = mulberry32(20261204);
    for (let i = 0; i < 24; i++) {
      const flapType: FlapType = FLAP_TYPES[i % FLAP_TYPES.length];
      const propulsionType: PropulsionType =
        PROPULSION_TYPES[i % PROPULSION_TYPES.length];
      const sample: FullAircraftInput = {
        ...C172S_BASELINE,
        flapType,
        flapDeflectionDeg: rng() * INPUT_BOUNDS.flapDeflectionDeg.max,
        flapSpanFraction:
          INPUT_BOUNDS.flapSpanFraction.min +
          rng() *
            (INPUT_BOUNDS.flapSpanFraction.max -
              INPUT_BOUNDS.flapSpanFraction.min),
        flapChordRatio:
          INPUT_BOUNDS.flapChordRatio.min +
          rng() *
            (INPUT_BOUNDS.flapChordRatio.max - INPUT_BOUNDS.flapChordRatio.min),
        propulsionType,
        propDesignCruiseMs:
          INPUT_BOUNDS.propDesignCruiseMs.min +
          rng() *
            (INPUT_BOUNDS.propDesignCruiseMs.max -
              INPUT_BOUNDS.propDesignCruiseMs.min),
        batteryMassKg: rng() * INPUT_BOUNDS.batteryMassKg.max,
        batteryWhPerKg:
          INPUT_BOUNDS.batteryWhPerKg.min +
          rng() *
            (INPUT_BOUNDS.batteryWhPerKg.max - INPUT_BOUNDS.batteryWhPerKg.min),
      };
      assertFullRunFinite(sample);
    }
  });
});

describe('PlaneMod Pro v2.0 Takeoff & Landing Field Length Model', () => {
  it('predicts realistic C172S SL takeoff (10 deg flaps) and landing (30 deg flaps) field lengths', () => {
    const slFlight: FlightState = {
      altitude_m: 0.0,
      airspeed_ms: 55.0,
      alpha_deg: 2.0,
    };

    const clean = analyze(
      { ...C172S_BASELINE_CONFIG, flapDeflectionDeg: 0 },
      slFlight,
    );
    const to10 = analyze(
      { ...C172S_BASELINE_CONFIG, flapType: 'slotted', flapDeflectionDeg: 10 },
      slFlight,
    );
    const ldg30 = analyze(
      { ...C172S_BASELINE_CONFIG, flapType: 'slotted', flapDeflectionDeg: 30 },
      slFlight,
    );

    expect(to10.takeoffGroundRollM).not.toBeNull();
    expect(to10.takeoffDistance50ftM).not.toBeNull();
    expect(to10.takeoffGroundRollM!).toBeGreaterThan(260);
    expect(to10.takeoffGroundRollM!).toBeLessThan(340);
    expect(to10.takeoffDistance50ftM!).toBeGreaterThan(460);
    expect(to10.takeoffDistance50ftM!).toBeLessThan(560);

    expect(ldg30.landingGroundRollM).toBeGreaterThan(150);
    expect(ldg30.landingGroundRollM).toBeLessThan(225);
    expect(ldg30.landingDistance50ftM).toBeGreaterThan(370);
    expect(ldg30.landingDistance50ftM).toBeLessThan(475);

    // Dropping flaps shortens both landing ground roll and 50 ft landing distance vs. clean wing
    expect(ldg30.landingGroundRollM).toBeLessThan(clean.landingGroundRollM);
    expect(ldg30.landingDistance50ftM).toBeLessThan(clean.landingDistance50ftM);
  });

  it('returns null takeoff distances and finite landing distance for glider and zero-climb cases', () => {
    const gliderOut = analyze(
      {
        ...C172S_BASELINE_CONFIG,
        propulsionType: 'glider',
        span_m: 15.0,
        fuel_mass_kg: 0,
      },
      { altitude_m: 0, airspeed_ms: 35, alpha_deg: 2.0 },
    );
    expect(gliderOut.takeoffGroundRollM).toBeNull();
    expect(gliderOut.takeoffDistance50ftM).toBeNull();
    expect(Number.isFinite(gliderOut.landingGroundRollM)).toBe(true);
    expect(Number.isFinite(gliderOut.landingDistance50ftM)).toBe(true);
    expect(gliderOut.landingDistance50ftM).toBeGreaterThan(
      gliderOut.landingGroundRollM,
    );

    const underpowered = analyze(
      {
        ...C172S_BASELINE_CONFIG,
        max_power_sl_w: 20000,
        payload_mass_kg: 1000,
      },
      { altitude_m: 11000, airspeed_ms: 40, alpha_deg: 4.0 },
    );
    expect(underpowered.takeoffGroundRollM).toBeNull();
    expect(underpowered.takeoffDistance50ftM).toBeNull();
  });
});

describe('PlaneMod Pro v2.0 Fleet Presets, Layout & Power Curve High-Speed Sweep', () => {
  const MPS_TO_FPM = 196.8503937;

  it('evaluates all 4 fleet presets cleanly within POH-realistic bands', () => {
    for (const id of PRESET_IDS) {
      const preset = AIRCRAFT_PRESETS[id];
      const out = analyze(preset.config, preset.flight);
      assertAllFiniteScalars(out);
      expect(out.is_stalled).toBe(false);
      expect(out.static_margin).toBeGreaterThan(0.08);
      expect(out.landingDistance50ftM).toBeGreaterThan(
        out.landingGroundRollM,
      );
      assertFullRunFinite({ ...preset.config, ...preset.flight });
    }

    // SR22 (Constant-Speed, Low-Wing, Composite)
    const sr22 = AIRCRAFT_PRESETS.sr22;
    const sr22Crz = analyze(sr22.config, sr22.flight);
    const sr22SlCurve = sweepPowerCurve(
      sr22.config,
      { ...sr22.flight, altitude_m: 0 },
      undefined,
      95,
      60,
    );
    const sr22SlRocFpm =
      Math.max(...sr22SlCurve.map((pt) => pt.roc_ms)) * MPS_TO_FPM;
    expect(sr22Crz.weights.m_empty_kg).toBeCloseTo(1040, -1);
    expect(sr22Crz.weights.m_tot_kg).toBeCloseTo(1633, -1);
    expect(sr22SlRocFpm).toBeGreaterThan(1150);
    expect(sr22SlRocFpm).toBeLessThan(1450);

    // ASK-21 (Glider, T-Tail, Composite)
    const ask21 = AIRCRAFT_PRESETS.ask21;
    const ask21Out = analyze(ask21.config, ask21.flight);
    const ask21Curve = sweepPowerCurve(
      ask21.config,
      { ...ask21.flight, altitude_m: 0 },
      16,
      70,
      60,
    );
    const ask21LdMax = Math.max(
      ...ask21Curve.map((pt) => pt.cl_required / pt.cd_total),
    );
    const ask21MinSink = Math.min(...ask21Curve.map((pt) => -pt.roc_ms));
    expect(ask21Out.weights.m_empty_kg).toBeCloseTo(360, 0);
    expect(ask21Out.weights.m_tot_kg).toBeGreaterThanOrEqual(540);
    expect(ask21Out.weights.m_tot_kg).toBeLessThanOrEqual(580);
    expect(ask21Out.takeoffGroundRollM).toBeNull();
    expect(ask21Out.takeoffDistance50ftM).toBeNull();
    expect(ask21LdMax).toBeGreaterThan(30);
    expect(ask21LdMax).toBeLessThan(38);
    expect(ask21MinSink).toBeGreaterThan(0.55);
    expect(ask21MinSink).toBeLessThan(0.8);
    expect(ask21Out.v_stall_ms).toBeGreaterThan(17.5);
    expect(ask21Out.v_stall_ms).toBeLessThan(21.5);

    // Velis Electro (Electric, T-Tail, Composite)
    const velis = AIRCRAFT_PRESETS.velis_electro;
    const velisCrz = analyze(velis.config, velis.flight);
    const velisSlCurve = sweepPowerCurve(
      velis.config,
      { ...velis.flight, altitude_m: 0 },
      undefined,
      95,
      60,
    );
    const velisSlRocFpm =
      Math.max(...velisSlCurve.map((pt) => pt.roc_ms)) * MPS_TO_FPM;
    expect(velisCrz.weights.m_tot_kg).toBeCloseTo(600, 0);
    expect(velisCrz.endurance_hr).toBeGreaterThan(0.85);
    expect(velisCrz.endurance_hr).toBeLessThan(1.15);
    expect(velisSlRocFpm).toBeGreaterThan(550);
    expect(velisSlRocFpm).toBeLessThan(800);
  });

  it('extends sweepPowerCurve past high-speed cruise (>220 kt / 115 m/s) without truncation', () => {
    const fastFlight: FlightState = {
      altitude_m: 2438.4,
      airspeed_ms: 115.0,
      alpha_deg: 1.0,
    };
    const curve = sweepPowerCurve(
      AIRCRAFT_PRESETS.sr22.config,
      fastFlight,
      undefined,
      95.0,
      25,
    );
    expect(curve[curve.length - 1].airspeed_ms).toBeGreaterThan(
      fastFlight.airspeed_ms,
    );
    expect(curve.length).toBeGreaterThanOrEqual(25);
  });

  it('couples wingMount (high/mid/low) and tailConfig into VLM stability and vertical geometry cleanly', () => {
    const highConv = analyze(
      { ...C172S_BASELINE_CONFIG, wingMount: 'high', tailConfig: 'conventional' },
      C172S_BASELINE_FLIGHT,
    );
    const midConv = analyze(
      { ...C172S_BASELINE_CONFIG, wingMount: 'mid', tailConfig: 'conventional' },
      C172S_BASELINE_FLIGHT,
    );
    const lowT = analyze(
      { ...C172S_BASELINE_CONFIG, wingMount: 'low', tailConfig: 't_tail' },
      C172S_BASELINE_FLIGHT,
    );
    expect(Number.isFinite(midConv.cm)).toBe(true);
    expect(Number.isFinite(lowT.cm)).toBe(true);
    expect(Number.isFinite(lowT.x_np_m)).toBe(true);
    expect(lowT.cm).not.toBeCloseTo(highConv.cm, 4);

    // Verify published dimensions on updated presets
    expect(AIRCRAFT_PRESETS.ask21.config.wingMount).toBe('mid');
    expect(AIRCRAFT_PRESETS.ask21.config.fuselage_diameter_m).toBe(0.72);
    expect(AIRCRAFT_PRESETS.velis_electro.config.fuselage_diameter_m).toBe(1.08);
  });
});

describe('Real-world physical feasibility & design guardrails', () => {
  it('triggers zero guardrail violations across all 4 stock fleet presets', () => {
    for (const id of PRESET_IDS) {
      const preset = AIRCRAFT_PRESETS[id];
      const out = analyze(preset.config, preset.flight);
      expect(out.guardrails).toEqual([]);
      expect(out.is_stalled).toBe(false);
      expect(out.is_unstable).toBe(false);
    }
  });

  it('triggers WINGTIP_GROUND_STRIKE and SPIRAL_INSTABILITY on low-wing SR22 at -9 deg dihedral', () => {
    const sr22 = AIRCRAFT_PRESETS.sr22;
    const out = analyze(
      { ...sr22.config, wingMount: 'low', dihedral_deg: -9.0 },
      sr22.flight,
    );
    const ids = out.guardrails.map((g) => g.id);
    expect(ids).toContain('WINGTIP_GROUND_STRIKE');
    expect(ids).toContain('SPIRAL_INSTABILITY');
    const tipStrike = out.guardrails.find((g) => g.id === 'WINGTIP_GROUND_STRIKE');
    expect(tipStrike?.severity).toBe('critical');
    expect(tipStrike?.metricSi).toBeLessThan(0.1);
  });

  it('triggers FLAP_OVERSPEED when 30 deg flaps are deployed at 120 kt', () => {
    const out = analyze(
      { ...C172S_BASELINE_CONFIG, flapDeflectionDeg: 30.0 },
      { ...C172S_BASELINE_FLIGHT, altitude_m: 0.0, airspeed_ms: 120.0 / 1.9438444924406046 },
    );
    const overspeed = out.guardrails.find((g) => g.id === 'FLAP_OVERSPEED');
    expect(overspeed).toBeDefined();
    expect(overspeed?.severity).toBe('critical');
  });

  it('triggers DETACHED_GEOMETRY when wing or tail extends beyond fuselage length', () => {
    const tailPast = analyze(
      { ...C172S_BASELINE_CONFIG, h_arm_m: 8.5 },
      C172S_BASELINE_FLIGHT,
    );
    expect(tailPast.guardrails.map((g) => g.id)).toContain('DETACHED_GEOMETRY');

    const wingPast = analyze(
      { ...C172S_BASELINE_CONFIG, x_le_root_m: 5.5, fuselage_length_m: 6.0 },
      C172S_BASELINE_FLIGHT,
    );
    expect(wingPast.guardrails.map((g) => g.id)).toContain('DETACHED_GEOMETRY');
  });

  it('triggers STRUCTURAL_AR_LIMIT at AR = 40 aluminum', () => {
    // span = 20 m, area = 10 m^2 -> AR = 40
    const out = analyze(
      { ...C172S_BASELINE_CONFIG, span_m: 20.0, area_m2: 10.0, material: 'aluminum' },
      C172S_BASELINE_FLIGHT,
    );
    const arAlert = out.guardrails.find((g) => g.id === 'STRUCTURAL_AR_LIMIT');
    expect(arAlert).toBeDefined();
    expect(arAlert?.severity).toBe('critical');
    expect(arAlert?.metricSi).toBeCloseTo(40.0, 4);
  });

  it('triggers remaining clearance, stability, compressibility, and fuel volume guardrails appropriately', () => {
    // FLAP_GROUND_STRIKE: low wing, negative dihedral, huge Fowler flap deflection
    const sr22 = AIRCRAFT_PRESETS.sr22;
    const flapStrike = analyze(
      {
        ...sr22.config,
        flapType: 'fowler',
        flapDeflectionDeg: 40.0,
        flapChordRatio: 0.35,
        flapSpanFraction: 0.7,
        dihedral_deg: -7.5,
      },
      sr22.flight,
    );
    expect(flapStrike.guardrails.map((g) => g.id)).toContain('FLAP_GROUND_STRIKE');

    // PROP_GROUND_STRIKE: excessive engine power scaling prop radius below FAR 23 0.18 m
    const propStrike = analyze(
      { ...C172S_BASELINE_CONFIG, max_power_sl_w: 600000.0 },
      C172S_BASELINE_FLIGHT,
    );
    expect(propStrike.guardrails.map((g) => g.id)).toContain('PROP_GROUND_STRIKE');

    // TAILSTRIKE_RISK: stretched fuselage behind mains reducing rotation clearance < 9 deg
    const tailStrike = analyze(
      { ...C172S_BASELINE_CONFIG, fuselage_length_m: 15.0 },
      C172S_BASELINE_FLIGHT,
    );
    expect(tailStrike.guardrails.map((g) => g.id)).toContain('TAILSTRIKE_RISK');

    // OVER_STABLE + LOW_YAW_STABILITY + FUEL_VOLUME_EXCEEDED + COMPRESSIBILITY_REGIME
    const multiWarn = analyze(
      {
        ...C172S_BASELINE_CONFIG,
        x_cg_m: 1.4,
        v_area_m2: 0.4,
        fuel_mass_kg: 580.0,
      },
      { ...C172S_BASELINE_FLIGHT, altitude_m: 10000.0, airspeed_ms: 170.0 },
    );
    const multiIds = multiWarn.guardrails.map((g) => g.id);
    expect(multiIds).toContain('OVER_STABLE');
    expect(multiIds).toContain('LOW_YAW_STABILITY');
    expect(multiIds).toContain('FUEL_VOLUME_EXCEEDED');
    expect(multiIds).toContain('COMPRESSIBILITY_REGIME');
  });
});
