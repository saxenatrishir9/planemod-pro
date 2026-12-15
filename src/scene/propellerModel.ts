import type { ViewMode } from '../store/useAircraftStore.ts';
import type {
  AircraftConfig,
  FlightState,
  PresetId,
  PropulsionType,
} from '../physics/types.ts';

/** Built-in blade pitch angle at 75% radius in `buildPropBladeGeometry` (34 - 20*0.75 = 19 deg). */
export const BASE_BLADE_PITCH_75_DEG = 19.0;

export interface PropVisualSpec {
  propBlades: number;
  tipRadius: number;
  scimitar: boolean;
  spinnerColor: string;
  spinnerMetalness: number;
  bladeColor: string;
  tipColor: string;
}

export interface PropellerDisplayState {
  visible: boolean;
  isConstantSpeed: boolean;
  /** Collective blade pitch angle at 75% radius [deg]. */
  beta75Deg: number;
  /** Local +Z blade twist offset [rad] relative to `buildPropBladeGeometry`. */
  twistOffsetRad: number;
  /** Visual shaft angular velocity [rad/s] clamped safely below 60 Hz stroboscopic aliasing. */
  omegaRadPerSec: number;
}

export function getPropVisualSpec(
  presetId: PresetId,
  propulsionType: PropulsionType,
): PropVisualSpec {
  const propBlades =
    propulsionType === 'glider'
      ? 0
      : presetId === 'sr22' || presetId === 'velis_electro'
        ? 3
        : 2;

  if (presetId === 'sr22') {
    return {
      propBlades,
      tipRadius: 0.94,
      scimitar: true,
      spinnerColor: '#cbd5e1',
      spinnerMetalness: 0.9,
      bladeColor: '#18181b',
      tipColor: '#e2e8f0',
    };
  }
  if (presetId === 'velis_electro') {
    return {
      propBlades,
      tipRadius: 0.69,
      scimitar: true,
      spinnerColor: '#f8fafc',
      spinnerMetalness: 0.18,
      bladeColor: '#1e293b',
      tipColor: '#10b981',
    };
  }
  return {
    propBlades,
    tipRadius: presetId === 'ask21' ? 0.72 : 0.88,
    scimitar: false,
    spinnerColor: '#e2e8f0',
    spinnerMetalness: 0.88,
    bladeColor: '#111827',
    tipColor: '#f8fafc',
  };
}

/**
 * Compute collective 75%-radius blade pitch and alias-free visual shaft rotation speed
 * for fixed-pitch / electric vs constant-speed governed propellers.
 */
export function computePropellerDisplayState(
  config: AircraftConfig,
  flight: FlightState,
  viewMode: ViewMode,
): PropellerDisplayState {
  if (config.propulsionType === 'glider') {
    return {
      visible: false,
      isConstantSpeed: false,
      beta75Deg: 0,
      twistOffsetRad: 0,
      omegaRadPerSec: 0,
    };
  }

  const presetId: PresetId = config.presetId ?? 'c172s';
  const spec = getPropVisualSpec(presetId, config.propulsionType);
  const diameter = 2.0 * spec.tipRadius;
  const nGovRevPerSec = 2500.0 / 60.0;
  const vTip75 = 0.75 * Math.PI * nGovRevPerSec * diameter;
  const radToDeg = 180.0 / Math.PI;

  if (config.propulsionType === 'constant_speed') {
    const betaRaw =
      Math.atan2(Math.max(0.0, flight.airspeed_ms), vTip75) * radToDeg + 6.0;
    const beta75Deg = Math.min(40.0, Math.max(14.0, betaRaw));
    // Constant-speed governor holds RPM rock-steady regardless of airspeed
    const omegaRadPerSec = viewMode === 'hangar' ? 4.2 : 19.5;
    return {
      visible: true,
      isConstantSpeed: true,
      beta75Deg,
      twistOffsetRad: ((beta75Deg - BASE_BLADE_PITCH_75_DEG) * Math.PI) / 180.0,
      omegaRadPerSec,
    };
  }

  // Fixed-pitch & electric: permanent blade pitch locked to design cruise speed
  const betaRaw =
    Math.atan2(Math.max(10.0, config.propDesignCruiseMs), vTip75) * radToDeg + 3.0;
  const beta75Deg = Math.min(28.0, Math.max(18.0, betaRaw));

  // Visual RPM varies smoothly with airspeed & power (lugs at low V, winds up at cruise)
  const vNorm = Math.min(1.0, Math.max(0.0, (flight.airspeed_ms - 15.0) / 85.0));
  const pRef = presetId === 'velis_electro' ? 57600.0 : 134226.0;
  const pRatio = Math.max(0.1, config.max_power_sl_w / pRef);
  const pNorm = Math.min(1.0, Math.max(0.0, (Math.pow(pRatio, 0.25) - 0.55) / 0.85));
  const loadFactor = 0.72 * vNorm + 0.28 * pNorm;
  const omegaRadPerSec =
    viewMode === 'hangar'
      ? 2.6 + loadFactor * 5.2
      : 10.5 + loadFactor * 14.0;

  return {
    visible: true,
    isConstantSpeed: false,
    beta75Deg,
    twistOffsetRad: ((beta75Deg - BASE_BLADE_PITCH_75_DEG) * Math.PI) / 180.0,
    omegaRadPerSec,
  };
}
