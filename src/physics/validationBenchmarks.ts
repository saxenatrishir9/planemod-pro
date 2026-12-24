/**
 * Published POH / AFM / TCDS validation benchmarks and live solver evaluator.
 * Pure TypeScript, zero React/DOM dependencies, strict SI units internally.
 */

import { analyze, sweepPowerCurve } from './analyze.ts';
import { getAircraftPreset } from './presets.ts';
import type { AircraftConfig, FlightState, PresetId } from './types.ts';

export type ValidationMetricId =
  | 'vs1'
  | 'vs0'
  | 'roc_max'
  | 'takeoff_50ft'
  | 'landing_50ft'
  | 'best_ld'
  | 'min_sink';

export type ValidationQuantityKind = 'airspeed' | 'roc' | 'length' | 'ratio';

export type ValidationErrorTier = 'good' | 'fair' | 'high';

export interface ValidationBenchmarkItem {
  id: string;
  metricId: ValidationMetricId;
  label: string;
  testCondition: string;
  referenceValueSI: number;
  unit: string;
  referenceDisplayNote: string;
  quantityKind: ValidationQuantityKind;
  source: string;
  engineeringNote?: string;
  configOverrides?: Partial<AircraftConfig>;
  flightOverrides?: Partial<FlightState>;
}

export interface PresetValidationGroup {
  presetId: PresetId;
  title: string;
  subtitle: string;
  referenceBasis: string;
  benchmarks: ValidationBenchmarkItem[];
}

export interface AeroSandboxBenchmarkMeta {
  title: string;
  source: string;
  nominalAgreementPct: number;
  summary: string;
  note: string;
}

export interface KnownLimitationItem {
  id: string;
  title: string;
  detail: string;
}

export interface ValidationEvaluationRow {
  item: ValidationBenchmarkItem;
  liveValueSI: number;
  liveSpeedMs?: number;
  signedErrorPct: number;
  absErrorPct: number;
  tier: ValidationErrorTier;
}

export interface ValidationPresetEvaluation {
  group: PresetValidationGroup;
  rows: ValidationEvaluationRow[];
  evaluatedMassKg: number;
  within5Count: number;
  within12Count: number;
}

export interface ValidationSummary {
  totalChecks: number;
  within5Count: number;
  within12Count: number;
  highErrorCount: number;
  within5Pct: number;
  within12Pct: number;
  meanAbsErrorPct: number;
}

export interface ValidationReport {
  presets: ValidationPresetEvaluation[];
  summary: ValidationSummary;
}

export const AEROSANDBOX_BENCHMARK_INFO: AeroSandboxBenchmarkMeta = {
  title: 'MIT AeroSandbox VLM Solver Verification',
  source: 'benchmark/benchmark_cases.json · AeroSandbox (Sharpe, MIT)',
  nominalAgreementPct: 0.4,
  summary:
    'The custom client-side TypeScript horseshoe VLM reproduces MIT AeroSandbox across 6 locked C172S geometry and flight-regime cases with ~0.4% average aerodynamic agreement (CL, CDi, L/D).',
  note: 'Verified automatically in Vitest against locked reference fixtures — zero runtime Python dependency.',
};

export const KNOWN_LIMITATIONS: readonly KnownLimitationItem[] = [
  {
    id: 'incompressible_potential_flow',
    title: 'Steady Incompressible Potential Flow',
    detail:
      'The horseshoe VLM neglects viscosity, unsteady vortex shedding, and boundary-layer displacement effects; parasite drag is coupled separately via Raymer empirical buildup.',
  },
  {
    id: 'no_transonic_drag_rise',
    title: 'No Transonic Wave Drag Rise',
    detail:
      'Valid for low-subsonic general aviation speeds (M < 0.50). Compressibility corrections are limited to Prandtl-Glauert / Raymer low-Mach form factor clamps.',
  },
  {
    id: 'no_post_stall_separation',
    title: 'No Post-Stall Flow Separation',
    detail:
      'Lift remains linear in angle of attack beyond the stall flag (max c_l(y) > c_l,max). Deep-stall, spin, and post-stall buffet dynamics are not modeled.',
  },
  {
    id: 'no_prop_wash',
    title: 'No Propeller Slipstream / Prop-Wash Interference',
    detail:
      'Accelerated helical slipstream over the fuselage, wing root, and horizontal tail is omitted; real aircraft experience slightly higher takeoff lift, tail effectiveness, and trim shifts at full power.',
  },
];

export const VALIDATION_BENCHMARKS: readonly PresetValidationGroup[] = [
  {
    presetId: 'c172s',
    title: 'Cessna 172S Skyhawk',
    subtitle: '2,550 lb (1,157 kg) · 180 hp Lycoming IO-360 · Fixed-Pitch',
    referenceBasis: 'C172S POH (ISA Sea Level, Zero Wind, Dry Paved Runway)',
    benchmarks: [
      {
        id: 'c172s_vs1',
        metricId: 'vs1',
        label: 'V_S1 (Clean Stall)',
        testCondition: 'Flaps 0° · SL ISA',
        referenceValueSI: 27.3,
        unit: 'm/s',
        referenceDisplayNote: '53 KCAS',
        quantityKind: 'airspeed',
        source: 'C172S POH Sec. 5 (2,550 lb)',
        engineeringNote:
          'Direct NACA 2412 match; slight delta from 0.9·c_l,max 3D knock-down vs. POH calibrated airspeed position error.',
        configOverrides: { flapDeflectionDeg: 0 },
        flightOverrides: { altitude_m: 0 },
      },
      {
        id: 'c172s_vs0',
        metricId: 'vs0',
        label: 'V_S0 (Landing Stall)',
        testCondition: 'Flaps 30° · SL ISA',
        referenceValueSI: 24.7,
        unit: 'm/s',
        referenceDisplayNote: '48 KCAS',
        quantityKind: 'airspeed',
        source: 'C172S POH Sec. 5 (2,550 lb)',
        engineeringNote:
          'Slotted-flap ΔC_L,max model uses empirical Raymer/DATCOM saturation above 25° deflection.',
        configOverrides: { flapDeflectionDeg: 30 },
        flightOverrides: { altitude_m: 0 },
      },
      {
        id: 'c172s_roc_max',
        metricId: 'roc_max',
        label: 'ROC_max (Sea Level)',
        testCondition: 'Flaps 0° · SL ISA',
        referenceValueSI: 3.71,
        unit: 'm/s',
        referenceDisplayNote: '730 fpm',
        quantityKind: 'roc',
        source: 'C172S POH Sec. 5 (2,550 lb)',
        engineeringNote:
          'Peak of level-flight power curve using fixed-pitch RPM/advance-ratio derate.',
        configOverrides: { flapDeflectionDeg: 0 },
        flightOverrides: { altitude_m: 0 },
      },
      {
        id: 'c172s_to50',
        metricId: 'takeoff_50ft',
        label: 'Takeoff Distance (50 ft)',
        testCondition: 'Flaps 10° · SL ISA',
        referenceValueSI: 497,
        unit: 'm',
        referenceDisplayNote: '1,630 ft',
        quantityKind: 'length',
        source: 'C172S POH Sec. 5 (Dry Paved, 0 Wind)',
        engineeringNote:
          'Assumes μ_r = 0.04 rolling resistance, 1.5 s rotation allowance, and no prop-wash lift boost.',
        configOverrides: { flapDeflectionDeg: 10 },
        flightOverrides: { altitude_m: 0 },
      },
      {
        id: 'c172s_ldg50',
        metricId: 'landing_50ft',
        label: 'Landing Distance (50 ft)',
        testCondition: 'Flaps 30° · SL ISA',
        referenceValueSI: 407,
        unit: 'm',
        referenceDisplayNote: '1,335 ft',
        quantityKind: 'length',
        source: 'C172S POH Sec. 5 (Dry Paved, 0 Wind)',
        engineeringNote:
          'Solver models a conservative 2.0 s touchdown free roll and μ_b = 0.40 dry braking vs. POH short-field maximum braking.',
        configOverrides: { flapDeflectionDeg: 30 },
        flightOverrides: { altitude_m: 0 },
      },
    ],
  },
  {
    presetId: 'sr22',
    title: 'Cirrus SR22 (G6)',
    subtitle: '3,600 lb (1,633 kg) · 310 hp Continental IO-550 · Constant-Speed',
    referenceBasis: 'SR22 POH / AirMart Spec (ISA Sea Level, Dry Paved Runway)',
    benchmarks: [
      {
        id: 'sr22_vs0',
        metricId: 'vs0',
        label: 'V_S0 (Landing Stall)',
        testCondition: 'Flaps 32° (100%) · SL ISA',
        referenceValueSI: 30.9,
        unit: 'm/s',
        referenceDisplayNote: '60 KCAS',
        quantityKind: 'airspeed',
        source: 'SR22 POH / AirMart Spec',
        engineeringNote:
          'Proprietary John Roncz airfoil modeled via NACA 2412 camber proxy with calibrated c_l,max = 1.62.',
        configOverrides: { flapDeflectionDeg: 32 },
        flightOverrides: { altitude_m: 0 },
      },
      {
        id: 'sr22_roc_max',
        metricId: 'roc_max',
        label: 'ROC_max (Sea Level)',
        testCondition: 'Flaps 0° · SL ISA',
        referenceValueSI: 6.45,
        unit: 'm/s',
        referenceDisplayNote: '1,270 fpm',
        quantityKind: 'roc',
        source: 'SR22 POH / AirMart Spec',
        engineeringNote:
          'Constant-speed governor retains high low-speed prop efficiency vs. fixed-pitch trainers.',
        configOverrides: { flapDeflectionDeg: 0 },
        flightOverrides: { altitude_m: 0 },
      },
      {
        id: 'sr22_to50',
        metricId: 'takeoff_50ft',
        label: 'Takeoff Distance (50 ft)',
        testCondition: 'Flaps 16° (50%) · SL ISA',
        referenceValueSI: 569,
        unit: 'm',
        referenceDisplayNote: '1,868 ft',
        quantityKind: 'length',
        source: 'SR22 POH / AirMart Spec (Dry Paved)',
        engineeringNote:
          'Zero-wind dry paved ground roll + circular transition arc to 15.24 m (50 ft) obstacle.',
        configOverrides: { flapDeflectionDeg: 16 },
        flightOverrides: { altitude_m: 0 },
      },
      {
        id: 'sr22_ldg50',
        metricId: 'landing_50ft',
        label: 'Landing Distance (50 ft)',
        testCondition: 'Flaps 32° (100%) · SL ISA',
        referenceValueSI: 709,
        unit: 'm',
        referenceDisplayNote: '2,325 ft',
        quantityKind: 'length',
        source: 'SR22 POH / AirMart Spec (Dry Paved)',
        engineeringNote:
          'Published SR22 POH landing distance includes conservative flare/speed margins; solver uses ideal 1.15·V_S0 touchdown and μ_b = 0.40.',
        configOverrides: { flapDeflectionDeg: 32 },
        flightOverrides: { altitude_m: 0 },
      },
    ],
  },
  {
    presetId: 'ask21',
    title: 'Schleicher ASK-21',
    subtitle: '600 kg Dual Max · Fiberglass Training Sailplane · T-Tail',
    referenceBasis: 'ASK-21 Flight Manual (600 kg Dual, ISA Sea Level)',
    benchmarks: [
      {
        id: 'ask21_vs1',
        metricId: 'vs1',
        label: 'V_S1 (Clean Stall)',
        testCondition: 'Flaps 0° · 600 kg · SL ISA',
        referenceValueSI: 20.6,
        unit: 'm/s',
        referenceDisplayNote: '74 km/h',
        quantityKind: 'airspeed',
        source: 'ASK-21 Flight Manual (600 kg dual)',
        engineeringNote:
          'Evaluated at 600 kg dual AFM mass (default cockpit preset loads 550 kg light dual). NACA 4412 proxies Wortmann FX S02-196 / FX 60-126.',
        configOverrides: { flapDeflectionDeg: 0, payload_mass_kg: 232.3 },
        flightOverrides: { altitude_m: 0 },
      },
      {
        id: 'ask21_best_ld',
        metricId: 'best_ld',
        label: 'Best L/D (Glide Ratio)',
        testCondition: 'Flaps 0° · 600 kg · SL ISA',
        referenceValueSI: 34.0,
        unit: 'L/D',
        referenceDisplayNote: 'at 25.0 m/s (90 km/h)',
        quantityKind: 'ratio',
        source: 'ASK-21 Flight Manual (600 kg dual)',
        engineeringNote:
          'Blended Wortmann laminar airfoil + canopy/wing-root junction drag slightly lowers real L/D vs. idealized NACA 4412 + composite k_lam.',
        configOverrides: { flapDeflectionDeg: 0, payload_mass_kg: 232.3 },
        flightOverrides: { altitude_m: 0 },
      },
      {
        id: 'ask21_min_sink',
        metricId: 'min_sink',
        label: 'Min Sink Rate',
        testCondition: 'Flaps 0° · 600 kg · SL ISA',
        referenceValueSI: 0.64,
        unit: 'm/s',
        referenceDisplayNote: '126 fpm',
        quantityKind: 'roc',
        source: 'ASK-21 Flight Manual (600 kg dual)',
        engineeringNote:
          'Evaluated at power-curve minimum sink speed under steady incompressible potential flow with fixed parabolic k_induced.',
        configOverrides: { flapDeflectionDeg: 0, payload_mass_kg: 232.3 },
        flightOverrides: { altitude_m: 0 },
      },
    ],
  },
  {
    presetId: 'velis_electro',
    title: 'Pipistrel Velis Electro',
    subtitle: '600 kg MTOW · 57.6 kW Electric Trainer · T-Tail',
    referenceBasis: 'EASA.A.573 TCDS (600 kg, ISA Sea Level, Asphalt)',
    benchmarks: [
      {
        id: 'velis_vs1',
        metricId: 'vs1',
        label: 'V_S1 (Clean Stall)',
        testCondition: 'Flaps 0° · SL ISA',
        referenceValueSI: 26.2,
        unit: 'm/s',
        referenceDisplayNote: '51 kt',
        quantityKind: 'airspeed',
        source: 'EASA.A.573 TCDS (600 kg)',
        engineeringNote:
          'Proprietary IMD 029-b flaperon section proxied with NACA 4412 camber.',
        configOverrides: { flapDeflectionDeg: 0 },
        flightOverrides: { altitude_m: 0 },
      },
      {
        id: 'velis_vs0',
        metricId: 'vs0',
        label: 'V_S0 (Landing Stall)',
        testCondition: 'Flaps 25° · SL ISA',
        referenceValueSI: 23.1,
        unit: 'm/s',
        referenceDisplayNote: '45 kt',
        quantityKind: 'airspeed',
        source: 'EASA.A.573 TCDS (600 kg)',
        engineeringNote:
          'Evaluated at 25° landing flap deflection per Pipistrel TCDS envelope.',
        configOverrides: { flapDeflectionDeg: 25 },
        flightOverrides: { altitude_m: 0 },
      },
      {
        id: 'velis_roc_max',
        metricId: 'roc_max',
        label: 'ROC_max (Sea Level)',
        testCondition: 'Flaps 0° · SL ISA',
        referenceValueSI: 3.29,
        unit: 'm/s',
        referenceDisplayNote: '647 fpm',
        quantityKind: 'roc',
        source: 'EASA.A.573 TCDS (600 kg)',
        engineeringNote:
          'Lower real C_D0 drag penalties and motor/cooling thermal derating are not captured; idealized low-drag polar increases excess power.',
        configOverrides: { flapDeflectionDeg: 0 },
        flightOverrides: { altitude_m: 0 },
      },
      {
        id: 'velis_to50',
        metricId: 'takeoff_50ft',
        label: 'Takeoff Distance (50 ft)',
        testCondition: 'Flaps 15° · SL ISA',
        referenceValueSI: 448,
        unit: 'm',
        referenceDisplayNote: '1,470 ft asphalt',
        quantityKind: 'length',
        source: 'EASA.A.573 TCDS (Asphalt, 0 Wind)',
        engineeringNote:
          'Electric propulsion holds full rated shaft power at altitude; dry paved μ_r = 0.04 zero-wind assumption.',
        configOverrides: { flapDeflectionDeg: 15 },
        flightOverrides: { altitude_m: 0 },
      },
      {
        id: 'velis_best_ld',
        metricId: 'best_ld',
        label: 'Best L/D (Glide Ratio)',
        testCondition: 'Flaps 0° · SL ISA',
        referenceValueSI: 15.0,
        unit: 'L/D',
        referenceDisplayNote: 'prop feathered/stopped',
        quantityKind: 'ratio',
        source: 'EASA.A.573 TCDS (600 kg)',
        engineeringNote:
          'Large expected delta: solver omits windmilling/stopped propeller drag and real IMD 029-b + cooling inlet/gear-fairing interference drag.',
        configOverrides: { flapDeflectionDeg: 0 },
        flightOverrides: { altitude_m: 0 },
      },
    ],
  },
];

export function classifyErrorTier(absErrorPct: number): ValidationErrorTier {
  if (absErrorPct <= 5.0) return 'good';
  if (absErrorPct <= 12.0) return 'fair';
  return 'high';
}

/**
 * Evaluate all POH / AFM / TCDS validation benchmarks dynamically using the live solver.
 */
export function evaluateValidationBenchmarks(): ValidationReport {
  const presets: ValidationPresetEvaluation[] = [];
  let totalChecks = 0;
  let within5Count = 0;
  let within12Count = 0;
  let highErrorCount = 0;
  let absErrorSum = 0;

  for (const group of VALIDATION_BENCHMARKS) {
    const preset = getAircraftPreset(group.presetId);
    const rows: ValidationEvaluationRow[] = [];
    let groupWithin5 = 0;
    let groupWithin12 = 0;
    let evaluatedMassKg = 0;

    // Cache analyze() and sweepPowerCurve() per unique config/flight override signature
    const analyzeCache = new Map<string, ReturnType<typeof analyze>>();
    const sweepCache = new Map<string, ReturnType<typeof sweepPowerCurve>>();

    const getAnalysis = (cfg: AircraftConfig, flt: FlightState, key: string) => {
      const hit = analyzeCache.get(key);
      if (hit) return hit;
      const computed = analyze(cfg, flt);
      analyzeCache.set(key, computed);
      return computed;
    };

    const getPowerSweep = (cfg: AircraftConfig, flt: FlightState, key: string) => {
      const hit = sweepCache.get(key);
      if (hit) return hit;
      const vMax = cfg.propulsionType === 'glider' ? 55.0 : 110.0;
      const steps = cfg.propulsionType === 'glider' ? 120 : 100;
      const computed = sweepPowerCurve(cfg, flt, undefined, vMax, steps);
      sweepCache.set(key, computed);
      return computed;
    };

    for (const item of group.benchmarks) {
      const cfg: AircraftConfig = {
        ...preset.config,
        ...item.configOverrides,
      };
      const flt: FlightState = {
        ...preset.flight,
        ...item.flightOverrides,
      };
      const cacheKey = JSON.stringify({
        c: item.configOverrides ?? null,
        f: item.flightOverrides ?? null,
      });

      const out = getAnalysis(cfg, flt, cacheKey);
      if (evaluatedMassKg === 0) {
        evaluatedMassKg = out.weights.m_tot_kg;
      }

      let liveValueSI = Number.NaN;
      let liveSpeedMs: number | undefined;

      switch (item.metricId) {
        case 'vs1':
        case 'vs0':
          liveValueSI = out.v_stall_ms;
          break;
        case 'takeoff_50ft':
          liveValueSI = out.takeoffDistance50ftM ?? Number.NaN;
          break;
        case 'landing_50ft':
          liveValueSI = out.landingDistance50ftM;
          break;
        case 'roc_max': {
          const pts = getPowerSweep(cfg, flt, cacheKey);
          const candidates = pts.filter((pt) => !pt.is_stalled);
          const pool = candidates.length > 0 ? candidates : pts;
          const best = pool.reduce((a, b) => (b.roc_ms > a.roc_ms ? b : a));
          liveValueSI = best.roc_ms;
          liveSpeedMs = best.airspeed_ms;
          break;
        }
        case 'best_ld': {
          const pts = getPowerSweep(cfg, flt, cacheKey);
          const candidates = pts.filter((pt) => !pt.is_stalled && pt.cd_total > 0);
          const pool = candidates.length > 0 ? candidates : pts;
          const best = pool.reduce((a, b) =>
            b.cl_required / b.cd_total > a.cl_required / a.cd_total ? b : a,
          );
          liveValueSI = best.cd_total > 0 ? best.cl_required / best.cd_total : 0;
          liveSpeedMs = best.airspeed_ms;
          break;
        }
        case 'min_sink': {
          const pts = getPowerSweep(cfg, flt, cacheKey);
          const candidates = pts.filter((pt) => !pt.is_stalled);
          const pool = candidates.length > 0 ? candidates : pts;
          const weightN = out.weights.weight_n;
          const best = pool.reduce((a, b) =>
            b.p_req_w / weightN < a.p_req_w / weightN ? b : a,
          );
          liveValueSI = best.p_req_w / weightN;
          liveSpeedMs = best.airspeed_ms;
          break;
        }
      }

      const signedErrorPct =
        ((liveValueSI - item.referenceValueSI) /
          Math.max(Math.abs(item.referenceValueSI), 1e-9)) *
        100.0;
      const absErrorPct = Math.abs(signedErrorPct);
      const tier = classifyErrorTier(absErrorPct);

      rows.push({
        item,
        liveValueSI,
        liveSpeedMs,
        signedErrorPct,
        absErrorPct,
        tier,
      });

      totalChecks += 1;
      absErrorSum += absErrorPct;
      if (absErrorPct <= 5.0) {
        within5Count += 1;
        within12Count += 1;
        groupWithin5 += 1;
        groupWithin12 += 1;
      } else if (absErrorPct <= 12.0) {
        within12Count += 1;
        groupWithin12 += 1;
      } else {
        highErrorCount += 1;
      }
    }

    presets.push({
      group,
      rows,
      evaluatedMassKg,
      within5Count: groupWithin5,
      within12Count: groupWithin12,
    });
  }

  return {
    presets,
    summary: {
      totalChecks,
      within5Count,
      within12Count,
      highErrorCount,
      within5Pct: totalChecks > 0 ? (within5Count / totalChecks) * 100.0 : 0,
      within12Pct: totalChecks > 0 ? (within12Count / totalChecks) * 100.0 : 0,
      meanAbsErrorPct: totalChecks > 0 ? absErrorSum / totalChecks : 0,
    },
  };
}
