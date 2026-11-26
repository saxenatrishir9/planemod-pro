import { describe, expect, it } from 'vitest';
import benchmarkData from '../../benchmark/benchmark_cases.json';
import { analyze, sweepDragPolar, sweepPowerCurve } from './analyze.ts';
import {
  C172S_BASELINE_CONFIG,
  C172S_BASELINE_FLIGHT,
  type AircraftConfig,
  type FlightState,
  type FullAircraftInput,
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

describe('OpenVSP-Lite Physics Engine vs AeroSandbox Benchmark', () => {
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
    // Warm up JIT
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
