import { memo, useDeferredValue, useMemo, useState } from 'react';
import { sweepDragPolar, sweepPowerCurve } from '../physics/analyze.ts';
import type {
  AircraftConfig,
  FlightState,
  SolverOutput,
} from '../physics/types.ts';
import { useAircraftStore } from '../store/useAircraftStore.ts';
import { PlotlyChart } from './PlotlyChart.tsx';
import {
  formatQuantity,
  toDisplay,
  unitLabel,
  type UnitSystem,
} from './units.ts';
import { useIsNarrowViewport, useIsTouchDevice } from './useDeviceFlags.ts';

interface KpiCardProps {
  label: string;
  value: string;
  sub?: string;
  accentClass?: string;
}

function KpiCard({
  label,
  value,
  sub,
  accentClass = 'text-slate-100',
}: KpiCardProps) {
  return (
    <div className="flex flex-col justify-between rounded-lg border border-slate-800 bg-slate-900/75 px-3 py-2">
      <div className="truncate text-[10px] font-medium tracking-wider text-slate-400 uppercase">
        {label}
      </div>
      <div className={`mt-0.5 truncate font-mono text-sm font-semibold ${accentClass}`}>
        {value}
      </div>
      {sub && <div className="truncate text-[10px] text-slate-500">{sub}</div>}
    </div>
  );
}

interface AnalyticsChartsProps {
  config: AircraftConfig;
  flight: FlightState;
  output: SolverOutput;
  unitSystem: UnitSystem;
  isTouchDevice: boolean;
}

const AnalyticsCharts = memo(function AnalyticsCharts({
  config,
  flight,
  output,
  unitSystem,
  isTouchDevice,
}: AnalyticsChartsProps) {
  const polarPoints = useMemo(
    () => sweepDragPolar(config, flight, -4, 16, 21),
    [config, flight],
  );

  const powerPoints = useMemo(
    () => sweepPowerCurve(config, flight, undefined, 95, 25),
    [config, flight],
  );

  // 1. Drag Polar traces & layout
  const polarData = useMemo(
    () => [
      {
        x: polarPoints.map((p) => p.cd_total),
        y: polarPoints.map((p) => p.cl),
        type: 'scatter' as const,
        mode: 'lines' as const,
        name: 'Drag Polar',
        line: { color: '#38bdf8', width: 2 },
        hovertemplate: 'CD: %{x:.4f}<br>CL: %{y:.3f}<extra></extra>',
      },
      {
        x: [output.cd_total],
        y: [output.cl],
        type: 'scatter' as const,
        mode: 'markers' as const,
        name: 'Operating Pt',
        marker: {
          color: '#f59e0b',
          size: 8,
          line: { color: '#ffffff', width: 1.5 },
        },
        hovertemplate: 'Now: CD=%{x:.4f}, CL=%{y:.3f}<extra></extra>',
      },
    ],
    [polarPoints, output.cd_total, output.cl],
  );

  const polarLayout = useMemo(
    () => ({
      title: { text: 'Drag Polar (C_L vs C_D)', font: { size: 11, color: '#cbd5e1' }, x: 0.04 },
      showlegend: false,
      xaxis: { title: { text: 'C_D', font: { size: 10 } }, gridcolor: '#1e293b', zerolinecolor: '#334155' },
      yaxis: { title: { text: 'C_L', font: { size: 10 } }, gridcolor: '#1e293b', zerolinecolor: '#334155' },
    }),
    [],
  );

  // 2. Power Curve (or Sink Rate Polar for Glider) traces & layout
  const isGlider = config.propulsionType === 'glider';
  const speedUnit = unitLabel('airspeed', unitSystem);
  const powerUnit = unitLabel('power', unitSystem);
  const rocUnit = unitLabel('roc', unitSystem);

  const powerData = useMemo(() => {
    if (isGlider) {
      return [
        {
          x: powerPoints.map((p) => toDisplay(p.airspeed_ms, 'airspeed', unitSystem)),
          y: powerPoints.map((p) => toDisplay(-p.roc_ms, 'roc', unitSystem)),
          type: 'scatter' as const,
          mode: 'lines' as const,
          name: 'Sink Rate',
          line: { color: '#38bdf8', width: 2 },
          hovertemplate: `V: %{x:.1f} ${speedUnit}<br>V_sink: %{y:.2f} ${rocUnit}<extra></extra>`,
        },
        {
          x: [toDisplay(flight.airspeed_ms, 'airspeed', unitSystem)],
          y: [toDisplay(output.sink_rate_ms, 'roc', unitSystem)],
          type: 'scatter' as const,
          mode: 'markers' as const,
          name: 'Current V',
          marker: {
            color: '#f59e0b',
            size: 8,
            line: { color: '#ffffff', width: 1.5 },
          },
          hovertemplate: `Now: %{x:.1f} ${speedUnit}, %{y:.2f} ${rocUnit}<extra></extra>`,
        },
      ];
    }

    return [
      {
        x: powerPoints.map((p) => toDisplay(p.airspeed_ms, 'airspeed', unitSystem)),
        y: powerPoints.map((p) => toDisplay(p.p_avail_w, 'power', unitSystem)),
        type: 'scatter' as const,
        mode: 'lines' as const,
        name: 'P_avail',
        line: { color: '#10b981', width: 2, dash: 'dash' as const },
        hovertemplate: `P_avail: %{y:.1f} ${powerUnit}<extra></extra>`,
      },
      {
        x: powerPoints.map((p) => toDisplay(p.airspeed_ms, 'airspeed', unitSystem)),
        y: powerPoints.map((p) => toDisplay(p.p_req_w, 'power', unitSystem)),
        type: 'scatter' as const,
        mode: 'lines' as const,
        name: 'P_req (1g)',
        line: { color: '#38bdf8', width: 2 },
        hovertemplate: `V: %{x:.1f} ${speedUnit}<br>P_req (1g): %{y:.1f} ${powerUnit}<extra></extra>`,
      },
      {
        x: [toDisplay(flight.airspeed_ms, 'airspeed', unitSystem)],
        y: [toDisplay(output.p_req_w, 'power', unitSystem)],
        type: 'scatter' as const,
        mode: 'markers' as const,
        name: 'Current V (fixed α)',
        marker: {
          color: '#f59e0b',
          size: 8,
          line: { color: '#ffffff', width: 1.5 },
        },
        hovertemplate: `Now (fixed α): %{x:.1f} ${speedUnit}, %{y:.1f} ${powerUnit}<extra></extra>`,
      },
    ];
  }, [
    isGlider,
    powerPoints,
    unitSystem,
    powerUnit,
    rocUnit,
    speedUnit,
    flight.airspeed_ms,
    output.p_req_w,
    output.sink_rate_ms,
  ]);

  const powerLayout = useMemo(
    () =>
      isGlider
        ? {
            title: { text: `Sink Rate Polar (${rocUnit} vs ${speedUnit})`, font: { size: 11, color: '#cbd5e1' }, x: 0.02 },
            showlegend: true,
            legend: { orientation: 'h', x: 1, xanchor: 'right', y: 1.16, font: { size: 9, color: '#94a3b8' } },
            xaxis: { title: { text: `Airspeed (${speedUnit})`, font: { size: 10 } }, gridcolor: '#1e293b', zerolinecolor: '#334155' },
            yaxis: { title: { text: `Sink Rate (${rocUnit})`, font: { size: 10 } }, gridcolor: '#1e293b', zerolinecolor: '#334155' },
          }
        : {
            title: { text: `Power Curve (${powerUnit} vs ${speedUnit})`, font: { size: 11, color: '#cbd5e1' }, x: 0.02 },
            showlegend: true,
            legend: { orientation: 'h', x: 1, xanchor: 'right', y: 1.16, font: { size: 9, color: '#94a3b8' } },
            xaxis: { title: { text: `Airspeed (${speedUnit})`, font: { size: 10 } }, gridcolor: '#1e293b', zerolinecolor: '#334155' },
            yaxis: { title: { text: `Power (${powerUnit})`, font: { size: 10 } }, gridcolor: '#1e293b', zerolinecolor: '#334155' },
          },
    [isGlider, powerUnit, rocUnit, speedUnit],
  );

  // 3. Spanwise Lift Distribution traces & layout
  const spanUnit = unitLabel('length', unitSystem);
  const halfSpanDisp = toDisplay(config.span_m * 0.5, 'length', unitSystem);

  const spanData = useMemo(
    () => [
      {
        x: output.spanwise_y_m.map((y) => toDisplay(y, 'length', unitSystem)),
        y: output.spanwise_cl,
        type: 'scatter' as const,
        mode: 'lines' as const,
        fill: 'tozeroy' as const,
        fillcolor: 'rgba(34, 211, 238, 0.14)',
        name: 'c_l(y)',
        line: { color: '#22d3ee', width: 2 },
        hovertemplate: `y: %{x:.2f} ${spanUnit}<br>c_l: %{y:.3f}<extra></extra>`,
      },
      {
        x: [-halfSpanDisp, halfSpanDisp],
        y: [config.cl_max_section, config.cl_max_section],
        type: 'scatter' as const,
        mode: 'lines' as const,
        name: 'c_l,max',
        line: { color: '#ef4444', width: 1.5, dash: 'dash' as const },
        hovertemplate: 'c_l,max: %{y:.2f}<extra></extra>',
      },
    ],
    [output.spanwise_y_m, output.spanwise_cl, unitSystem, spanUnit, halfSpanDisp, config.cl_max_section],
  );

  const spanLayout = useMemo(
    () => ({
      title: { text: 'Spanwise Lift c_l(y)', font: { size: 11, color: '#cbd5e1' }, x: 0.04 },
      showlegend: false,
      xaxis: { title: { text: `Span y (${spanUnit})`, font: { size: 10 } }, gridcolor: '#1e293b', zerolinecolor: '#334155' },
      yaxis: { title: { text: 'Section c_l', font: { size: 10 } }, gridcolor: '#1e293b', zerolinecolor: '#334155' },
    }),
    [spanUnit],
  );

  return (
    <div className="flex flex-col gap-3 border-t border-slate-800/80 px-3 py-3 lg:grid lg:h-[215px] lg:grid-cols-3 lg:gap-2 lg:px-3 lg:py-2">
      <div className="h-[260px] w-full min-w-0 rounded-lg border border-slate-800/90 bg-slate-900/50 lg:h-full">
        <PlotlyChart data={polarData} layout={polarLayout} staticPlot={isTouchDevice} />
      </div>
      <div className="h-[260px] w-full min-w-0 rounded-lg border border-slate-800/90 bg-slate-900/50 lg:h-full">
        <PlotlyChart data={powerData} layout={powerLayout} staticPlot={isTouchDevice} />
      </div>
      <div className="h-[260px] w-full min-w-0 rounded-lg border border-slate-800/90 bg-slate-900/50 lg:h-full">
        <PlotlyChart data={spanData} layout={spanLayout} staticPlot={isTouchDevice} />
      </div>
    </div>
  );
});

export type MobileCockpitTab = 'controls' | 'charts';

interface AnalyticsDeckProps {
  mobileTab: MobileCockpitTab;
  onMobileTabChange: (tab: MobileCockpitTab) => void;
}

export function AnalyticsDeck({
  mobileTab,
  onMobileTabChange,
}: AnalyticsDeckProps) {
  const [collapsed, setCollapsed] = useState(false);
  const isNarrowViewport = useIsNarrowViewport();
  const isTouchDevice = useIsTouchDevice();

  const config = useAircraftStore((s) => s.config);
  const flight = useAircraftStore((s) => s.flight);
  const output = useAircraftStore((s) => s.output);
  const unitSystem = useAircraftStore((s) => s.unitSystem);

  // Defer sweep chart & Plotly updates so 3D slider dragging stays responsive
  const deferredConfig = useDeferredValue(config);
  const deferredFlight = useDeferredValue(flight);
  const deferredOutput = useDeferredValue(output);
  const deferredUnitSystem = useDeferredValue(unitSystem);

  const shouldMountCharts = isNarrowViewport
    ? mobileTab === 'charts'
    : !collapsed;

  const vStallEas =
    output.v_stall_ms * Math.sqrt(output.atmosphere.rho / 1.225);
  const smPercent = output.static_margin * 100.0;
  const smColor =
    smPercent < 0
      ? 'text-red-400'
      : smPercent < 5
        ? 'text-amber-400'
        : 'text-emerald-400';

  const isGlider = config.propulsionType === 'glider';

  return (
    <section className="flex shrink-0 flex-col border-t border-slate-800 bg-slate-950/95">
      {/* Top Bar: 8 KPI Cards + Desktop Collapse Toggle */}
      <div className="flex items-stretch gap-2 px-3 py-2">
        <div className="grid flex-1 grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
          <KpiCard
            label="L/D Ratio"
            value={output.ld_ratio.toFixed(2)}
            sub={`CL ${output.cl.toFixed(3)} · CD ${output.cd_total.toFixed(4)}`}
            accentClass="text-sky-300"
          />
          <KpiCard
            label="MTOW"
            value={formatQuantity(output.weights.m_tot_kg, 'mass', unitSystem, unitSystem === 'si' ? 1 : 0)}
            sub={`Empty ${formatQuantity(output.weights.m_empty_kg, 'mass', unitSystem, 0)}`}
          />
          <KpiCard
            label={isGlider ? 'Sink Rate' : 'Rate of Climb'}
            value={formatQuantity(
              isGlider ? output.sink_rate_ms : output.roc_ms,
              'roc',
              unitSystem,
              unitSystem === 'si' ? 2 : 0,
            )}
            sub={
              isGlider
                ? `Unpowered · L/D ${output.ld_ratio.toFixed(1)}`
                : `P_avail ${formatQuantity(output.p_avail_w, 'power', unitSystem, 1)}`
            }
            accentClass={
              isGlider
                ? 'text-sky-300'
                : output.roc_ms < 0
                  ? 'text-amber-400'
                  : 'text-emerald-400'
            }
          />
          <KpiCard
            label={config.flapDeflectionDeg > 0 ? 'V_S0 Stall (EAS)' : 'V_S1 Stall (EAS)'}
            value={formatQuantity(vStallEas, 'airspeed', unitSystem, 1)}
            sub={`TAS ${formatQuantity(output.v_stall_ms, 'airspeed', unitSystem, 1)} · c_l ${output.max_section_cl.toFixed(2)}/${config.cl_max_section.toFixed(2)}`}
            accentClass={output.is_stalled ? 'text-red-400' : 'text-slate-100'}
          />
          <KpiCard
            label="Static Margin"
            value={`${smPercent.toFixed(1)}%`}
            sub={`x_NP ${formatQuantity(output.x_np_m, 'length', unitSystem, 2)}`}
            accentClass={smColor}
          />
          <KpiCard
            label="Range & Endurance"
            value={isGlider ? '—' : formatQuantity(output.range_km, 'range', unitSystem, 0)}
            sub={isGlider ? 'Unpowered glide' : `${output.endurance_hr.toFixed(2)} hr endurance`}
            accentClass="text-cyan-300"
          />
          <KpiCard
            label="Takeoff (50 ft)"
            value={
              output.takeoffDistance50ftM !== null
                ? formatQuantity(output.takeoffDistance50ftM, 'length', unitSystem, 0)
                : '—'
            }
            sub={
              output.takeoffGroundRollM !== null
                ? `Roll ${formatQuantity(output.takeoffGroundRollM, 'length', unitSystem, 0)}`
                : isGlider
                  ? 'Unpowered'
                  : 'Cannot climb'
            }
            accentClass={output.takeoffDistance50ftM !== null ? 'text-slate-100' : 'text-slate-400'}
          />
          <KpiCard
            label="Landing (50 ft)"
            value={formatQuantity(output.landingDistance50ftM, 'length', unitSystem, 0)}
            sub={`Roll ${formatQuantity(output.landingGroundRollM, 'length', unitSystem, 0)}`}
          />
        </div>

        <button
          type="button"
          onClick={() => setCollapsed(!collapsed)}
          className="hidden w-20 shrink-0 cursor-pointer flex-col items-center justify-center rounded-lg border border-slate-800 bg-slate-900/75 px-2 text-[11px] font-medium text-slate-300 transition hover:bg-slate-800 hover:text-white lg:flex"
        >
          <span>{collapsed ? 'Show' : 'Hide'}</span>
          <span className="text-[10px] text-slate-500">Charts</span>
        </button>
      </div>

      {/* Mobile 2-Tab Switcher: Controls | Charts */}
      <div className="grid grid-cols-2 gap-1.5 border-t border-slate-800/80 px-3 py-2 lg:hidden">
        <button
          type="button"
          onClick={() => onMobileTabChange('controls')}
          className={`cursor-pointer rounded-md border py-1.5 text-xs font-semibold transition ${
            mobileTab === 'controls'
              ? 'border-sky-500/45 bg-sky-500/20 text-sky-300'
              : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
          }`}
        >
          Controls
        </button>
        <button
          type="button"
          onClick={() => onMobileTabChange('charts')}
          className={`cursor-pointer rounded-md border py-1.5 text-xs font-semibold transition ${
            mobileTab === 'charts'
              ? 'border-sky-500/45 bg-sky-500/20 text-sky-300'
              : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
          }`}
        >
          Charts
        </button>
      </div>

      {/* 3 Live Plotly Charts (unmounted on narrow viewports when Controls tab is active) */}
      {shouldMountCharts && (
        <AnalyticsCharts
          config={deferredConfig}
          flight={deferredFlight}
          output={deferredOutput}
          unitSystem={deferredUnitSystem}
          isTouchDevice={isTouchDevice}
        />
      )}
    </section>
  );
}
