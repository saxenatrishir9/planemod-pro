import { describe, expect, it } from 'vitest';
import { PRESET_IDS } from './types.ts';
import {
  AEROSANDBOX_BENCHMARK_INFO,
  KNOWN_LIMITATIONS,
  VALIDATION_BENCHMARKS,
  classifyErrorTier,
  evaluateValidationBenchmarks,
} from './validationBenchmarks.ts';

const MAX_ABS_ERROR_BOUNDS_PCT: Record<string, number> = {
  // C172S flagship baseline (POH, 2,550 lb)
  c172s_vs1: 8.0,
  c172s_vs0: 8.0,
  c172s_roc_max: 6.0,
  c172s_to50: 15.0,
  c172s_ldg50: 20.0,

  // Cirrus SR22 (POH / AirMart spec)
  sr22_vs0: 8.0,
  sr22_roc_max: 8.0,
  sr22_to50: 15.0,
  sr22_ldg50: 30.0,

  // Schleicher ASK-21 (Flight Manual, 600 kg dual)
  ask21_vs1: 10.0,
  ask21_best_ld: 12.0,
  ask21_min_sink: 12.0,

  // Pipistrel Velis Electro (EASA.A.573 TCDS, 600 kg)
  velis_vs1: 8.0,
  velis_vs0: 8.0,
  velis_roc_max: 20.0,
  velis_to50: 15.0,
  velis_best_ld: 40.0,
};

describe('POH / AFM / TCDS Validation Benchmarks', () => {
  it('covers all 4 fleet presets with metadata, AeroSandbox info, and limitations', () => {
    const presetIds = VALIDATION_BENCHMARKS.map((g) => g.presetId);
    expect(presetIds).toEqual([...PRESET_IDS]);
    expect(AEROSANDBOX_BENCHMARK_INFO.nominalAgreementPct).toBeCloseTo(0.4, 2);
    expect(KNOWN_LIMITATIONS.length).toBeGreaterThanOrEqual(4);
  });

  it('classifies error tiers cleanly at 5% and 12% boundaries', () => {
    expect(classifyErrorTier(0.0)).toBe('good');
    expect(classifyErrorTier(5.0)).toBe('good');
    expect(classifyErrorTier(5.01)).toBe('fair');
    expect(classifyErrorTier(12.0)).toBe('fair');
    expect(classifyErrorTier(12.01)).toBe('high');
  });

  it('evaluates all 4 presets live without NaNs and produces consistent summary stats', () => {
    const report = evaluateValidationBenchmarks();

    expect(report.presets).toHaveLength(4);
    expect(report.summary.totalChecks).toBe(17);
    expect(
      report.summary.within12Count + report.summary.highErrorCount,
    ).toBe(report.summary.totalChecks);
    expect(report.summary.within5Count).toBeLessThanOrEqual(
      report.summary.within12Count,
    );
    expect(Number.isFinite(report.summary.within5Pct)).toBe(true);
    expect(Number.isFinite(report.summary.within12Pct)).toBe(true);
    expect(Number.isFinite(report.summary.meanAbsErrorPct)).toBe(true);

    // Every single row must be strictly finite and positive
    for (const presetEval of report.presets) {
      expect(Number.isFinite(presetEval.evaluatedMassKg)).toBe(true);
      expect(presetEval.evaluatedMassKg).toBeGreaterThan(0);

      for (const row of presetEval.rows) {
        expect(
          Number.isFinite(row.liveValueSI),
          `${row.item.id} liveValueSI was ${row.liveValueSI}`,
        ).toBe(true);
        expect(row.liveValueSI).toBeGreaterThan(0);
        expect(Number.isFinite(row.signedErrorPct)).toBe(true);
        expect(Number.isFinite(row.absErrorPct)).toBe(true);
        if (row.liveSpeedMs !== undefined) {
          expect(Number.isFinite(row.liveSpeedMs)).toBe(true);
          expect(row.liveSpeedMs).toBeGreaterThan(0);
        }
      }
    }
  });

  it('keeps every flagship preset metric within sane accuracy bounds', () => {
    const report = evaluateValidationBenchmarks();

    for (const presetEval of report.presets) {
      for (const row of presetEval.rows) {
        const bound = MAX_ABS_ERROR_BOUNDS_PCT[row.item.id];
        expect(bound, `Missing bound for ${row.item.id}`).toBeDefined();
        expect(
          row.absErrorPct,
          `${row.item.id} error ${row.absErrorPct.toFixed(2)}% exceeded bound ${bound}% (live=${row.liveValueSI.toFixed(3)}, ref=${row.item.referenceValueSI})`,
        ).toBeLessThanOrEqual(bound);
      }
    }

    // Majority of fleet checks should stay within 12%
    expect(report.summary.within12Pct).toBeGreaterThanOrEqual(70);
  });
});
