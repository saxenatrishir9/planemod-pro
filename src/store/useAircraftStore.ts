import { create } from 'zustand';
import {
  analyze,
  sweepDragPolar,
  sweepPowerCurve,
} from '../physics/analyze.ts';
import { getAircraftPreset } from '../physics/presets.ts';
import {
  C172S_BASELINE_CONFIG,
  C172S_BASELINE_FLIGHT,
  INPUT_BOUNDS,
  clampInput,
  type AircraftConfig,
  type DragPolarPoint,
  type FlightState,
  type NumericInputKey,
  type PowerCurvePoint,
  type PresetId,
  type SolverOutput,
} from '../physics/types.ts';
import type { UnitSystem } from '../ui/units.ts';
import { decodeDesignFromQuery } from '../ui/urlState.ts';

export type ViewMode = 'hangar' | 'flight';

export interface PinnedGhostSnapshot {
  config: AircraftConfig;
  flight: FlightState;
  output: SolverOutput;
  polarPoints: DragPolarPoint[];
  powerPoints: PowerCurvePoint[];
  label: string;
}

export interface AircraftStoreState {
  config: AircraftConfig;
  flight: FlightState;
  output: SolverOutput;
  unitSystem: UnitSystem;
  showCgNp: boolean;
  showLiftRibbon: boolean;
  viewMode: ViewMode;
  pinnedGhost: PinnedGhostSnapshot | null;
  setConfigField: <K extends keyof AircraftConfig>(
    key: K,
    value: AircraftConfig[K],
  ) => void;
  setFlightField: <K extends keyof FlightState>(
    key: K,
    value: FlightState[K],
  ) => void;
  setUnitSystem: (unitSystem: UnitSystem) => void;
  setShowCgNp: (show: boolean) => void;
  setShowLiftRibbon: (show: boolean) => void;
  setViewMode: (viewMode: ViewMode) => void;
  pinCurrentAsGhost: () => void;
  clearGhost: () => void;
  applyPreset: (presetId: PresetId) => void;
  resetToBaseline: () => void;
}

function clampConfigField<K extends keyof AircraftConfig>(
  key: K,
  value: AircraftConfig[K],
): AircraftConfig[K] {
  if (typeof value === 'number' && key in INPUT_BOUNDS) {
    return clampInput(key as NumericInputKey, value) as AircraftConfig[K];
  }
  return value;
}

function clampFlightField<K extends keyof FlightState>(
  key: K,
  value: FlightState[K],
): FlightState[K] {
  if (typeof value === 'number' && key in INPUT_BOUNDS) {
    return clampInput(key as NumericInputKey, value) as FlightState[K];
  }
  return value;
}

const initialDesign =
  typeof window !== 'undefined'
    ? decodeDesignFromQuery(window.location.search)
    : {
        config: { ...C172S_BASELINE_CONFIG },
        flight: { ...C172S_BASELINE_FLIGHT },
        unitSystem: 'si' as UnitSystem,
      };

export const useAircraftStore = create<AircraftStoreState>((set) => ({
  config: initialDesign.config,
  flight: initialDesign.flight,
  output: analyze(initialDesign.config, initialDesign.flight),
  unitSystem: initialDesign.unitSystem,
  showCgNp: true,
  showLiftRibbon: true,
  viewMode: 'hangar',
  pinnedGhost: null,

  setConfigField: (key, value) =>
    set((state) => {
      const clampedValue = clampConfigField(key, value);
      const nextConfig: AircraftConfig = {
        ...state.config,
        [key]: clampedValue,
      };
      // Auto-switch to airborne Flight Mode when user retracts gear
      const nextViewMode =
        key === 'retractable_gear' && value === true
          ? 'flight'
          : state.viewMode;
      return {
        config: nextConfig,
        output: analyze(nextConfig, state.flight),
        viewMode: nextViewMode,
      };
    }),

  setFlightField: (key, value) =>
    set((state) => {
      const clampedValue = clampFlightField(key, value);
      const nextFlight: FlightState = {
        ...state.flight,
        [key]: clampedValue,
      };
      return {
        flight: nextFlight,
        output: analyze(state.config, nextFlight),
      };
    }),

  setUnitSystem: (unitSystem) => set({ unitSystem }),
  setShowCgNp: (showCgNp) => set({ showCgNp }),
  setShowLiftRibbon: (showLiftRibbon) => set({ showLiftRibbon }),
  setViewMode: (viewMode) => set({ viewMode }),

  pinCurrentAsGhost: () =>
    set((state) => {
      const configSnap: AircraftConfig = { ...state.config };
      const flightSnap: FlightState = { ...state.flight };
      const outputSnap: SolverOutput = {
        ...state.output,
        atmosphere: { ...state.output.atmosphere },
        wing: { ...state.output.wing },
        weights: { ...state.output.weights },
        spanwise_y_m: [...state.output.spanwise_y_m],
        spanwise_cl: [...state.output.spanwise_cl],
        spanwise_chord_m: [...state.output.spanwise_chord_m],
        guardrails: [...state.output.guardrails],
      };
      const polarPoints = sweepDragPolar(configSnap, flightSnap, -4, 16, 21);
      const powerPoints = sweepPowerCurve(
        configSnap,
        flightSnap,
        undefined,
        95,
        25,
      );
      const label = getAircraftPreset(configSnap.presetId).shortName;

      return {
        pinnedGhost: {
          config: configSnap,
          flight: flightSnap,
          output: outputSnap,
          polarPoints,
          powerPoints,
          label,
        },
      };
    }),

  clearGhost: () => set({ pinnedGhost: null }),

  applyPreset: (presetId) =>
    set(() => {
      const preset = getAircraftPreset(presetId);
      const config = { ...preset.config };
      const flight = { ...preset.flight };
      return {
        config,
        flight,
        output: analyze(config, flight),
      };
    }),

  resetToBaseline: () =>
    set((state) => {
      const preset = getAircraftPreset(state.config.presetId);
      const config = { ...preset.config };
      const flight = { ...preset.flight };
      return {
        config,
        flight,
        output: analyze(config, flight),
      };
    }),
}));
