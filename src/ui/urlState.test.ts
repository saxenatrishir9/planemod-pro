import { describe, expect, it } from 'vitest';
import { AIRCRAFT_PRESETS } from '../physics/presets.ts';
import {
  C172S_BASELINE_CONFIG,
  C172S_BASELINE_FLIGHT,
  INPUT_BOUNDS,
  type AircraftConfig,
  type FlightState,
} from '../physics/types.ts';
import { decodeDesignFromQuery, encodeDesignToQuery } from './urlState.ts';

describe('URL ?cfg= State Serialization', () => {
  it('round-trips modified config, flight state, and unit system faithfully', () => {
    const customConfig: AircraftConfig = {
      ...C172S_BASELINE_CONFIG,
      span_m: 15.4,
      sweep_qc_deg: 22.5,
      retractable_gear: true,
      material: 'cfrp',
      naca_code: '4412',
      thickness_ratio: 0.12,
      h_area_m2: 4.1,
    };
    const customFlight: FlightState = {
      altitude_m: 3500,
      airspeed_ms: 72.5,
      alpha_deg: 4.5,
    };

    const token = encodeDesignToQuery(customConfig, customFlight, 'imperial');
    expect(token).not.toMatch(/[+/=]/);

    const decoded = decodeDesignFromQuery(`?cfg=${token}`);
    expect(decoded.isRestored).toBe(true);
    expect(decoded.unitSystem).toBe('imperial');
    expect(decoded.config).toEqual(customConfig);
    expect(decoded.flight).toEqual(customFlight);
  });

  it('keeps baseline URL token compact and restores defaults for empty search', () => {
    const token = encodeDesignToQuery(
      C172S_BASELINE_CONFIG,
      C172S_BASELINE_FLIGHT,
      'si',
    );
    expect(token.length).toBeLessThan(12);

    const emptyDecoded = decodeDesignFromQuery('');
    expect(emptyDecoded.isRestored).toBe(false);
    expect(emptyDecoded.config).toEqual(C172S_BASELINE_CONFIG);
    expect(emptyDecoded.flight).toEqual(C172S_BASELINE_FLIGHT);
    expect(emptyDecoded.unitSystem).toBe('si');
  });

  it('clamps out-of-range overrides and applies partial overrides cleanly', () => {
    const partialPayload = {
      c: {
        span_m: 9999,
        sweep_qc_deg: -500,
        retractable_gear: true,
      },
      f: {
        altitude_m: -200,
      },
    };
    const token = btoa(JSON.stringify(partialPayload))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');

    const decoded = decodeDesignFromQuery(`?cfg=${token}`);
    expect(decoded.isRestored).toBe(true);
    expect(decoded.config.span_m).toBe(INPUT_BOUNDS.span_m.max);
    expect(decoded.config.sweep_qc_deg).toBe(INPUT_BOUNDS.sweep_qc_deg.min);
    expect(decoded.config.retractable_gear).toBe(true);
    expect(decoded.config.area_m2).toBe(C172S_BASELINE_CONFIG.area_m2);
    expect(decoded.flight.altitude_m).toBe(INPUT_BOUNDS.altitude_m.min);
    expect(decoded.flight.airspeed_ms).toBe(C172S_BASELINE_FLIGHT.airspeed_ms);
  });

  it('falls back safely on corrupted base64, invalid JSON, or NaN/malicious values', () => {
    for (const badSearch of [
      '?cfg=not-valid-base64!!!@@@',
      '?cfg=W10', // JSON array "[]"
      `?cfg=${btoa('{"c":{"span_m":null,"material":"unobtanium","naca_code":"hack","retractable_gear":"yes"},"u":"metric"}')}`,
    ]) {
      const decoded = decodeDesignFromQuery(badSearch);
      expect(decoded.config.span_m).toBe(C172S_BASELINE_CONFIG.span_m);
      expect(decoded.config.material).toBe(C172S_BASELINE_CONFIG.material);
      expect(decoded.config.naca_code).toBe(C172S_BASELINE_CONFIG.naca_code);
      expect(decoded.config.retractable_gear).toBe(false);
      expect(decoded.unitSystem).toBe('si');
    }
  });

  it('decodes legacy v1 ?cfg= tokens without v2 fields to exact v1 defaults', () => {
    const legacyV1Payload = {
      c: {
        span_m: 12.5,
        retractable_gear: true,
        material: 'cfrp',
      },
      f: {
        altitude_m: 1500,
      },
    };
    const token = btoa(JSON.stringify(legacyV1Payload))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');

    const decoded = decodeDesignFromQuery(`?cfg=${token}`);
    expect(decoded.isRestored).toBe(true);
    expect(decoded.config.span_m).toBe(12.5);
    expect(decoded.config.retractable_gear).toBe(true);
    expect(decoded.config.material).toBe('cfrp');
    expect(decoded.config.flapType).toBe('slotted');
    expect(decoded.config.flapDeflectionDeg).toBe(0);
    expect(decoded.config.flapSpanFraction).toBe(0.5);
    expect(decoded.config.flapChordRatio).toBe(0.25);
    expect(decoded.config.propulsionType).toBe('fixed_pitch');
    expect(decoded.config.propDesignCruiseMs).toBe(63.0);
    expect(decoded.config.batteryMassKg).toBe(0);
    expect(decoded.config.batteryWhPerKg).toBe(220);
    expect(decoded.config.presetId).toBe('c172s');
    expect(decoded.config.wingMount).toBe('high');
    expect(decoded.config.tailConfig).toBe('conventional');
  });

  it('round-trips fleet presets and wingMount/tailConfig overrides and rejects invalid layout enums', () => {
    const customSr22: AircraftConfig = {
      ...AIRCRAFT_PRESETS.sr22.config,
      tailConfig: 't_tail',
      flapDeflectionDeg: 10,
    };
    const token = encodeDesignToQuery(
      customSr22,
      AIRCRAFT_PRESETS.sr22.flight,
      'imperial',
    );
    const decoded = decodeDesignFromQuery(`?cfg=${token}`);
    expect(decoded.isRestored).toBe(true);
    expect(decoded.unitSystem).toBe('imperial');
    expect(decoded.config).toEqual(customSr22);
    expect(decoded.flight).toEqual(AIRCRAFT_PRESETS.sr22.flight);

    const askToken = encodeDesignToQuery(
      AIRCRAFT_PRESETS.ask21.config,
      AIRCRAFT_PRESETS.ask21.flight,
      'si',
    );
    const decodedAsk = decodeDesignFromQuery(`?cfg=${askToken}`);
    expect(decodedAsk.config).toEqual(AIRCRAFT_PRESETS.ask21.config);
    expect(decodedAsk.flight).toEqual(AIRCRAFT_PRESETS.ask21.flight);

    const midToken = encodeDesignToQuery(
      { ...C172S_BASELINE_CONFIG, wingMount: 'mid' },
      C172S_BASELINE_FLIGHT,
      'si',
    );
    const decodedMid = decodeDesignFromQuery(`?cfg=${midToken}`);
    expect(decodedMid.config.wingMount).toBe('mid');

    const badLayoutPayload = {
      c: {
        presetId: 'spaceship',
        wingMount: 'mid_floating',
        tailConfig: 'v_quad',
      },
    };
    const badToken = btoa(JSON.stringify(badLayoutPayload))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
    const sanitized = decodeDesignFromQuery(`?cfg=${badToken}`);
    expect(sanitized.config.presetId).toBe('c172s');
    expect(sanitized.config.wingMount).toBe('high');
    expect(sanitized.config.tailConfig).toBe('conventional');
  });

  it('round-trips v2 flap and propulsion fields and rejects/clamps invalid v2 overrides', () => {
    const v2Config: AircraftConfig = {
      ...C172S_BASELINE_CONFIG,
      flapType: 'fowler',
      flapDeflectionDeg: 30,
      flapSpanFraction: 0.6,
      flapChordRatio: 0.3,
      propulsionType: 'electric',
      propDesignCruiseMs: 55,
      batteryMassKg: 240,
      batteryWhPerKg: 260,
    };

    const token = encodeDesignToQuery(v2Config, C172S_BASELINE_FLIGHT, 'si');
    const decoded = decodeDesignFromQuery(`?cfg=${token}`);
    expect(decoded.isRestored).toBe(true);
    expect(decoded.config).toEqual(v2Config);

    const badV2Payload = {
      c: {
        flapType: 'warp_flap',
        propulsionType: 'nuclear',
        flapDeflectionDeg: 99,
        flapSpanFraction: -2,
        flapChordRatio: 0.9,
        propDesignCruiseMs: 500,
        batteryMassKg: -10,
        batteryWhPerKg: 9999,
      },
    };
    const badToken = btoa(JSON.stringify(badV2Payload))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
    const clamped = decodeDesignFromQuery(`?cfg=${badToken}`);
    expect(clamped.config.flapType).toBe(C172S_BASELINE_CONFIG.flapType);
    expect(clamped.config.propulsionType).toBe(
      C172S_BASELINE_CONFIG.propulsionType,
    );
    expect(clamped.config.flapDeflectionDeg).toBe(
      INPUT_BOUNDS.flapDeflectionDeg.max,
    );
    expect(clamped.config.flapSpanFraction).toBe(
      INPUT_BOUNDS.flapSpanFraction.min,
    );
    expect(clamped.config.flapChordRatio).toBe(
      INPUT_BOUNDS.flapChordRatio.max,
    );
    expect(clamped.config.propDesignCruiseMs).toBe(
      INPUT_BOUNDS.propDesignCruiseMs.max,
    );
    expect(clamped.config.batteryMassKg).toBe(INPUT_BOUNDS.batteryMassKg.min);
    expect(clamped.config.batteryWhPerKg).toBe(
      INPUT_BOUNDS.batteryWhPerKg.max,
    );
  });
});
