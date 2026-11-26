import { describe, expect, it } from 'vitest';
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
});
