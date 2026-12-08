import { create } from 'zustand';
import { analyze } from '../physics/analyze.ts';
import { getAircraftPreset } from '../physics/presets.ts';
import {
  C172S_BASELINE_CONFIG,
  C172S_BASELINE_FLIGHT,
  INPUT_BOUNDS,
  clampInput,
  type AircraftConfig,
  type FlightState,
  type NumericInputKey,
  type PresetId,
  type SolverOutput,
} from '../physics/types.ts';
import type { UnitSystem } from '../ui/units.ts';
import { decodeDesignFromQuery } from '../ui/urlState.ts';

export interface AircraftStoreState {
  config: AircraftConfig;
  flight: FlightState;
  output: SolverOutput;
  unitSystem: UnitSystem;
  showCgNp: boolean;
  showLiftRibbon: boolean;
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

  setConfigField: (key, value) =>
    set((state) => {
      const clampedValue = clampConfigField(key, value);
      const nextConfig: AircraftConfig = {
        ...state.config,
        [key]: clampedValue,
      };
      return {
        config: nextConfig,
        output: analyze(nextConfig, state.flight),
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
