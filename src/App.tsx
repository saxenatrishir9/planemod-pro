import { INPUT_BOUNDS } from './physics/types.ts';
import { AircraftScene } from './scene/AircraftScene.tsx';
import { useAircraftStore } from './store/useAircraftStore.ts';

export function App() {
  const config = useAircraftStore((s) => s.config);
  const output = useAircraftStore((s) => s.output);
  const setConfigField = useAircraftStore((s) => s.setConfigField);
  const resetToBaseline = useAircraftStore((s) => s.resetToBaseline);

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#090d16] text-slate-100">
      {/* 280px Slice 2 Control & Telemetry Sidebar */}
      <aside className="flex h-full w-[280px] shrink-0 flex-col justify-between border-r border-slate-800 bg-slate-950/90 p-5">
        <div className="space-y-6">
          {/* Header */}
          <div className="border-b border-slate-800 pb-4">
            <div className="flex items-center justify-between">
              <h1 className="text-base font-semibold tracking-tight text-white">
                OpenVSP-Lite
              </h1>
              <span className="rounded bg-sky-500/15 px-2 py-0.5 text-[11px] font-medium text-sky-300 ring-1 ring-sky-500/30">
                C172S
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Slice 2 — Procedural 3D Harness
            </p>
          </div>

          {/* 3 Live Geometry Controls */}
          <div className="space-y-5">
            {/* 1. Wingspan */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="span-slider" className="font-medium text-slate-300">
                  Wingspan
                </label>
                <span className="font-mono text-sky-300">
                  {config.span_m.toFixed(2)} m
                </span>
              </div>
              <input
                id="span-slider"
                type="range"
                min={INPUT_BOUNDS.span_m.min}
                max={INPUT_BOUNDS.span_m.max}
                step={0.1}
                value={config.span_m}
                onChange={(e) => setConfigField('span_m', Number(e.target.value))}
                className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-800 accent-sky-400"
              />
              <div className="flex justify-between text-[10px] text-slate-500">
                <span>{INPUT_BOUNDS.span_m.min} m</span>
                <span>{INPUT_BOUNDS.span_m.max} m</span>
              </div>
            </div>

            {/* 2. Quarter-Chord Sweep */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="sweep-slider" className="font-medium text-slate-300">
                  Quarter-Chord Sweep
                </label>
                <span className="font-mono text-sky-300">
                  {config.sweep_qc_deg.toFixed(1)}°
                </span>
              </div>
              <input
                id="sweep-slider"
                type="range"
                min={INPUT_BOUNDS.sweep_qc_deg.min}
                max={INPUT_BOUNDS.sweep_qc_deg.max}
                step={0.5}
                value={config.sweep_qc_deg}
                onChange={(e) =>
                  setConfigField('sweep_qc_deg', Number(e.target.value))
                }
                className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-800 accent-sky-400"
              />
              <div className="flex justify-between text-[10px] text-slate-500">
                <span>{INPUT_BOUNDS.sweep_qc_deg.min}°</span>
                <span>{INPUT_BOUNDS.sweep_qc_deg.max}°</span>
              </div>
            </div>

            {/* 3. Retractable Gear Toggle */}
            <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2.5">
              <div>
                <div className="text-xs font-medium text-slate-200">
                  Retractable Gear
                </div>
                <div className="text-[11px] text-slate-400">
                  {config.retractable_gear ? 'Retracted (Clean)' : 'Fixed Tricycle'}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={config.retractable_gear}
                onClick={() =>
                  setConfigField('retractable_gear', !config.retractable_gear)
                }
                className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                  config.retractable_gear ? 'bg-sky-500' : 'bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                    config.retractable_gear ? 'translate-x-4.5' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Live Readout */}
          <div className="space-y-2 rounded-lg border border-slate-800 bg-slate-900/50 p-3">
            <div className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              Live Solver Readout
            </div>
            <div className="grid grid-cols-2 gap-y-2 text-xs">
              <span className="text-slate-400">CL</span>
              <span className="text-right font-mono text-slate-100">
                {output.cl.toFixed(4)}
              </span>

              <span className="text-slate-400">CD0</span>
              <span className="text-right font-mono text-slate-100">
                {output.cd0.toFixed(5)}
              </span>

              <span className="text-slate-400">L/D</span>
              <span className="text-right font-mono text-sky-300">
                {output.ld_ratio.toFixed(2)}
              </span>

              <span className="text-slate-400">MTOW</span>
              <span className="text-right font-mono text-slate-100">
                {output.weights.m_tot_kg.toFixed(1)} kg
              </span>

              <span className="text-slate-400">Static Margin</span>
              <span
                className={`text-right font-mono ${
                  output.static_margin < 0 ? 'text-red-400' : 'text-emerald-400'
                }`}
              >
                {(output.static_margin * 100).toFixed(1)}%
              </span>
            </div>
          </div>
        </div>

        {/* Reset Button */}
        <button
          type="button"
          onClick={resetToBaseline}
          className="w-full cursor-pointer rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-700 hover:text-white"
        >
          Reset to C172S Baseline
        </button>
      </aside>

      {/* Full-Height 3D Viewport */}
      <main className="h-full flex-1">
        <AircraftScene />
      </main>
    </div>
  );
}

export default App;
