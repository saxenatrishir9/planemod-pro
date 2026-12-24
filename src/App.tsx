import { useEffect, useRef, useState } from 'react';
import { AIRCRAFT_PRESETS } from './physics/presets.ts';
import { PRESET_IDS, type PresetId } from './physics/types.ts';
import { AircraftScene } from './scene/AircraftScene.tsx';
import { useAircraftStore } from './store/useAircraftStore.ts';
import { AlertBadges } from './ui/AlertBadges.tsx';
import { AnalyticsDeck, type MobileCockpitTab } from './ui/AnalyticsDeck.tsx';
import { InputSidebar } from './ui/InputSidebar.tsx';
import { PhysicsReferenceView } from './ui/PhysicsReferenceView.tsx';
import { ValidationView } from './ui/ValidationView.tsx';
import { encodeDesignToQuery } from './ui/urlState.ts';

type WorkspaceView = 'cockpit' | 'physics' | 'validation';

export function App() {
  const [view, setView] = useState<WorkspaceView>('cockpit');
  const [mobileTab, setMobileTab] = useState<MobileCockpitTab>('controls');
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  const config = useAircraftStore((s) => s.config);
  const flight = useAircraftStore((s) => s.flight);
  const unitSystem = useAircraftStore((s) => s.unitSystem);
  const setUnitSystem = useAircraftStore((s) => s.setUnitSystem);
  const applyPreset = useAircraftStore((s) => s.applyPreset);
  const pinnedGhost = useAircraftStore((s) => s.pinnedGhost);
  const pinCurrentAsGhost = useAircraftStore((s) => s.pinCurrentAsGhost);
  const clearGhost = useAircraftStore((s) => s.clearGhost);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleShareDesign = async () => {
    const token = encodeDesignToQuery(config, flight, unitSystem);
    const url = new URL(window.location.href);
    url.searchParams.set('cfg', token);
    const shareUrl = url.toString();
    window.history.replaceState(null, '', shareUrl);

    try {
      await navigator.clipboard?.writeText(shareUrl);
    } catch {
      // Clipboard API may be blocked in non-HTTPS contexts; URL bar is already updated
    }

    setCopied(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(false);
    }, 2000);
  };

  return (
    <div className="flex min-h-screen w-full flex-col overflow-x-hidden bg-[#090d16] text-slate-100 lg:h-screen lg:overflow-hidden">
      {/* Compact Top Navigation Bar */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-950 px-3 py-2 lg:h-11 lg:flex-nowrap lg:px-4 lg:py-0">
        {/* Left: Brand Title + Fleet Preset Switcher */}
        <div className="order-1 flex items-center gap-2">
          <h1 className="text-xs font-semibold tracking-tight text-white sm:text-sm">
            PlaneMod Pro
          </h1>
          <select
            aria-label="Aircraft Fleet Preset"
            value={config.presetId}
            onChange={(e) => applyPreset(e.target.value as PresetId)}
            className="cursor-pointer rounded border border-sky-500/35 bg-sky-500/15 px-2 py-0.5 text-[11px] font-medium text-sky-200 outline-none transition hover:border-sky-400/60 focus:border-sky-400"
          >
            {PRESET_IDS.map((id) => {
              const p = AIRCRAFT_PRESETS[id];
              return (
                <option key={id} value={id} className="bg-slate-900 text-slate-100">
                  {p.shortName} · {p.propulsionTag}
                </option>
              );
            })}
          </select>
        </div>

        {/* Center: View Switcher Pills */}
        <nav className="order-3 grid w-full grid-cols-3 items-center rounded-lg border border-slate-800 bg-slate-900 p-0.5 text-xs font-medium sm:order-2 sm:flex sm:w-auto">
          <button
            type="button"
            onClick={() => setView('cockpit')}
            className={`cursor-pointer rounded-md px-3 py-1 text-center transition ${
              view === 'cockpit'
                ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            3D Cockpit
          </button>
          <button
            type="button"
            onClick={() => setView('physics')}
            className={`cursor-pointer rounded-md px-3 py-1 text-center transition ${
              view === 'physics'
                ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Physics &amp; Formulas
          </button>
          <button
            type="button"
            onClick={() => setView('validation')}
            className={`cursor-pointer rounded-md px-3 py-1 text-center transition ${
              view === 'validation'
                ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Validation
          </button>
        </nav>

        {/* Right: Pin Ghost + Share Design + SI / IMP Unit Toggle */}
        <div className="order-2 flex flex-wrap items-center gap-1.5 sm:order-3 sm:gap-2">
          {pinnedGhost ? (
            <div className="flex items-center gap-1 rounded-md border border-cyan-500/45 bg-cyan-500/15 px-1.5 py-0.5 text-[11px] font-medium text-cyan-200 sm:px-2 sm:text-xs">
              <span className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-cyan-400" />
              <span className="max-w-[78px] truncate sm:max-w-none">
                Ghost: {pinnedGhost.label}
              </span>
              <button
                type="button"
                onClick={pinCurrentAsGhost}
                title="Re-pin current aircraft as Ghost"
                className="cursor-pointer rounded px-1 py-0.5 text-[10px] text-cyan-300 transition hover:bg-cyan-500/25 hover:text-white"
              >
                Re-pin
              </button>
              <button
                type="button"
                onClick={clearGhost}
                aria-label="Clear Ghost"
                title="Clear Ghost"
                className="cursor-pointer rounded px-1 py-0.5 text-[10px] text-slate-300 transition hover:bg-slate-800 hover:text-white"
              >
                ×
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={pinCurrentAsGhost}
              className="cursor-pointer rounded-md border border-cyan-500/35 bg-cyan-500/10 px-2 py-1 text-[11px] font-medium text-cyan-200 transition hover:border-cyan-400/60 hover:bg-cyan-500/20 sm:px-2.5 sm:text-xs"
            >
              Pin Ghost
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleShareDesign()}
            className={`cursor-pointer rounded-md border px-2 py-1 text-[11px] font-medium transition sm:px-2.5 sm:text-xs ${
              copied
                ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-300'
                : 'border-slate-700 bg-slate-900 text-slate-200 hover:border-sky-500/50 hover:bg-slate-800'
            }`}
          >
            {copied ? 'Copied!' : 'Share Design'}
          </button>

          <div className="flex rounded-md border border-slate-700 bg-slate-900 p-0.5 text-[11px] font-medium">
            <button
              type="button"
              onClick={() => setUnitSystem('si')}
              className={`cursor-pointer rounded px-2 py-0.5 transition ${
                unitSystem === 'si'
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              SI
            </button>
            <button
              type="button"
              onClick={() => setUnitSystem('imperial')}
              className={`cursor-pointer rounded px-2 py-0.5 transition ${
                unitSystem === 'imperial'
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              IMP
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace (unmounts 3D Canvas when viewing Physics/Validation so GPU usage drops to zero) */}
      {view === 'cockpit' ? (
        <div className="flex flex-col lg:grid lg:min-h-0 lg:flex-1 lg:grid-cols-[320px_1fr] lg:grid-rows-[1fr_auto] lg:overflow-hidden">
          <main className="relative h-[44vh] min-h-[280px] w-full shrink-0 lg:col-start-2 lg:row-start-1 lg:h-auto lg:min-h-0">
            <AircraftScene topLeftHud={<AlertBadges />} />
          </main>
          <div className="lg:col-start-2 lg:row-start-2 lg:min-w-0">
            <AnalyticsDeck
              mobileTab={mobileTab}
              onMobileTabChange={setMobileTab}
            />
          </div>
          <InputSidebar
            hiddenOnMobile={mobileTab !== 'controls'}
            className="lg:col-start-1 lg:row-span-2 lg:row-start-1"
          />
        </div>
      ) : view === 'physics' ? (
        <div className="min-w-0 flex-1 lg:min-h-0 lg:overflow-hidden">
          <PhysicsReferenceView />
        </div>
      ) : (
        <div className="min-w-0 flex-1 lg:min-h-0 lg:overflow-hidden">
          <ValidationView />
        </div>
      )}
    </div>
  );
}

export default App;
