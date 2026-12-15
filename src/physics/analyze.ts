/**
 * Unified aircraft physics solver entrypoint and sweep helpers
 * for Drag Polar (CL vs CD across alpha) and Power Curve (P_req vs P_avail across V).
 */

import {
  V_CRUISE_REF_MS,
  computeFieldPerformance,
  computePerformance,
  coupledWeight,
  effectiveClMax3d,
  flapDeltaCd0,
  flapDeltaClMax,
  flapDeltaCm,
  isaAtmosphere,
  parasiteDragCd0,
  propPowerAvailable,
  stallSpeed,
  wingDerived,
} from './empirical.ts';
import { evaluateDesignGuardrails } from './guardrails.ts';
import type {
  AircraftConfig,
  DragPolarPoint,
  FlightState,
  PowerCurvePoint,
  SolverOutput,
} from './types.ts';
import { solveVlm } from './vlm.ts';

/**
 * Evaluate full coupled aerodynamics, weights, stability, and performance in strict SI.
 */
export function analyze(
  config: AircraftConfig,
  flight: FlightState,
): SolverOutput {
  const atmosphere = isaAtmosphere(flight.altitude_m);
  const wing = wingDerived(config);
  const weights = coupledWeight(config, wing);
  const cd0 = parasiteDragCd0(config, wing, atmosphere, flight.airspeed_ms);
  const delta_cd0_flap = flapDeltaCd0(config);
  const delta_cl_max_flap = flapDeltaClMax(config, wing);
  const delta_cm_flap = flapDeltaCm(config, wing);
  const cl_max_3d = effectiveClMax3d(config, wing);

  const vlm = solveVlm(config, wing, flight);

  const mach = flight.airspeed_ms / atmosphere.a_ms;
  const q_pa = 0.5 * atmosphere.rho * flight.airspeed_ms * flight.airspeed_ms;

  const cd_total = cd0 + vlm.cdi;
  const ld_ratio = cd_total > 0.0 ? vlm.cl / cd_total : 0.0;
  const lift_n = q_pa * config.area_m2 * vlm.cl;
  const drag_n = q_pa * config.area_m2 * cd_total;
  const cm = vlm.cm + delta_cm_flap;

  const perf = computePerformance(
    config,
    flight,
    atmosphere,
    wing,
    weights,
    vlm.cl,
    cd_total,
    drag_n,
  );
  const field = computeFieldPerformance(config, atmosphere, wing, weights);
  const guardrails = evaluateDesignGuardrails(
    config,
    wing,
    weights,
    { static_margin: vlm.static_margin, mach, atmosphere },
    flight,
    perf,
  );

  return {
    atmosphere,
    wing,
    weights,
    mach,
    q_pa,
    cd0,
    delta_cd0_flap,
    cl: vlm.cl,
    cdi: vlm.cdi,
    cd_total,
    ld_ratio,
    lift_n,
    drag_n,
    cm,
    delta_cm_flap,
    cm_alpha_per_rad: vlm.cm_alpha_per_rad,
    cl_alpha_per_rad: vlm.cl_alpha_per_rad,
    x_np_m: vlm.x_np_m,
    static_margin: vlm.static_margin,
    spanwise_y_m: vlm.spanwise_y_m,
    spanwise_cl: vlm.spanwise_cl,
    spanwise_chord_m: vlm.spanwise_chord_m,
    max_section_cl: vlm.max_section_cl,
    delta_cl_max_flap,
    cl_max_3d,
    p_shaft_w: perf.p_shaft_w,
    p_avail_w: perf.p_avail_w,
    p_req_w: perf.p_req_w,
    v_stall_ms: perf.v_stall_ms,
    roc_ms: perf.roc_ms,
    sink_rate_ms: perf.sink_rate_ms,
    range_km: perf.range_km,
    endurance_hr: perf.endurance_hr,
    takeoffGroundRollM: field.takeoffGroundRollM,
    takeoffDistance50ftM: field.takeoffDistance50ftM,
    landingGroundRollM: field.landingGroundRollM,
    landingDistance50ftM: field.landingDistance50ftM,
    is_stalled: vlm.is_stalled,
    is_unstable: vlm.static_margin < 0.0,
    is_power_insufficient: perf.p_avail_w < perf.p_req_w,
    guardrails,
  };
}

/**
 * Generate a Drag Polar sweep across angle-of-attack range [alphaMinDeg, alphaMaxDeg].
 */
export function sweepDragPolar(
  config: AircraftConfig,
  flight: FlightState,
  alphaMinDeg = -4.0,
  alphaMaxDeg = 16.0,
  steps = 21,
): DragPolarPoint[] {
  const atmosphere = isaAtmosphere(flight.altitude_m);
  const wing = wingDerived(config);
  const cd0 = parasiteDragCd0(config, wing, atmosphere, flight.airspeed_ms);

  const count = Math.max(2, steps);
  const points: DragPolarPoint[] = [];

  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const alpha_deg = alphaMinDeg + t * (alphaMaxDeg - alphaMinDeg);
    const vlm = solveVlm(config, wing, { ...flight, alpha_deg });
    const cd_total = cd0 + vlm.cdi;
    const ld_ratio = cd_total > 0.0 ? vlm.cl / cd_total : 0.0;

    points.push({
      alpha_deg,
      cl: vlm.cl,
      cd0,
      cdi: vlm.cdi,
      cd_total,
      ld_ratio,
      is_stalled: vlm.is_stalled,
    });
  }

  return points;
}

/**
 * Generate a level-flight Power Required / Available curve across airspeeds [vMinMs, vMaxMs].
 * Uses VLM zero-alpha CL0 and CL_alpha + quadratic polar approximation C_Di = k * C_L^2
 * anchored to the exact VLM induced-drag factor for fast 60 FPS sweep rendering.
 */
export function sweepPowerCurve(
  config: AircraftConfig,
  flight: FlightState,
  vMinMs?: number,
  vMaxMs = 95.0,
  steps = 25,
): PowerCurvePoint[] {
  const atmosphere = isaAtmosphere(flight.altitude_m);
  const wing = wingDerived(config);
  const weights = coupledWeight(config, wing);
  const deltaClMax = flapDeltaClMax(config, wing);
  const vStall = stallSpeed(
    weights.weight_n,
    atmosphere.rho,
    config.area_m2,
    config.cl_max_section,
    wing.sweep_rad,
    deltaClMax,
  );

  // Anchor Oswald-effective k from VLM at a representative cruise CL
  const refVlm = solveVlm(config, wing, { ...flight, alpha_deg: 4.0 });
  const kInduced =
    refVlm.cl * refVlm.cl > 1e-4
      ? refVlm.cdi / (refVlm.cl * refVlm.cl)
      : 1.0 / (Math.PI * wing.ar * 0.8);

  const vStart = vMinMs ?? Math.max(15.0, vStall * 0.85);
  const vMaxExtended = Math.max(
    vMaxMs,
    flight.airspeed_ms * 1.08,
    (config.propDesignCruiseMs ?? V_CRUISE_REF_MS) * 1.08,
  );
  const vEnd = Math.max(vStart + 5.0, vMaxExtended);
  const count = Math.max(
    2,
    steps,
    Math.ceil((vEnd - vStart) / 2.5),
  );
  const points: PowerCurvePoint[] = [];

  const clMax3d = effectiveClMax3d(config, wing);
  const propulsionType = config.propulsionType ?? 'fixed_pitch';
  const propDesignCruiseMs = config.propDesignCruiseMs ?? V_CRUISE_REF_MS;

  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const airspeed_ms = vStart + t * (vEnd - vStart);
    const q = 0.5 * atmosphere.rho * airspeed_ms * airspeed_ms;
    const cl_required = weights.weight_n / (q * config.area_m2);
    const cd0 = parasiteDragCd0(config, wing, atmosphere, airspeed_ms);
    const cdi = kInduced * cl_required * cl_required;
    const cd_total = cd0 + cdi;
    const drag_n = q * config.area_m2 * cd_total;
    const p_req_w = drag_n * airspeed_ms;
    const { p_avail_w } = propPowerAvailable(
      config.max_power_sl_w,
      config.prop_efficiency,
      atmosphere.rho,
      airspeed_ms,
      propulsionType,
      propDesignCruiseMs,
    );
    const roc_ms = (p_avail_w - p_req_w) / weights.weight_n;

    points.push({
      airspeed_ms,
      cl_required,
      cd_total,
      drag_n,
      p_req_w,
      p_avail_w,
      roc_ms,
      is_stalled: cl_required > clMax3d,
    });
  }

  return points;
}
