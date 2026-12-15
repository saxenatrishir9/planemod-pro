import { useState } from 'react';
import { getAircraftPreset } from '../physics/presets.ts';
import {
  INPUT_BOUNDS,
  type FlapType,
  type MaterialType,
  type NumericInputKey,
  type PropulsionType,
  type TailConfig,
  type WingMount,
} from '../physics/types.ts';
import { computePropellerDisplayState } from '../scene/propellerModel.ts';
import { useAircraftStore } from '../store/useAircraftStore.ts';
import {
  fromDisplay,
  toDisplay,
  unitLabel,
  type QuantityKind,
} from './units.ts';

type TabId = 'wing' | 'body' | 'power' | 'flight';

const TABS: { id: TabId; label: string }[] = [
  { id: 'wing', label: 'Wing' },
  { id: 'body', label: 'Body & Tail' },
  { id: 'power', label: 'Power & Wt' },
  { id: 'flight', label: 'Flight' },
];

const NACA_PRESETS = [
  { code: '2412', label: 'NACA 2412 (C172S Stock)', tc: 0.12 },
  { code: '0012', label: 'NACA 0012 (Symmetric)', tc: 0.12 },
  { code: '4412', label: 'NACA 4412 (High Camber)', tc: 0.12 },
  { code: '2415', label: 'NACA 2415 (Thick Root)', tc: 0.15 },
  { code: '2312', label: 'NACA 2312 (Forward Camber)', tc: 0.12 },
];

const MATERIAL_OPTIONS: { id: MaterialType; label: string }[] = [
  { id: 'aluminum', label: 'Aluminum (1.00×)' },
  { id: 'cfrp', label: 'CFRP Composite (0.85×)' },
  { id: 'fiberglass', label: 'Fiberglass (0.93×)' },
  { id: 'wood_fabric', label: 'Wood & Fabric (1.10×)' },
];

const FLAP_TYPE_OPTIONS: { id: FlapType; label: string }[] = [
  { id: 'plain', label: 'Plain' },
  { id: 'slotted', label: 'Slotted' },
  { id: 'fowler', label: 'Fowler' },
];

const FLAP_DETENTS = [0, 10, 20, 30] as const;

const PROPULSION_OPTIONS: { id: PropulsionType; label: string }[] = [
  { id: 'fixed_pitch', label: 'Fixed-Pitch' },
  { id: 'constant_speed', label: 'Const-Speed' },
  { id: 'electric', label: 'Electric' },
  { id: 'glider', label: 'Glider' },
];

interface UnitSliderProps {
  id: string;
  label: string;
  boundKey: NumericInputKey;
  valueSI: number;
  kind: QuantityKind;
  decimals?: number;
  valueTag?: string;
  onChangeSI: (valSI: number) => void;
}

function UnitSlider({
  id,
  label,
  boundKey,
  valueSI,
  kind,
  decimals = 2,
  valueTag,
  onChangeSI,
}: UnitSliderProps) {
  const unitSystem = useAircraftStore((s) => s.unitSystem);
  const bounds = INPUT_BOUNDS[boundKey];
  const minDisp = toDisplay(bounds.min, kind, unitSystem);
  const maxDisp = toDisplay(bounds.max, kind, unitSystem);
  const valDisp = toDisplay(valueSI, kind, unitSystem);
  const unit = unitLabel(kind, unitSystem);
  const stepDisp = (maxDisp - minDisp) / 250;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <label htmlFor={id} className="font-medium text-slate-300">
          {label}
        </label>
        <span className="flex items-center gap-1.5 font-mono text-sky-300">
          <span>
            {valDisp.toFixed(decimals)}
            {unit ? ` ${unit}` : ''}
          </span>
          {valueTag && (
            <span className="rounded bg-sky-500/15 px-1 py-0.5 text-[9px] font-semibold tracking-wider text-sky-300 ring-1 ring-sky-500/35">
              {valueTag}
            </span>
          )}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={minDisp}
        max={maxDisp}
        step={stepDisp}
        value={valDisp}
        onChange={(e) =>
          onChangeSI(fromDisplay(Number(e.target.value), kind, unitSystem))
        }
        className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-800 accent-sky-400"
      />
      <div className="flex justify-between text-[10px] text-slate-500">
        <span>
          {minDisp.toFixed(decimals === 0 ? 0 : 1)}
          {unit ? ` ${unit}` : ''}
        </span>
        <span>
          {maxDisp.toFixed(decimals === 0 ? 0 : 1)}
          {unit ? ` ${unit}` : ''}
        </span>
      </div>
    </div>
  );
}

interface InputSidebarProps {
  className?: string;
  hiddenOnMobile?: boolean;
}

export function InputSidebar({
  className = '',
  hiddenOnMobile = false,
}: InputSidebarProps) {
  const [activeTab, setActiveTab] = useState<TabId>('wing');
  const config = useAircraftStore((s) => s.config);
  const flight = useAircraftStore((s) => s.flight);
  const viewMode = useAircraftStore((s) => s.viewMode);
  const setConfigField = useAircraftStore((s) => s.setConfigField);
  const setFlightField = useAircraftStore((s) => s.setFlightField);
  const resetToBaseline = useAircraftStore((s) => s.resetToBaseline);
  const propDisplay = computePropellerDisplayState(config, flight, viewMode);

  return (
    <aside
      className={`${hiddenOnMobile ? 'hidden lg:flex' : 'flex'} w-full shrink-0 flex-col border-t border-slate-800 bg-slate-950/95 lg:h-full lg:w-[320px] lg:border-t-0 lg:border-r ${className}`}
    >
      {/* 4 Input Tabs */}
      <div className="grid grid-cols-4 gap-1 border-b border-slate-800 bg-slate-900/50 p-1.5">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            className={`cursor-pointer rounded px-1.5 py-1.5 text-[11px] font-medium transition ${
              activeTab === t.id
                ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40'
                : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Scrollable Tab Controls */}
      <div className="space-y-4 px-4 py-4 lg:flex-1 lg:overflow-y-auto">
        {activeTab === 'wing' && (
          <>
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-slate-300">
                Wing Mount
              </span>
              <div className="grid grid-cols-3 gap-1 rounded-md border border-slate-800 bg-slate-900/70 p-1">
                {(['high', 'mid', 'low'] as WingMount[]).map((mount) => (
                  <button
                    key={mount}
                    type="button"
                    onClick={() => setConfigField('wingMount', mount)}
                    className={`cursor-pointer rounded px-2 py-1 text-[11px] font-medium transition ${
                      config.wingMount === mount
                        ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40'
                        : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
                    }`}
                  >
                    {mount === 'high' ? 'High' : mount === 'mid' ? 'Mid' : 'Low'}
                  </button>
                ))}
              </div>
            </div>
            <UnitSlider
              id="span"
              label="Wingspan"
              boundKey="span_m"
              valueSI={config.span_m}
              kind="length"
              decimals={2}
              onChangeSI={(v) => setConfigField('span_m', v)}
            />
            <UnitSlider
              id="area"
              label="Wing Area"
              boundKey="area_m2"
              valueSI={config.area_m2}
              kind="area"
              decimals={2}
              onChangeSI={(v) => setConfigField('area_m2', v)}
            />
            <UnitSlider
              id="taper"
              label="Taper Ratio"
              boundKey="taper_ratio"
              valueSI={config.taper_ratio}
              kind="ratio"
              decimals={2}
              onChangeSI={(v) => setConfigField('taper_ratio', v)}
            />
            <UnitSlider
              id="sweep"
              label="Quarter-Chord Sweep"
              boundKey="sweep_qc_deg"
              valueSI={config.sweep_qc_deg}
              kind="angle"
              decimals={1}
              onChangeSI={(v) => setConfigField('sweep_qc_deg', v)}
            />
            <UnitSlider
              id="dihedral"
              label="Dihedral"
              boundKey="dihedral_deg"
              valueSI={config.dihedral_deg}
              kind="angle"
              decimals={1}
              onChangeSI={(v) => setConfigField('dihedral_deg', v)}
            />
            <div className="space-y-1.5">
              <label
                htmlFor="naca-select"
                className="block text-xs font-medium text-slate-300"
              >
                Airfoil Section
              </label>
              <select
                id="naca-select"
                value={config.naca_code}
                onChange={(e) => {
                  const preset = NACA_PRESETS.find(
                    (p) => p.code === e.target.value,
                  );
                  setConfigField('naca_code', e.target.value);
                  if (preset) {
                    setConfigField('thickness_ratio', preset.tc);
                  }
                }}
                className="w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-sky-400"
              >
                {NACA_PRESETS.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.label}
                  </option>
                ))}
              </select>
              <p className="text-[10px] leading-snug text-slate-400">
                {getAircraftPreset(config.presetId).airfoilProxyNote}
              </p>
            </div>
            <UnitSlider
              id="x-le-root"
              label="Wing Root X"
              boundKey="x_le_root_m"
              valueSI={config.x_le_root_m}
              kind="length"
              decimals={2}
              onChangeSI={(v) => setConfigField('x_le_root_m', v)}
            />

            {/* High-Lift Flaps Controls */}
            <div className="space-y-3 rounded-lg border border-slate-800 bg-slate-900/55 p-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold tracking-wider text-slate-300 uppercase">
                  High-Lift Flaps
                </span>
                <span className="font-mono text-[11px] text-sky-300">
                  {config.flapDeflectionDeg.toFixed(0)}°
                </span>
              </div>

              <div className="grid grid-cols-3 gap-1 rounded-md border border-slate-800 bg-slate-950 p-0.5">
                {FLAP_TYPE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setConfigField('flapType', opt.id)}
                    className={`cursor-pointer rounded px-1.5 py-1 text-[11px] font-medium transition ${
                      config.flapType === opt.id
                        ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <UnitSlider
                id="flap-deflection"
                label="Deflection"
                boundKey="flapDeflectionDeg"
                valueSI={config.flapDeflectionDeg}
                kind="angle"
                decimals={0}
                onChangeSI={(v) => setConfigField('flapDeflectionDeg', v)}
              />

              <div className="grid grid-cols-4 gap-1">
                {FLAP_DETENTS.map((deg) => (
                  <button
                    key={deg}
                    type="button"
                    onClick={() => setConfigField('flapDeflectionDeg', deg)}
                    className={`cursor-pointer rounded border py-1 font-mono text-[11px] transition ${
                      Math.abs(config.flapDeflectionDeg - deg) < 0.5
                        ? 'border-sky-500/50 bg-sky-500/20 text-sky-300'
                        : 'border-slate-800 bg-slate-950/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    {deg}°
                  </button>
                ))}
              </div>

              <UnitSlider
                id="flap-span"
                label="Span Fraction"
                boundKey="flapSpanFraction"
                valueSI={config.flapSpanFraction}
                kind="percent"
                decimals={0}
                onChangeSI={(v) => setConfigField('flapSpanFraction', v)}
              />

              <UnitSlider
                id="flap-chord"
                label="Chord Ratio"
                boundKey="flapChordRatio"
                valueSI={config.flapChordRatio}
                kind="percent"
                decimals={0}
                onChangeSI={(v) => setConfigField('flapChordRatio', v)}
              />
            </div>
          </>
        )}

        {activeTab === 'body' && (
          <>
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-slate-300">
                Empennage Layout
              </span>
              <div className="grid grid-cols-2 gap-1 rounded-md border border-slate-800 bg-slate-900/70 p-1">
                {(['conventional', 't_tail'] as TailConfig[]).map((tail) => (
                  <button
                    key={tail}
                    type="button"
                    onClick={() => setConfigField('tailConfig', tail)}
                    className={`cursor-pointer rounded px-2 py-1 text-[11px] font-medium transition ${
                      config.tailConfig === tail
                        ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40'
                        : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
                    }`}
                  >
                    {tail === 'conventional' ? 'Conventional' : 'T-Tail'}
                  </button>
                ))}
              </div>
            </div>
            <UnitSlider
              id="fus-len"
              label="Fuselage Length"
              boundKey="fuselage_length_m"
              valueSI={config.fuselage_length_m}
              kind="length"
              decimals={2}
              onChangeSI={(v) => setConfigField('fuselage_length_m', v)}
            />
            <UnitSlider
              id="fus-dia"
              label="Fuselage Diameter"
              boundKey="fuselage_diameter_m"
              valueSI={config.fuselage_diameter_m}
              kind="length"
              decimals={2}
              onChangeSI={(v) => setConfigField('fuselage_diameter_m', v)}
            />
            <UnitSlider
              id="h-area"
              label="H-Tail Area"
              boundKey="h_area_m2"
              valueSI={config.h_area_m2}
              kind="area"
              decimals={2}
              onChangeSI={(v) => setConfigField('h_area_m2', v)}
            />
            <UnitSlider
              id="h-span"
              label="H-Tail Span"
              boundKey="h_span_m"
              valueSI={config.h_span_m}
              kind="length"
              decimals={2}
              onChangeSI={(v) => setConfigField('h_span_m', v)}
            />
            <UnitSlider
              id="h-arm"
              label="H-Tail Moment Arm"
              boundKey="h_arm_m"
              valueSI={config.h_arm_m}
              kind="length"
              decimals={2}
              onChangeSI={(v) => setConfigField('h_arm_m', v)}
            />
            <UnitSlider
              id="v-area"
              label="V-Tail Area"
              boundKey="v_area_m2"
              valueSI={config.v_area_m2}
              kind="area"
              decimals={2}
              onChangeSI={(v) => setConfigField('v_area_m2', v)}
            />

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
          </>
        )}

        {activeTab === 'power' && (
          <>
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-slate-300">
                Propulsion Mode
              </span>
              <div className="grid grid-cols-2 gap-1 rounded-md border border-slate-800 bg-slate-900/70 p-1">
                {PROPULSION_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setConfigField('propulsionType', opt.id)}
                    className={`cursor-pointer rounded px-2 py-1.5 text-[11px] font-medium transition ${
                      config.propulsionType === opt.id
                        ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40'
                        : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {propDisplay.visible && (
              <div className="flex items-center justify-between rounded-md border border-slate-800 bg-slate-900/60 px-2.5 py-1.5 text-[11px]">
                <span className="font-medium text-slate-400">Blade Pitch (75% R)</span>
                <span className="font-mono font-semibold text-sky-300">
                  {propDisplay.beta75Deg.toFixed(1)}°{' '}
                  <span className="text-[10px] font-normal text-slate-400">
                    ({propDisplay.isConstantSpeed ? 'Governor Auto' : 'Locked Fixed'})
                  </span>
                </span>
              </div>
            )}

            {config.propulsionType !== 'glider' && (
              <>
                <UnitSlider
                  id="power-sl"
                  label="Max SL Power"
                  boundKey="max_power_sl_w"
                  valueSI={config.max_power_sl_w}
                  kind="power"
                  decimals={1}
                  onChangeSI={(v) => setConfigField('max_power_sl_w', v)}
                />
                <UnitSlider
                  id="prop-eff"
                  label="Propeller Efficiency"
                  boundKey="prop_efficiency"
                  valueSI={config.prop_efficiency}
                  kind="ratio"
                  decimals={2}
                  onChangeSI={(v) => setConfigField('prop_efficiency', v)}
                />
              </>
            )}

            {(config.propulsionType === 'fixed_pitch' ||
              config.propulsionType === 'constant_speed') && (
              <UnitSlider
                id="prop-cruise"
                label="Design Cruise Speed"
                boundKey="propDesignCruiseMs"
                valueSI={config.propDesignCruiseMs}
                kind="airspeed"
                decimals={1}
                onChangeSI={(v) => setConfigField('propDesignCruiseMs', v)}
              />
            )}

            {config.propulsionType === 'electric' && (
              <div className="space-y-3 rounded-lg border border-slate-800 bg-slate-900/55 p-3">
                <div className="text-[11px] font-semibold tracking-wider text-slate-300 uppercase">
                  Battery Pack
                </div>
                <UnitSlider
                  id="battery-mass"
                  label="Battery Mass"
                  boundKey="batteryMassKg"
                  valueSI={config.batteryMassKg}
                  kind="mass"
                  decimals={0}
                  onChangeSI={(v) => setConfigField('batteryMassKg', v)}
                />
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label
                      htmlFor="battery-wh"
                      className="font-medium text-slate-300"
                    >
                      Specific Energy
                    </label>
                    <span className="font-mono text-sky-300">
                      {config.batteryWhPerKg.toFixed(0)} Wh/kg
                    </span>
                  </div>
                  <input
                    id="battery-wh"
                    type="range"
                    min={INPUT_BOUNDS.batteryWhPerKg.min}
                    max={INPUT_BOUNDS.batteryWhPerKg.max}
                    step={5}
                    value={config.batteryWhPerKg}
                    onChange={(e) =>
                      setConfigField('batteryWhPerKg', Number(e.target.value))
                    }
                    className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-800 accent-sky-400"
                  />
                  <div className="flex justify-between text-[10px] text-slate-500">
                    <span>{INPUT_BOUNDS.batteryWhPerKg.min} Wh/kg</span>
                    <span>{INPUT_BOUNDS.batteryWhPerKg.max} Wh/kg</span>
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="material-select"
                className="block text-xs font-medium text-slate-300"
              >
                Structural Material
              </label>
              <select
                id="material-select"
                value={config.material}
                onChange={(e) =>
                  setConfigField('material', e.target.value as MaterialType)
                }
                className="w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-sky-400"
              >
                {MATERIAL_OPTIONS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <UnitSlider
              id="payload"
              label="Payload Mass"
              boundKey="payload_mass_kg"
              valueSI={config.payload_mass_kg}
              kind="mass"
              decimals={0}
              onChangeSI={(v) => setConfigField('payload_mass_kg', v)}
            />
            {(config.propulsionType === 'fixed_pitch' ||
              config.propulsionType === 'constant_speed') && (
              <UnitSlider
                id="fuel"
                label="Fuel Mass"
                boundKey="fuel_mass_kg"
                valueSI={config.fuel_mass_kg}
                kind="mass"
                decimals={0}
                onChangeSI={(v) => setConfigField('fuel_mass_kg', v)}
              />
            )}
            <UnitSlider
              id="xcg"
              label="CG Position (x_cg)"
              boundKey="x_cg_m"
              valueSI={config.x_cg_m}
              kind="length"
              decimals={2}
              onChangeSI={(v) => setConfigField('x_cg_m', v)}
            />
          </>
        )}

        {activeTab === 'flight' && (
          <>
            <UnitSlider
              id="altitude"
              label="Altitude (ISA MSL)"
              boundKey="altitude_m"
              valueSI={flight.altitude_m}
              kind="altitude"
              decimals={0}
              valueTag={flight.altitude_m < 0.15 ? 'SL' : undefined}
              onChangeSI={(v) => setFlightField('altitude_m', v)}
            />
            <UnitSlider
              id="airspeed"
              label="True Airspeed"
              boundKey="airspeed_ms"
              valueSI={flight.airspeed_ms}
              kind="airspeed"
              decimals={1}
              onChangeSI={(v) => setFlightField('airspeed_ms', v)}
            />
            <UnitSlider
              id="alpha"
              label="Angle of Attack (α)"
              boundKey="alpha_deg"
              valueSI={flight.alpha_deg}
              kind="angle"
              decimals={1}
              onChangeSI={(v) => setFlightField('alpha_deg', v)}
            />
          </>
        )}
      </div>

      {/* Footer Reset Button */}
      <div className="border-t border-slate-800 p-3">
        <button
          type="button"
          onClick={resetToBaseline}
          className="w-full cursor-pointer rounded-md border border-slate-700 bg-slate-800/80 px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-700 hover:text-white"
        >
          Reset to {getAircraftPreset(config.presetId).shortName} Baseline
        </button>
      </div>
    </aside>
  );
}
