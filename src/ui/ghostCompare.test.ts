import { beforeEach, describe, expect, it } from 'vitest';
import { AIRCRAFT_PRESETS } from '../physics/presets.ts';
import { computePropellerDisplayState } from '../scene/propellerModel.ts';
import { useAircraftStore } from '../store/useAircraftStore.ts';
import { computeKpiDeltas } from './kpiDelta.ts';

describe('Ghost Compare store & KPI delta calculations', () => {
  beforeEach(() => {
    useAircraftStore.getState().applyPreset('c172s');
    useAircraftStore.getState().clearGhost();
    useAircraftStore.getState().setViewMode('hangar');
    useAircraftStore.getState().setUnitSystem('si');
  });

  it('pins current aircraft as an immutable cached Ghost snapshot and clears cleanly', () => {
    const store = useAircraftStore.getState();
    expect(store.pinnedGhost).toBeNull();

    store.pinCurrentAsGhost();
    const pinned = useAircraftStore.getState().pinnedGhost;
    expect(pinned).not.toBeNull();
    expect(pinned?.label).toBe('C172S');
    expect(pinned?.polarPoints.length).toBe(21);
    expect(pinned?.powerPoints.length).toBeGreaterThanOrEqual(25);

    const cachedLd = pinned!.output.ld_ratio;
    const cachedSpan = pinned!.config.span_m;

    // Switching preset updates active aircraft without mutating or recomputing the Ghost snapshot
    useAircraftStore.getState().applyPreset('sr22');
    const afterSwitch = useAircraftStore.getState();
    expect(afterSwitch.config.presetId).toBe('sr22');
    expect(afterSwitch.pinnedGhost?.label).toBe('C172S');
    expect(afterSwitch.pinnedGhost?.config.span_m).toBe(cachedSpan);
    expect(afterSwitch.pinnedGhost?.output.ld_ratio).toBe(cachedLd);

    useAircraftStore.getState().clearGhost();
    expect(useAircraftStore.getState().pinnedGhost).toBeNull();
  });

  it('computes semantic KPI deltas across presets and handles null glider takeoff gracefully', () => {
    // Pin C172S, then switch to ASK-21 (takeoffDistance50ftM === null)
    useAircraftStore.getState().pinCurrentAsGhost();
    const ghost = useAircraftStore.getState().pinnedGhost!;

    useAircraftStore.getState().applyPreset('ask21');
    const askState = useAircraftStore.getState();

    const gliderDeltas = computeKpiDeltas(
      askState.config,
      askState.output,
      ghost.config,
      ghost.output,
      'si',
    );
    expect(gliderDeltas.takeoff50ft).toBeNull();
    expect(gliderDeltas.range).toBeNull();
    expect(gliderDeltas.ldRatio?.sentiment).toBe('positive'); // ASK-21 L/D >> C172S
    expect(gliderDeltas.ldRatio?.text).not.toContain('NaN');
    expect(gliderDeltas.mtow?.sentiment).toBe('positive'); // ASK-21 lighter than C172S
    expect(gliderDeltas.landing50ft?.text).not.toContain('NaN');

    // Switch to SR22 (both powered) and verify Imperial formatting & polarity
    useAircraftStore.getState().applyPreset('sr22');
    const sr22State = useAircraftStore.getState();
    const impDeltas = computeKpiDeltas(
      sr22State.config,
      sr22State.output,
      ghost.config,
      ghost.output,
      'imperial',
    );
    expect(impDeltas.takeoff50ft).not.toBeNull();
    expect(impDeltas.takeoff50ft?.text).toContain('ft');
    expect(impDeltas.range?.text).toContain('NM');
    expect(impDeltas.mtow?.text).toContain('lb');
    expect(impDeltas.stallEas?.text).toContain('kt');
    expect(impDeltas.mtow?.sentiment).toBe('negative'); // SR22 heavier than C172S
  });

  it('automatically switches viewMode to flight when retractable_gear is enabled', () => {
    expect(useAircraftStore.getState().viewMode).toBe('hangar');
    useAircraftStore.getState().setConfigField('retractable_gear', true);
    expect(useAircraftStore.getState().config.retractable_gear).toBe(true);
    expect(useAircraftStore.getState().viewMode).toBe('flight');

    // Switching back to Hangar mode keeps retractable_gear physics setting intact
    useAircraftStore.getState().setViewMode('hangar');
    expect(useAircraftStore.getState().viewMode).toBe('hangar');
    expect(useAircraftStore.getState().config.retractable_gear).toBe(true);
  });
});

describe('Propeller fixed-pitch vs constant-speed display model', () => {
  it('locks blade pitch and varies RPM with airspeed for fixed_pitch and electric', () => {
    const c172 = AIRCRAFT_PRESETS.c172s;
    const lowV = computePropellerDisplayState(
      c172.config,
      { ...c172.flight, airspeed_ms: 25 },
      'flight',
    );
    const highV = computePropellerDisplayState(
      c172.config,
      { ...c172.flight, airspeed_ms: 95 },
      'flight',
    );

    expect(lowV.visible).toBe(true);
    expect(lowV.isConstantSpeed).toBe(false);
    expect(lowV.beta75Deg).toBeCloseTo(highV.beta75Deg, 6);
    expect(lowV.twistOffsetRad).toBeCloseTo(highV.twistOffsetRad, 6);
    expect(lowV.beta75Deg).toBeGreaterThanOrEqual(20);
    expect(lowV.beta75Deg).toBeLessThanOrEqual(25);
    expect(highV.omegaRadPerSec).toBeGreaterThan(lowV.omegaRadPerSec);
    expect(highV.omegaRadPerSec).toBeLessThan(28);

    const velis = AIRCRAFT_PRESETS.velis_electro;
    const velisLow = computePropellerDisplayState(
      velis.config,
      { ...velis.flight, airspeed_ms: 25 },
      'hangar',
    );
    const velisHigh = computePropellerDisplayState(
      velis.config,
      { ...velis.flight, airspeed_ms: 75 },
      'hangar',
    );
    expect(velisLow.beta75Deg).toBeCloseTo(velisHigh.beta75Deg, 6);
    expect(velisHigh.omegaRadPerSec).toBeGreaterThan(velisLow.omegaRadPerSec);
  });

  it('holds constant-speed RPM rock-steady while pitching blades from fine to coarse', () => {
    const sr22 = AIRCRAFT_PRESETS.sr22;
    const lowHangar = computePropellerDisplayState(
      sr22.config,
      { ...sr22.flight, airspeed_ms: 20 },
      'hangar',
    );
    const highHangar = computePropellerDisplayState(
      sr22.config,
      { ...sr22.flight, airspeed_ms: 130 },
      'hangar',
    );
    expect(lowHangar.isConstantSpeed).toBe(true);
    expect(lowHangar.omegaRadPerSec).toBe(highHangar.omegaRadPerSec);
    expect(lowHangar.omegaRadPerSec).toBeLessThan(6); // slow legible inspection spin
    expect(lowHangar.beta75Deg).toBeCloseTo(14.0, 0);
    expect(highHangar.beta75Deg).toBeCloseTo(40.0, 0);

    const lowFlight = computePropellerDisplayState(
      sr22.config,
      { ...sr22.flight, airspeed_ms: 30 },
      'flight',
    );
    const highFlight = computePropellerDisplayState(
      sr22.config,
      { ...sr22.flight, airspeed_ms: 110 },
      'flight',
    );
    expect(lowFlight.omegaRadPerSec).toBe(highFlight.omegaRadPerSec);
    expect(highFlight.beta75Deg).toBeGreaterThan(lowFlight.beta75Deg);
  });

  it('hides propeller completely for glider propulsion', () => {
    const ask21 = AIRCRAFT_PRESETS.ask21;
    const state = computePropellerDisplayState(
      ask21.config,
      ask21.flight,
      'flight',
    );
    expect(state.visible).toBe(false);
  });
});
