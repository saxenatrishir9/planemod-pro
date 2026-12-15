import { describe, expect, it } from 'vitest';
import { computePropellerDisplayState } from '../scene/propellerModel.ts';
import { computeKpiDeltas } from '../ui/kpiDelta.ts';
import { decodeDesignFromQuery, encodeDesignToQuery } from '../ui/urlState.ts';
import { analyze } from './analyze.ts';
import { propPowerAvailable, RHO0 } from './empirical.ts';
import { AIRCRAFT_PRESETS } from './presets.ts';
import {
  C172S_BASELINE_CONFIG,
  C172S_BASELINE_FLIGHT,
  FLAP_TYPES,
  INPUT_BOUNDS,
  PRESET_IDS,
  type AircraftConfig,
  type NumericInputKey,
  type SolverOutput,
} from './types.ts';

function assertAllFinite(value: unknown, path = 'root'): void {
  if (typeof value === 'number') {
    expect(Number.isFinite(value), `Non-finite number at ${path}: ${value}`).toBe(
      true,
    );
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, idx) => assertAllFinite(item, `${path}[${idx}]`));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      assertAllFinite(v, `${path}.${k}`);
    }
  }
}

describe('Gate 3 — Physics Fallacy, Monotonicity & Edge-Case Fuzz Audit', () => {
  describe('1. Flap deflection monotonicity (0 -> 15 -> 30 deg across Plain/Slotted/Fowler)', () => {
    for (const presetId of PRESET_IDS) {
      const base = AIRCRAFT_PRESETS[presetId];
      for (const flapType of FLAP_TYPES) {
        it(`${presetId} (${flapType}): strictly raises CL_max, lowers V_S0, raises CD0, shortens ground roll`, () => {
          const out0 = analyze(
            { ...base.config, flapType, flapDeflectionDeg: 0 },
            base.flight,
          );
          const out15 = analyze(
            { ...base.config, flapType, flapDeflectionDeg: 15 },
            base.flight,
          );
          const out30 = analyze(
            { ...base.config, flapType, flapDeflectionDeg: 30 },
            base.flight,
          );

          expect(out15.cl_max_3d).toBeGreaterThan(out0.cl_max_3d);
          expect(out30.cl_max_3d).toBeGreaterThan(out15.cl_max_3d);

          expect(out15.v_stall_ms).toBeLessThan(out0.v_stall_ms);
          expect(out30.v_stall_ms).toBeLessThan(out15.v_stall_ms);

          expect(out15.cd0).toBeGreaterThan(out0.cd0);
          expect(out30.cd0).toBeGreaterThan(out15.cd0);

          expect(out15.landingGroundRollM).toBeLessThan(out0.landingGroundRollM);
          expect(out30.landingGroundRollM).toBeLessThan(out15.landingGroundRollM);

          if (base.config.propulsionType !== 'glider') {
            expect(out0.takeoffGroundRollM).not.toBeNull();
            expect(out15.takeoffGroundRollM).not.toBeNull();
            expect(out30.takeoffGroundRollM).not.toBeNull();
            expect(out15.takeoffGroundRollM!).toBeLessThan(
              out0.takeoffGroundRollM!,
            );
            expect(out30.takeoffGroundRollM!).toBeLessThan(
              out15.takeoffGroundRollM!,
            );
          }
        });
      }
    }
  });

  describe('2. Altitude lapse monotonicity (0 m Sea Level -> 3,000 m)', () => {
    for (const presetId of PRESET_IDS) {
      it(`${presetId}: drops rho, raises TAS stall, lapses piston power/RoC, lengthens takeoff roll`, () => {
        const base = AIRCRAFT_PRESETS[presetId];
        const outSl = analyze(base.config, { ...base.flight, altitude_m: 0 });
        const out3k = analyze(base.config, { ...base.flight, altitude_m: 3000 });

        assertAllFinite(outSl, `${presetId}@0m`);
        assertAllFinite(out3k, `${presetId}@3000m`);

        expect(outSl.atmosphere.rho).toBeCloseTo(RHO0, 4);
        expect(out3k.atmosphere.rho).toBeLessThan(outSl.atmosphere.rho);
        expect(out3k.v_stall_ms).toBeGreaterThan(outSl.v_stall_ms);

        if (
          base.config.propulsionType === 'fixed_pitch' ||
          base.config.propulsionType === 'constant_speed'
        ) {
          expect(out3k.p_avail_w).toBeLessThan(outSl.p_avail_w);
          expect(out3k.roc_ms).toBeLessThan(outSl.roc_ms);
        }

        if (base.config.propulsionType === 'electric') {
          expect(out3k.p_shaft_w).toBeCloseTo(outSl.p_shaft_w, 6);
        }

        if (base.config.propulsionType !== 'glider') {
          expect(out3k.takeoffGroundRollM!).toBeGreaterThan(
            outSl.takeoffGroundRollM!,
          );
        }
      });
    }
  });

  describe('3. Propulsion architecture integrity (Glider, Electric, Constant-Speed vs Fixed-Pitch)', () => {
    it('Glider (ask21): zero thrust/power, positive sink rate, null powered takeoff, zero range', () => {
      const ask = AIRCRAFT_PRESETS.ask21;
      const out = analyze(ask.config, ask.flight);
      expect(out.p_shaft_w).toBe(0);
      expect(out.p_avail_w).toBe(0);
      expect(out.sink_rate_ms).toBeGreaterThan(0);
      expect(out.roc_ms).toBeLessThan(0);
      expect(out.takeoffGroundRollM).toBeNull();
      expect(out.takeoffDistance50ftM).toBeNull();
      expect(out.range_km).toBe(0);
      expect(out.endurance_hr).toBe(0);
      assertAllFinite(out, 'ask21');
    });

    it('Electric (velis_electro): constant battery mass ignores fuel_mass_kg', () => {
      const velis = AIRCRAFT_PRESETS.velis_electro;
      const out0 = analyze({ ...velis.config, fuel_mass_kg: 0 }, velis.flight);
      const out200 = analyze(
        { ...velis.config, fuel_mass_kg: 200 },
        velis.flight,
      );
      expect(out200.weights.m_tot_kg).toBeCloseTo(out0.weights.m_tot_kg, 8);
      expect(out200.range_km).toBeCloseTo(out0.range_km, 8);
    });

    it('Constant-Speed yields higher low-speed efficiency than Fixed-Pitch and monotonic beta_0.75(V)', () => {
      const vLow = 25.0;
      const vDes = 63.0;
      const pMax = 134226.0;
      const eta = 0.8;

      const cs = propPowerAvailable(pMax, eta, RHO0, vLow, 'constant_speed', vDes);
      const fp = propPowerAvailable(pMax, eta, RHO0, vLow, 'fixed_pitch', vDes);
      expect(cs.p_avail_w).toBeGreaterThan(fp.p_avail_w);
      expect(cs.p_shaft_w).toBeGreaterThan(fp.p_shaft_w);

      const sr22 = AIRCRAFT_PRESETS.sr22;
      const speeds = [25, 45, 70, 95, 120];
      const betas = speeds.map(
        (v) =>
          computePropellerDisplayState(
            sr22.config,
            { ...sr22.flight, airspeed_ms: v },
            'flight',
          ).beta75Deg,
      );
      for (let i = 1; i < betas.length; i++) {
        expect(betas[i]).toBeGreaterThan(betas[i - 1]);
      }
    });
  });

  describe('4. Landing gear drag reduction across presets', () => {
    for (const presetId of PRESET_IDS) {
      it(`${presetId}: retractable_gear=true strictly reduces CD0 and raises cruise L/D`, () => {
        const base = AIRCRAFT_PRESETS[presetId];
        const outFixed = analyze(
          { ...base.config, retractable_gear: false },
          base.flight,
        );
        const outRetract = analyze(
          { ...base.config, retractable_gear: true },
          base.flight,
        );

        expect(outRetract.cd0).toBeLessThan(outFixed.cd0);
        expect(outRetract.ld_ratio).toBeGreaterThan(outFixed.ld_ratio);
      });
    }
  });

  describe('5. Extreme corner fuzzing across all 4 presets (zero NaN / Infinity / exceptions)', () => {
    const fuzzKeys: NumericInputKey[] = [
      'span_m',
      'area_m2',
      'taper_ratio',
      'sweep_qc_deg',
      'dihedral_deg',
      'altitude_m',
      'airspeed_ms',
      'flapDeflectionDeg',
      'fuselage_length_m',
    ];

    for (const presetId of PRESET_IDS) {
      it(`${presetId}: min/max INPUT_BOUNDS fuzzing produces finite solver & Ghost outputs`, () => {
        const base = AIRCRAFT_PRESETS[presetId];
        const baseOut = analyze(base.config, base.flight);

        for (const key of fuzzKeys) {
          const bound = INPUT_BOUNDS[key];
          for (const extremeVal of [bound.min, bound.max]) {
            const cfg: AircraftConfig = { ...base.config };
            const flt = { ...base.flight };
            if (key === 'altitude_m' || key === 'airspeed_ms') {
              flt[key] = extremeVal;
            } else {
              (cfg as unknown as Record<string, number>)[key] = extremeVal;
            }
            const out: SolverOutput = analyze(cfg, flt);
            assertAllFinite(out, `${presetId}.${key}=${extremeVal}`);

            for (const unit of ['si', 'imperial'] as const) {
              const deltas = computeKpiDeltas(
                cfg,
                out,
                base.config,
                baseOut,
                unit,
              );
              for (const badge of Object.values(deltas)) {
                if (badge) {
                  expect(badge.text).not.toContain('NaN');
                  expect(badge.text).not.toContain('Infinity');
                }
              }
            }
          }
        }
      });
    }
  });

  describe('6. M3 Physical Feasibility Guardrails', () => {
    it('all 4 baseline presets are strictly NOMINAL (0 guardrails, unstalled, stable)', () => {
      for (const presetId of PRESET_IDS) {
        const base = AIRCRAFT_PRESETS[presetId];
        const out = analyze(base.config, base.flight);
        expect(out.guardrails, `${presetId} had guardrails`).toEqual([]);
        expect(out.is_stalled).toBe(false);
        expect(out.is_unstable).toBe(false);
        if (base.config.propulsionType !== 'glider') {
          expect(out.roc_ms).toBeGreaterThanOrEqual(0);
        }
      }
    });

    it('extreme physical violations trigger exact guardrails and break NOMINAL', () => {
      const c172 = AIRCRAFT_PRESETS.c172s;
      const sr22 = AIRCRAFT_PRESETS.sr22;

      // Low-wing -9 deg wingtip ground strike + spiral instability
      const wingtipOut = analyze(
        { ...sr22.config, dihedral_deg: -9.0 },
        sr22.flight,
      );
      expect(wingtipOut.guardrails.map((g) => g.id)).toContain(
        'WINGTIP_GROUND_STRIKE',
      );
      expect(wingtipOut.guardrails.map((g) => g.id)).toContain(
        'SPIRAL_INSTABILITY',
      );

      // 30 deg flaps at 120 kt (61.73 m/s) V_FE overspeed
      const vfeOut = analyze(
        { ...c172.config, flapDeflectionDeg: 30.0 },
        { ...c172.flight, altitude_m: 0, airspeed_ms: 61.73 },
      );
      expect(vfeOut.guardrails.map((g) => g.id)).toContain('FLAP_OVERSPEED');

      // FAR 23 prop ground clearance (< 0.18 m)
      const velis = AIRCRAFT_PRESETS.velis_electro;
      const propOut = analyze(
        { ...velis.config, max_power_sl_w: 600000.0 },
        velis.flight,
      );
      expect(propOut.guardrails.map((g) => g.id)).toContain('PROP_GROUND_STRIKE');

      // Detached wing/tail geometry
      const detachedOut = analyze(
        { ...c172.config, fuselage_length_m: 4.0 },
        c172.flight,
      );
      expect(detachedOut.guardrails.map((g) => g.id)).toContain(
        'DETACHED_GEOMETRY',
      );

      // Aluminum AR > 20 structural limit
      const arOut = analyze(
        { ...c172.config, span_m: 20.0, area_m2: 10.0 },
        c172.flight,
      );
      expect(arOut.guardrails.map((g) => g.id)).toContain('STRUCTURAL_AR_LIMIT');

      // Low V_v yaw stability
      const vvOut = analyze(
        { ...c172.config, v_area_m2: 0.3, h_arm_m: 1.5, span_m: 15.0, area_m2: 20.0 },
        c172.flight,
      );
      expect(vvOut.guardrails.map((g) => g.id)).toContain('LOW_YAW_STABILITY');

      // Over-stable SM > 35%
      const smOut = analyze(
        { ...c172.config, x_cg_m: 0.5, h_arm_m: 7.0 },
        c172.flight,
      );
      expect(smOut.guardrails.map((g) => g.id)).toContain('OVER_STABLE');

      // Tailstrike risk (< 9 deg rotation clearance on elongated fuselage)
      const tailstrikeOut = analyze(
        { ...c172.config, fuselage_length_m: 16.0 },
        c172.flight,
      );
      expect(tailstrikeOut.guardrails.map((g) => g.id)).toContain(
        'TAILSTRIKE_RISK',
      );
    });
  });

  describe('Gate 5 — URL ?cfg= Backward Compatibility & Fleet Round-Trip', () => {
    it('decodes legacy v1.0.1 ?cfg= token (without v2 fields) to exact C172S baseline defaults', () => {
      const legacyV101 = {
        c: {
          span_m: 11.0,
          area_m2: 16.17,
        },
        f: {
          altitude_m: 2438.4,
        },
      };
      const token = btoa(JSON.stringify(legacyV101))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '');
      const decoded = decodeDesignFromQuery(`?cfg=${token}`);
      expect(decoded.isRestored).toBe(true);
      expect(decoded.config).toEqual(C172S_BASELINE_CONFIG);
      expect(decoded.flight).toEqual(C172S_BASELINE_FLIGHT);
      expect(decoded.unitSystem).toBe('si');
    });

    it('round-trips v2 URLs accurately for SR22, ASK-21, and Velis Electro', () => {
      for (const presetId of ['sr22', 'ask21', 'velis_electro'] as const) {
        const base = AIRCRAFT_PRESETS[presetId];
        const modifiedCfg: AircraftConfig = {
          ...base.config,
          span_m: base.config.span_m + 0.5,
          flapDeflectionDeg: 15,
        };
        const modifiedFlight = {
          ...base.flight,
          altitude_m: 0,
          airspeed_ms: base.flight.airspeed_ms - 5.0,
        };
        const token = encodeDesignToQuery(modifiedCfg, modifiedFlight, 'imperial');
        const decoded = decodeDesignFromQuery(`?cfg=${token}`);
        expect(decoded.isRestored).toBe(true);
        expect(decoded.unitSystem).toBe('imperial');
        expect(decoded.config).toEqual(modifiedCfg);
        expect(decoded.flight).toEqual(modifiedFlight);
      }
    });
  });
});
