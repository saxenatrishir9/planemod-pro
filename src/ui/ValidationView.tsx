import { useMemo, useState } from 'react';
import benchmarkData from '../../benchmark/benchmark_cases.json';
import { analyze } from '../physics/analyze.ts';
import {
  C172S_BASELINE_CONFIG,
  type AircraftConfig,
  type FlightState,
  type PresetId,
} from '../physics/types.ts';
import {
  AEROSANDBOX_BENCHMARK_INFO,
  KNOWN_LIMITATIONS,
  evaluateValidationBenchmarks,
  type ValidationErrorTier,
  type ValidationQuantityKind,
} from '../physics/validationBenchmarks.ts';
import { useAircraftStore } from '../store/useAircraftStore.ts';
import { formatQuantity, type UnitSystem } from './units.ts';

interface AsbBenchmarkCase {
  id: string;
  inputs: Partial<AircraftConfig> & FlightState;
  expected: {
    cl: number;
    cdi: number;
    ld_ratio: number;
    static_margin: number;
  };
}

function splitAsbInputs(inputs: Partial<AircraftConfig> & FlightState): {
  config: AircraftConfig;
  flight: FlightState;
} {
  const { altitude_m, airspeed_ms, alpha_deg, ...partialConfig } = inputs;
  return {
    config: { ...C172S_BASELINE_CONFIG, ...partialConfig },
    flight: { altitude_m, airspeed_ms, alpha_deg },
  };
}

function formatMetricValue(
  valueSI: number,
  kind: ValidationQuantityKind,
  unitSystem: UnitSystem,
): string {
  if (!Number.isFinite(valueSI)) return '—';
  switch (kind) {
    case 'airspeed':
      return formatQuantity(valueSI, 'airspeed', unitSystem, 1);
    case 'roc':
      return formatQuantity(
        valueSI,
        'roc',
        unitSystem,
        unitSystem === 'si' ? 2 : 0,
      );
    case 'length':
      return formatQuantity(valueSI, 'length', unitSystem, 0);
    case 'ratio':
      return `${valueSI.toFixed(1)} : 1`;
  }
}

function errorBadgeClasses(tier: ValidationErrorTier): string {
  switch (tier) {
    case 'good':
      return 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300';
    case 'fair':
      return 'border-amber-500/35 bg-amber-500/15 text-amber-300';
    case 'high':
      return 'border-rose-500/35 bg-rose-500/15 text-rose-300';
  }
}

function tierLabel(tier: ValidationErrorTier): string {
  switch (tier) {
    case 'good':
      return '≤ 5%';
    case 'fair':
      return '5–12%';
    case 'high':
      return '> 12%';
  }
}

export function ValidationView() {
  const unitSystem = useAircraftStore((s) => s.unitSystem);
  const [selectedPreset, setSelectedPreset] = useState<'all' | PresetId>('all');

  const report = useMemo(() => evaluateValidationBenchmarks(), []);

  const asbEvaluation = useMemo(() => {
    const cases = benchmarkData.cases as AsbBenchmarkCase[];
    const rows = cases.map((tc) => {
      const { config, flight } = splitAsbInputs(tc.inputs);
      const actual = analyze(config, flight);
      const clErrPct =
        (Math.abs(actual.cl - tc.expected.cl) /
          Math.max(Math.abs(tc.expected.cl), 1e-9)) *
        100.0;
      const cdiErrPct =
        (Math.abs(actual.cdi - tc.expected.cdi) /
          Math.max(Math.abs(tc.expected.cdi), 1e-9)) *
        100.0;
      const ldErrPct =
        (Math.abs(actual.ld_ratio - tc.expected.ld_ratio) /
          Math.max(Math.abs(tc.expected.ld_ratio), 1e-9)) *
        100.0;
      return {
        id: tc.id,
        actual,
        expected: tc.expected,
        clErrPct,
        cdiErrPct,
        ldErrPct,
      };
    });

    const meanClErrPct =
      rows.reduce((sum, r) => sum + r.clErrPct, 0) / Math.max(rows.length, 1);
    const meanCdiErrPct =
      rows.reduce((sum, r) => sum + r.cdiErrPct, 0) / Math.max(rows.length, 1);
    const meanLdErrPct =
      rows.reduce((sum, r) => sum + r.ldErrPct, 0) / Math.max(rows.length, 1);

    return {
      rows,
      meanClErrPct,
      meanCdiErrPct,
      meanLdErrPct,
      overallMeanPct: (meanClErrPct + meanCdiErrPct + meanLdErrPct) / 3.0,
    };
  }, []);

  const visiblePresets =
    selectedPreset === 'all'
      ? report.presets
      : report.presets.filter((p) => p.group.presetId === selectedPreset);

  return (
    <div className="w-full bg-[#090d16] px-3 py-4 text-slate-100 sm:px-6 sm:py-6 lg:h-full lg:overflow-y-auto">
      <div className="mx-auto max-w-7xl space-y-6">
        {/* Header */}
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-white">
              POH / AFM / TCDS Validation Suite
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Live client-side solver outputs evaluated dynamically against published
              flight-manual and type-certificate reference data across all four fleet
              presets ({unitSystem === 'si' ? 'SI' : 'Imperial'} display).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1.5 rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              ≤ 5% High
            </span>
            <span className="inline-flex items-center gap-1.5 rounded border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-amber-300">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
              5–12% Fair
            </span>
            <span className="inline-flex items-center gap-1.5 rounded border border-rose-500/35 bg-rose-500/10 px-2 py-0.5 text-rose-300">
              <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
              &gt; 12% Delta
            </span>
          </div>
        </header>

        {/* Summary Status Bar */}
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-3">
            <div className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
              Total Checks
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-semibold text-white">
                {report.summary.totalChecks}
              </span>
              <span className="text-[11px] text-slate-400">
                across 4 aircraft
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-emerald-500/25 bg-emerald-950/15 px-4 py-3">
            <div className="text-[10px] font-semibold tracking-wider text-emerald-300/80 uppercase">
              Within 5% Error
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-semibold text-emerald-300">
                {report.summary.within5Pct.toFixed(0)}%
              </span>
              <span className="font-mono text-[11px] text-emerald-400/80">
                ({report.summary.within5Count}/{report.summary.totalChecks})
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-amber-500/25 bg-amber-950/15 px-4 py-3">
            <div className="text-[10px] font-semibold tracking-wider text-amber-300/80 uppercase">
              Within 12% Error
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-semibold text-amber-300">
                {report.summary.within12Pct.toFixed(0)}%
              </span>
              <span className="font-mono text-[11px] text-amber-400/80">
                ({report.summary.within12Count}/{report.summary.totalChecks})
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-sky-500/25 bg-sky-950/15 px-4 py-3">
            <div className="text-[10px] font-semibold tracking-wider text-sky-300/80 uppercase">
              AeroSandbox VLM Δ
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-semibold text-sky-300">
                {asbEvaluation.overallMeanPct.toFixed(2)}%
              </span>
              <span className="text-[11px] text-sky-400/80">
                mean (6 cases)
              </span>
            </div>
          </div>
        </section>

        {/* Preset Filter Switcher */}
        <section className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-semibold tracking-wider text-slate-400 uppercase">
            Fleet Certification Benchmarks (Live Solver)
          </div>
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 p-1 text-xs">
            <button
              type="button"
              onClick={() => setSelectedPreset('all')}
              className={`cursor-pointer rounded-md px-2.5 py-1 transition ${
                selectedPreset === 'all'
                  ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              All ({report.presets.length})
            </button>
            {report.presets.map((p) => (
              <button
                key={p.group.presetId}
                type="button"
                onClick={() => setSelectedPreset(p.group.presetId)}
                className={`cursor-pointer rounded-md px-2.5 py-1 transition ${
                  selectedPreset === p.group.presetId
                    ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {p.group.title.split(' ')[1] === '172S'
                  ? 'C172S'
                  : p.group.presetId === 'sr22'
                    ? 'SR22'
                    : p.group.presetId === 'ask21'
                      ? 'ASK-21'
                      : 'Velis Electro'}
              </button>
            ))}
          </div>
        </section>

        {/* Aircraft Comparison Tables */}
        <div className="space-y-5">
          {visiblePresets.map((presetEval) => (
            <section
              key={presetEval.group.presetId}
              className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-950/60 px-4 py-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-white">
                      {presetEval.group.title}
                    </h3>
                    <span className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                      {formatQuantity(
                        presetEval.evaluatedMassKg,
                        'mass',
                        unitSystem,
                        0,
                      )}{' '}
                      eval mass
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    {presetEval.group.subtitle} · {presetEval.group.referenceBasis}
                  </p>
                </div>
                <div className="flex items-center gap-2 font-mono text-[11px]">
                  <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-emerald-300">
                    {presetEval.within5Count}/{presetEval.rows.length} ≤ 5%
                  </span>
                  <span className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-slate-300">
                    {presetEval.within12Count}/{presetEval.rows.length} ≤ 12%
                  </span>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-left text-xs">
                  <thead className="border-b border-slate-800/80 bg-slate-950/40 text-[10px] tracking-wider text-slate-400 uppercase">
                    <tr>
                      <th className="w-[21%] px-4 py-2.5">Metric</th>
                      <th className="w-[16%] px-3 py-2.5 text-right">
                        PlaneMod Pro (Live)
                      </th>
                      <th className="w-[17%] px-3 py-2.5 text-right">
                        Published Reference
                      </th>
                      <th className="w-[12%] px-3 py-2.5 text-right">% Error</th>
                      <th className="w-[34%] px-4 py-2.5">Source &amp; Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {presetEval.rows.map((row) => {
                      const sign = row.signedErrorPct >= 0 ? '+' : '';
                      return (
                        <tr key={row.item.id} className="hover:bg-slate-800/25">
                          <td className="px-4 py-3 align-top">
                            <div className="font-medium text-slate-100">
                              {row.item.label}
                            </div>
                            <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                              {row.item.testCondition}
                            </div>
                          </td>
                          <td className="px-3 py-3 text-right align-top font-mono text-slate-100">
                            <div>
                              {formatMetricValue(
                                row.liveValueSI,
                                row.item.quantityKind,
                                unitSystem,
                              )}
                            </div>
                            {row.liveSpeedMs !== undefined && (
                              <div className="mt-0.5 text-[10px] text-slate-400">
                                at{' '}
                                {formatQuantity(
                                  row.liveSpeedMs,
                                  'airspeed',
                                  unitSystem,
                                  1,
                                )}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-3 text-right align-top font-mono text-slate-200">
                            <div>
                              {formatMetricValue(
                                row.item.referenceValueSI,
                                row.item.quantityKind,
                                unitSystem,
                              )}
                            </div>
                            <div className="mt-0.5 text-[10px] text-slate-400">
                              {row.item.referenceDisplayNote}
                            </div>
                          </td>
                          <td className="px-3 py-3 text-right align-top">
                            <span
                              className={`inline-flex items-center rounded border px-2 py-0.5 font-mono text-[11px] font-medium ${errorBadgeClasses(row.tier)}`}
                              title={`Error tier: ${tierLabel(row.tier)}`}
                            >
                              {sign}
                              {row.signedErrorPct.toFixed(1)}%
                            </span>
                          </td>
                          <td className="px-4 py-3 align-top text-[11px] leading-relaxed">
                            <div className="font-medium text-slate-300">
                              {row.item.source}
                            </div>
                            {row.item.engineeringNote && (
                              <p className="mt-0.5 text-slate-400">
                                {row.item.engineeringNote}
                              </p>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </div>

        {/* MIT AeroSandbox VLM Benchmark Section */}
        <section className="overflow-hidden rounded-xl border border-sky-500/25 bg-slate-900/60">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-sky-950/20 px-4 py-3">
            <div>
              <h3 className="text-sm font-semibold text-white">
                {AEROSANDBOX_BENCHMARK_INFO.title}
              </h3>
              <p className="mt-0.5 text-[11px] text-slate-400">
                {AEROSANDBOX_BENCHMARK_INFO.source}
              </p>
            </div>
            <span className="rounded border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[11px] font-medium text-emerald-300">
              ~{AEROSANDBOX_BENCHMARK_INFO.nominalAgreementPct.toFixed(1)}% C172S
              Agreement (Live: {asbEvaluation.overallMeanPct.toFixed(2)}%)
            </span>
          </div>

          <div className="space-y-3 p-4">
            <p className="text-xs leading-relaxed text-slate-300">
              {AEROSANDBOX_BENCHMARK_INFO.summary}{' '}
              <span className="text-slate-400">
                {AEROSANDBOX_BENCHMARK_INFO.note}
              </span>
            </p>

            <div className="overflow-x-auto rounded-lg border border-slate-800">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead className="border-b border-slate-800 bg-slate-950/60 text-[10px] tracking-wider text-slate-400 uppercase">
                  <tr>
                    <th className="px-4 py-2">Scenario</th>
                    <th className="px-3 py-2 text-right">CL (TS / ASB)</th>
                    <th className="px-3 py-2 text-right">CDi (TS / ASB)</th>
                    <th className="px-3 py-2 text-right">L/D (TS / ASB)</th>
                    <th className="px-3 py-2 text-right">CL Δ</th>
                    <th className="px-3 py-2 text-right">CDi Δ</th>
                    <th className="px-4 py-2 text-right">L/D Δ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 font-mono">
                  {asbEvaluation.rows.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-800/25">
                      <td className="px-4 py-2 font-sans text-slate-200">
                        {row.id}
                      </td>
                      <td className="px-3 py-2 text-right text-slate-200">
                        {row.actual.cl.toFixed(3)}{' '}
                        <span className="text-slate-500">
                          / {row.expected.cl.toFixed(3)}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right text-slate-200">
                        {row.actual.cdi.toFixed(4)}{' '}
                        <span className="text-slate-500">
                          / {row.expected.cdi.toFixed(4)}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right text-sky-300">
                        {row.actual.ld_ratio.toFixed(2)}{' '}
                        <span className="text-slate-500">
                          / {row.expected.ld_ratio.toFixed(2)}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] text-emerald-300">
                          {row.clErrPct.toFixed(2)}%
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] text-emerald-300">
                          {row.cdiErrPct.toFixed(2)}%
                        </span>
                      </td>
                      <td className="px-4 py-2 text-right">
                        <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] text-emerald-300">
                          {row.ldErrPct.toFixed(2)}%
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Known Modeling Limitations Card */}
        <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-2">
            <h3 className="text-sm font-semibold text-white">
              Known Modeling Limitations
            </h3>
            <span className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-[10px] font-medium text-slate-400">
              Conceptual Design Envelope
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {KNOWN_LIMITATIONS.map((lim) => (
              <div
                key={lim.id}
                className="rounded-lg border border-slate-800/80 bg-slate-950/60 px-3.5 py-2.5"
              >
                <div className="text-xs font-semibold text-slate-200">
                  {lim.title}
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                  {lim.detail}
                </p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
