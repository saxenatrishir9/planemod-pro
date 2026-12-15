import type { AircraftConfig, SolverOutput } from '../physics/types.ts';
import { toDisplay, unitLabel, type UnitSystem } from './units.ts';

export type DeltaSentiment = 'positive' | 'negative' | 'neutral';
export type DeltaPolarity = 'higher-better' | 'lower-better' | 'neutral';

export interface KpiDeltaBadge {
  text: string;
  sentiment: DeltaSentiment;
}

export interface AllKpiDeltas {
  ldRatio: KpiDeltaBadge | null;
  mtow: KpiDeltaBadge | null;
  rocOrSink: KpiDeltaBadge | null;
  stallEas: KpiDeltaBadge | null;
  staticMargin: KpiDeltaBadge | null;
  range: KpiDeltaBadge | null;
  takeoff50ft: KpiDeltaBadge | null;
  landing50ft: KpiDeltaBadge | null;
}

function formatDeltaBadge(
  deltaDisplay: number,
  suffix: string,
  decimals: number,
  polarity: DeltaPolarity,
): KpiDeltaBadge | null {
  if (!Number.isFinite(deltaDisplay)) return null;
  const eps = 0.5 * Math.pow(10, -decimals);
  if (Math.abs(deltaDisplay) < eps) {
    const zeroVal = (0).toFixed(decimals);
    return {
      text: suffix ? `${zeroVal} ${suffix}` : zeroVal,
      sentiment: 'neutral',
    };
  }
  const sign = deltaDisplay > 0 ? '+' : '-';
  const mag = Math.abs(deltaDisplay).toFixed(decimals);
  const text = suffix ? `${sign}${mag} ${suffix}` : `${sign}${mag}`;
  let sentiment: DeltaSentiment = 'neutral';
  if (polarity === 'higher-better') {
    sentiment = deltaDisplay > 0 ? 'positive' : 'negative';
  } else if (polarity === 'lower-better') {
    sentiment = deltaDisplay < 0 ? 'positive' : 'negative';
  }
  return { text, sentiment };
}

export function computeKpiDeltas(
  activeConfig: AircraftConfig,
  active: SolverOutput,
  ghostConfig: AircraftConfig,
  ghost: SolverOutput,
  unit: UnitSystem,
): AllKpiDeltas {
  const isGlider = activeConfig.propulsionType === 'glider';
  const ghostIsGlider = ghostConfig.propulsionType === 'glider';

  const massUnit = unitLabel('mass', unit);
  const rocUnit = unitLabel('roc', unit);
  const airspeedUnit = unitLabel('airspeed', unit);
  const rangeUnit = unitLabel('range', unit);
  const lengthUnit = unitLabel('length', unit);

  const ldRatio = formatDeltaBadge(
    active.ld_ratio - ghost.ld_ratio,
    '',
    2,
    'higher-better',
  );

  const mtow = formatDeltaBadge(
    toDisplay(active.weights.m_tot_kg - ghost.weights.m_tot_kg, 'mass', unit),
    massUnit,
    unit === 'si' ? 1 : 0,
    'lower-better',
  );

  const rocOrSink = isGlider
    ? formatDeltaBadge(
        toDisplay(active.sink_rate_ms - ghost.sink_rate_ms, 'roc', unit),
        rocUnit,
        unit === 'si' ? 2 : 0,
        'lower-better',
      )
    : formatDeltaBadge(
        toDisplay(active.roc_ms - ghost.roc_ms, 'roc', unit),
        rocUnit,
        unit === 'si' ? 2 : 0,
        'higher-better',
      );

  const activeStallEas =
    active.v_stall_ms * Math.sqrt(Math.max(0.01, active.atmosphere.rho) / 1.225);
  const ghostStallEas =
    ghost.v_stall_ms * Math.sqrt(Math.max(0.01, ghost.atmosphere.rho) / 1.225);
  const stallEas = formatDeltaBadge(
    toDisplay(activeStallEas - ghostStallEas, 'airspeed', unit),
    airspeedUnit,
    1,
    'lower-better',
  );

  const activeSmPct = active.static_margin * 100.0;
  const ghostSmPct = ghost.static_margin * 100.0;
  const smRaw = formatDeltaBadge(activeSmPct - ghostSmPct, '%', 1, 'neutral');
  const enteredNominalSm =
    activeSmPct >= 10.0 &&
    activeSmPct <= 25.0 &&
    !(ghostSmPct >= 10.0 && ghostSmPct <= 25.0);
  const staticMargin: KpiDeltaBadge | null = smRaw
    ? {
        text: smRaw.text,
        sentiment:
          enteredNominalSm && Math.abs(activeSmPct - ghostSmPct) >= 0.05
            ? 'positive'
            : 'neutral',
      }
    : null;

  const range =
    isGlider || ghostIsGlider
      ? null
      : formatDeltaBadge(
          toDisplay(active.range_km - ghost.range_km, 'range', unit),
          rangeUnit,
          0,
          'higher-better',
        );

  const takeoff50ft =
    active.takeoffDistance50ftM === null || ghost.takeoffDistance50ftM === null
      ? null
      : formatDeltaBadge(
          toDisplay(
            active.takeoffDistance50ftM - ghost.takeoffDistance50ftM,
            'length',
            unit,
          ),
          lengthUnit,
          0,
          'lower-better',
        );

  const landing50ft = formatDeltaBadge(
    toDisplay(
      active.landingDistance50ftM - ghost.landingDistance50ftM,
      'length',
      unit,
    ),
    lengthUnit,
    0,
    'lower-better',
  );

  return {
    ldRatio,
    mtow,
    rocOrSink,
    stallEas,
    staticMargin,
    range,
    takeoff50ft,
    landing50ft,
  };
}
