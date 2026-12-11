import { useState } from 'react';
import type { DesignGuardrail } from '../physics/types.ts';
import { useAircraftStore } from '../store/useAircraftStore.ts';
import { formatQuantity, type UnitSystem } from './units.ts';

interface AlertItem {
  id: string;
  label: string;
  detail?: string;
  tone: 'red' | 'amber' | 'green' | 'sky';
}

function formatGuardrailLabel(g: DesignGuardrail, unit: UnitSystem): string {
  const m = g.metricSi;
  if (m === undefined || !g.metricKind) {
    return g.title.toUpperCase();
  }
  switch (g.id) {
    case 'WINGTIP_GROUND_STRIKE':
      return `WINGTIP STRIKE (${formatQuantity(m, 'length', unit)})`;
    case 'FLAP_GROUND_STRIKE':
      return `FLAP STRIKE (${formatQuantity(m, 'length', unit)})`;
    case 'PROP_GROUND_STRIKE':
      return `PROP CLEARANCE (${formatQuantity(m, 'length', unit)})`;
    case 'FLAP_OVERSPEED':
      return `FLAP OVERSPEED (VFE ${formatQuantity(m, 'airspeed', unit)})`;
    case 'STRUCTURAL_AR_LIMIT':
      return `AR ${m.toFixed(1)} STRUCTURAL LIMIT`;
    case 'TAILSTRIKE_RISK':
      return `TAILSTRIKE RISK (${m.toFixed(1)}°)`;
    case 'OVER_STABLE':
      return `OVER-STABLE (SM ${(m * 100).toFixed(0)}%)`;
    case 'LOW_YAW_STABILITY':
      return `LOW YAW (Vv ${m.toFixed(3)})`;
    case 'SPIRAL_INSTABILITY':
      return `SPIRAL INSTABILITY (${m.toFixed(1)}°)`;
    case 'COMPRESSIBILITY_REGIME':
      return `MACH ${m.toFixed(2)} (> 0.50)`;
    case 'FUEL_VOLUME_EXCEEDED':
      return `FUEL > TANK (${formatQuantity(m, 'mass', unit)})`;
    default:
      return g.title.toUpperCase();
  }
}

export function AlertBadges() {
  const config = useAircraftStore((s) => s.config);
  const output = useAircraftStore((s) => s.output);
  const flight = useAircraftStore((s) => s.flight);
  const unitSystem = useAircraftStore((s) => s.unitSystem);
  const [expanded, setExpanded] = useState(false);

  const isGlider = config.propulsionType === 'glider';
  const criticals: AlertItem[] = [];
  const warnings: AlertItem[] = [];
  const infos: AlertItem[] = [];

  if (output.is_stalled || flight.airspeed_ms < output.v_stall_ms) {
    criticals.push({
      id: 'stall',
      label: 'STALL WARNING',
      detail: 'Angle of attack or airspeed is past wing stall boundary.',
      tone: 'red',
    });
  }

  if (output.static_margin < 0) {
    criticals.push({
      id: 'unstable',
      label: 'UNSTABLE (SM < 0%)',
      detail: 'Center of gravity is aft of the neutral point.',
      tone: 'red',
    });
  } else if (output.static_margin < 0.05) {
    warnings.push({
      id: 'marginal',
      label: 'MARGINAL STABILITY',
      detail: 'Static margin is below 5% MAC.',
      tone: 'amber',
    });
  }

  for (const g of output.guardrails) {
    const item: AlertItem = {
      id: g.id,
      label: formatGuardrailLabel(g, unitSystem),
      detail: g.detail,
      tone: g.severity === 'critical' ? 'red' : 'amber',
    };
    if (g.severity === 'critical') {
      criticals.push(item);
    } else {
      warnings.push(item);
    }
  }

  if (isGlider) {
    infos.push({
      id: 'glider',
      label: `UNPOWERED GLIDER · L/D ${output.ld_ratio.toFixed(1)}`,
      tone: 'sky',
    });
  } else if (output.roc_ms < 0) {
    warnings.push({
      id: 'power',
      label: 'INSUFFICIENT POWER (SINKING)',
      detail: 'Power required exceeds power available at current flight state.',
      tone: 'amber',
    });
  }

  const alerts: AlertItem[] = [...criticals, ...warnings, ...infos];
  if (alerts.length === 0) {
    alerts.push({
      id: 'nominal',
      label: 'NOMINAL FLIGHT ENVELOPE',
      tone: 'green',
    });
  }

  const maxVisible = 3;
  const hasOverflow = alerts.length > maxVisible;
  const visibleAlerts =
    expanded || !hasOverflow ? alerts : alerts.slice(0, maxVisible);
  const hiddenCount = alerts.length - maxVisible;

  return (
    <div className="pointer-events-none absolute top-2 left-2 z-10 flex max-w-[52%] flex-wrap items-center gap-1 sm:top-3 sm:left-3 sm:max-w-[58%] sm:gap-1.5">
      {visibleAlerts.map((a) => {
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
            title={a.detail}
            className={`pointer-events-auto flex items-center gap-1.5 whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[10px] font-semibold tracking-wide backdrop-blur-md sm:gap-2 sm:px-2.5 sm:py-1 sm:text-[11px] ${cls}`}
          >
            <span className={`inline-block h-2 w-2 shrink-0 rounded-full ${dot}`} />
            <span>{a.label}</span>
          </div>
        );
      })}

      {hasOverflow && (
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          title={alerts
            .slice(maxVisible)
            .map((a) => a.label)
            .join(' · ')}
          className="pointer-events-auto cursor-pointer whitespace-nowrap rounded-md border border-slate-600/70 bg-slate-900/90 px-2 py-0.5 text-[10px] font-semibold text-slate-200 backdrop-blur-md transition hover:border-slate-400 hover:text-white sm:px-2.5 sm:py-1 sm:text-[11px]"
        >
          {expanded ? 'Show less' : `+${hiddenCount} more`}
        </button>
      )}
    </div>
  );
}
