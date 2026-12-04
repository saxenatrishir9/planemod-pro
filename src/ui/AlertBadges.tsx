import { useAircraftStore } from '../store/useAircraftStore.ts';

interface AlertItem {
  id: string;
  label: string;
  tone: 'red' | 'amber' | 'green' | 'sky';
}

export function AlertBadges() {
  const config = useAircraftStore((s) => s.config);
  const output = useAircraftStore((s) => s.output);
  const flight = useAircraftStore((s) => s.flight);

  const isGlider = config.propulsionType === 'glider';
  const alerts: AlertItem[] = [];

  if (output.is_stalled || flight.airspeed_ms < output.v_stall_ms) {
    alerts.push({ id: 'stall', label: 'STALL WARNING', tone: 'red' });
  }

  if (output.static_margin < 0) {
    alerts.push({ id: 'unstable', label: 'UNSTABLE (SM < 0%)', tone: 'red' });
  } else if (output.static_margin < 0.05) {
    alerts.push({ id: 'marginal', label: 'MARGINAL STABILITY', tone: 'amber' });
  }

  if (isGlider) {
    alerts.push({
      id: 'glider',
      label: `UNPOWERED GLIDER · L/D ${output.ld_ratio.toFixed(1)}`,
      tone: 'sky',
    });
  } else if (output.roc_ms < 0) {
    alerts.push({
      id: 'power',
      label: 'INSUFFICIENT POWER (SINKING)',
      tone: 'amber',
    });
  }

  if (alerts.length === 0) {
    alerts.push({
      id: 'nominal',
      label: 'NOMINAL FLIGHT ENVELOPE',
      tone: 'green',
    });
  }

  return (
    <div className="pointer-events-none absolute top-2 left-2 z-10 flex max-w-[46%] flex-wrap items-center gap-1 sm:top-3 sm:left-3 sm:max-w-[55%] sm:gap-2">
      {alerts.map((a) => {
        const cls =
          a.tone === 'red'
            ? 'border-red-500/50 bg-red-950/85 text-red-200 shadow-[0_0_12px_rgba(239,68,68,0.25)]'
            : a.tone === 'amber'
              ? 'border-amber-500/50 bg-amber-950/85 text-amber-200 shadow-[0_0_12px_rgba(245,158,11,0.2)]'
              : a.tone === 'sky'
                ? 'border-sky-500/50 bg-sky-950/85 text-sky-200 shadow-[0_0_12px_rgba(56,189,248,0.2)]'
                : 'border-emerald-500/45 bg-emerald-950/80 text-emerald-200';
        const dot =
          a.tone === 'red'
            ? 'bg-red-400'
            : a.tone === 'amber'
              ? 'bg-amber-400'
              : a.tone === 'sky'
                ? 'bg-sky-400'
                : 'bg-emerald-400';

        return (
          <div
            key={a.id}
            className={`flex items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold tracking-wide backdrop-blur-md sm:gap-2 sm:px-2.5 sm:py-1 sm:text-[11px] ${cls}`}
          >
            <span className={`inline-block h-2 w-2 rounded-full ${dot}`} />
            <span>{a.label}</span>
          </div>
        );
      })}
    </div>
  );
}
