/**
 * URL ?cfg= query-string serializer & defensive deserializer.
 * Encodes only modified fields into URL-safe base64 and safely validates/clamps
 * all decoded values through INPUT_BOUNDS on startup.
 */

import { getAircraftPreset } from '../physics/presets.ts';
import {
  C172S_BASELINE_CONFIG,
  C172S_BASELINE_FLIGHT,
  FLAP_TYPES,
  INPUT_BOUNDS,
  MATERIAL_FACTORS,
  PRESET_IDS,
  PROPULSION_TYPES,
  TAIL_CONFIGS,
  WING_MOUNTS,
  clampInput,
  type AircraftConfig,
  type FlapType,
  type FlightState,
  type MaterialType,
  type NumericInputKey,
  type PresetId,
  type PropulsionType,
  type TailConfig,
  type WingMount,
} from '../physics/types.ts';
import type { UnitSystem } from './units.ts';

interface CompactPayload {
  c?: Partial<Record<keyof AircraftConfig, unknown>>;
  f?: Partial<Record<keyof FlightState, unknown>>;
  u?: unknown;
}

export interface DecodedDesignState {
  config: AircraftConfig;
  flight: FlightState;
  unitSystem: UnitSystem;
  isRestored: boolean;
}

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(b64Url: string): string {
  const b64 = b64Url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (b64.length % 4)) % 4;
  const padded = b64 + '='.repeat(padLen);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Encode changed aircraft config, flight state, and unit system into a URL-safe base64 token.
 */
export function encodeDesignToQuery(
  config: AircraftConfig,
  flight: FlightState,
  unitSystem: UnitSystem,
): string {
  const basePreset = getAircraftPreset(config.presetId);
  const diffConfig: Partial<AircraftConfig> = {};
  if (config.presetId !== 'c172s') {
    diffConfig.presetId = config.presetId;
  }
  (Object.keys(C172S_BASELINE_CONFIG) as Array<keyof AircraftConfig>).forEach((key) => {
    if (key === 'presetId') return;
    const val = config[key];
    if (val !== basePreset.config[key]) {
      (diffConfig as Record<string, unknown>)[key] = val;
    }
  });

  const diffFlight: Partial<FlightState> = {};
  (Object.keys(C172S_BASELINE_FLIGHT) as Array<keyof FlightState>).forEach((key) => {
    const val = flight[key];
    if (val !== basePreset.flight[key]) {
      diffFlight[key] = val;
    }
  });

  const payload: CompactPayload = {};
  if (Object.keys(diffConfig).length > 0) payload.c = diffConfig;
  if (Object.keys(diffFlight).length > 0) payload.f = diffFlight;
  if (unitSystem !== 'si') payload.u = unitSystem;

  return toBase64Url(JSON.stringify(payload));
}

/**
 * Safely decode ?cfg= from a query string (e.g. window.location.search).
 * Falls back cleanly to stock C172S on malformed, partial, or non-finite inputs.
 */
export function decodeDesignFromQuery(search: string): DecodedDesignState {
  const fallback = (): DecodedDesignState => ({
    config: { ...C172S_BASELINE_CONFIG },
    flight: { ...C172S_BASELINE_FLIGHT },
    unitSystem: 'si',
    isRestored: false,
  });

  try {
    const params = new URLSearchParams(search);
    const token = params.get('cfg');
    if (!token || token.trim().length === 0) {
      return fallback();
    }

    const raw = JSON.parse(fromBase64Url(token.trim())) as unknown;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return fallback();
    }

    const payload = raw as CompactPayload;
    const rawPreset =
      payload.c && typeof payload.c === 'object' && !Array.isArray(payload.c)
        ? (payload.c as Record<string, unknown>).presetId
        : undefined;
    const validPresetId: PresetId =
      typeof rawPreset === 'string' &&
      (PRESET_IDS as readonly string[]).includes(rawPreset)
        ? (rawPreset as PresetId)
        : 'c172s';

    const basePreset = getAircraftPreset(validPresetId);
    const config: AircraftConfig = { ...basePreset.config };
    const flight: FlightState = { ...basePreset.flight };
    let unitSystem: UnitSystem = 'si';

    if (payload.c && typeof payload.c === 'object' && !Array.isArray(payload.c)) {
      const cObj = payload.c as Record<string, unknown>;
      for (const key of Object.keys(C172S_BASELINE_CONFIG) as Array<keyof AircraftConfig>) {
        if (!(key in cObj)) continue;
        const val = cObj[key];

        if (key === 'presetId') {
          if (
            typeof val === 'string' &&
            (PRESET_IDS as readonly string[]).includes(val)
          ) {
            config.presetId = val as PresetId;
          }
        } else if (key === 'wingMount') {
          if (
            typeof val === 'string' &&
            (WING_MOUNTS as readonly string[]).includes(val)
          ) {
            config.wingMount = val as WingMount;
          }
        } else if (key === 'tailConfig') {
          if (
            typeof val === 'string' &&
            (TAIL_CONFIGS as readonly string[]).includes(val)
          ) {
            config.tailConfig = val as TailConfig;
          }
        } else if (key === 'naca_code') {
          if (typeof val === 'string' && /^\d{4}$/.test(val.trim())) {
            config.naca_code = val.trim();
          }
        } else if (key === 'material') {
          if (typeof val === 'string' && val in MATERIAL_FACTORS) {
            config.material = val as MaterialType;
          }
        } else if (key === 'flapType') {
          if (
            typeof val === 'string' &&
            (FLAP_TYPES as readonly string[]).includes(val)
          ) {
            config.flapType = val as FlapType;
          }
        } else if (key === 'propulsionType') {
          if (
            typeof val === 'string' &&
            (PROPULSION_TYPES as readonly string[]).includes(val)
          ) {
            config.propulsionType = val as PropulsionType;
          }
        } else if (key === 'retractable_gear') {
          if (typeof val === 'boolean') {
            config.retractable_gear = val;
          }
        } else if (key in INPUT_BOUNDS) {
          if (typeof val === 'number' && Number.isFinite(val)) {
            (config as unknown as Record<string, number>)[key] = clampInput(
              key as NumericInputKey,
              val,
            );
          }
        }
      }
    }

    if (payload.f && typeof payload.f === 'object' && !Array.isArray(payload.f)) {
      const fObj = payload.f as Record<string, unknown>;
      for (const key of Object.keys(C172S_BASELINE_FLIGHT) as Array<keyof FlightState>) {
        if (!(key in fObj)) continue;
        const val = fObj[key];
        if (typeof val === 'number' && Number.isFinite(val)) {
          flight[key] = clampInput(key, val);
        }
      }
    }

    if (payload.u === 'si' || payload.u === 'imperial') {
      unitSystem = payload.u;
    }

    return { config, flight, unitSystem, isRestored: true };
  } catch {
    return fallback();
  }
}
