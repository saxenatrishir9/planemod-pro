import { useEffect, useRef, useState } from 'react';
import { AircraftScene } from './scene/AircraftScene.tsx';
import { useAircraftStore } from './store/useAircraftStore.ts';
import { AlertBadges } from './ui/AlertBadges.tsx';
import { AnalyticsDeck } from './ui/AnalyticsDeck.tsx';
import { InputSidebar } from './ui/InputSidebar.tsx';
import { PhysicsReferenceView } from './ui/PhysicsReferenceView.tsx';
import { encodeDesignToQuery } from './ui/urlState.ts';

type WorkspaceView = 'cockpit' | 'physics';

export function App() {
  const [view, setView] = useState<WorkspaceView>('cockpit');
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  const config = useAircraftStore((s) => s.config);
  const flight = useAircraftStore((s) => s.flight);
  const unitSystem = useAircraftStore((s) => s.unitSystem);
  const setUnitSystem = useAircraftStore((s) => s.setUnitSystem);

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
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#090d16] text-slate-100">
      {/* Compact Top Navigation Bar */}
      <header className="flex h-11 shrink-0 items-center justify-between border-b border-slate-800 bg-slate-950 px-4">
        {/* Left: Brand Title */}
        <div className="flex items-center gap-2.5">
          <h1 className="text-sm font-semibold tracking-tight text-white">
            OpenVSP-Lite
          </h1>
          <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-300 ring-1 ring-sky-500/30">
            C172S
          </span>
        </div>

        {/* Center: View Switcher Pills */}
        <nav className="flex items-center rounded-lg border border-slate-800 bg-slate-900 p-0.5 text-xs font-medium">
          <button
            type="button"
            onClick={() => setView('cockpit')}
            className={`cursor-pointer rounded-md px-3 py-1 transition ${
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
            className={`cursor-pointer rounded-md px-3 py-1 transition ${
              view === 'physics'
                ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Physics &amp; Formulas
          </button>
        </nav>

        {/* Right: Share Design + SI / IMP Unit Toggle */}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void handleShareDesign()}
            className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium transition ${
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

      {/* Main Workspace (unmounts 3D Canvas when viewing Physics & Formulas so GPU usage drops to zero) */}
      {view === 'cockpit' ? (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <InputSidebar />
          <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
            <main className="relative min-h-0 flex-1">
              <AlertBadges />
              <AircraftScene />
            </main>
            <AnalyticsDeck />
          </div>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-hidden">
          <PhysicsReferenceView />
        </div>
      )}
    </div>
  );
}

export default App;
