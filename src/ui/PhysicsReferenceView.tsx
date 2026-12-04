import { useMemo, useState } from 'react';
import benchmarkData from '../../benchmark/benchmark_cases.json';
import { analyze } from '../physics/analyze.ts';
import {
  effectiveBatteryMassKg,
  glauertFlapEffectiveness,
} from '../physics/empirical.ts';
import type {
  AircraftConfig,
  FlightState,
  FullAircraftInput,
} from '../physics/types.ts';
import { useAircraftStore } from '../store/useAircraftStore.ts';
import { MathFormula } from './MathFormula.tsx';
import { formatQuantity, toDisplay, unitLabel } from './units.ts';

interface BenchmarkCase {
  id: string;
  inputs: FullAircraftInput;
  expected: {
    rho: number;
    mu: number;
    m_empty_kg: number;
    m_tot_kg: number;
    cd0: number;
    cl: number;
    cdi: number;
    cd_total: number;
    ld_ratio: number;
    lift_n: number;
    drag_n: number;
    cm_alpha_per_rad: number;
    x_np_m: number;
    static_margin: number;
    v_stall_ms: number;
    roc_ms: number;
    range_km: number;
    endurance_hr: number;
  };
}

interface GlossaryEntry {
  sym: string;
  desc: string;
  unit: string;
}

interface LiveChip {
  label: string;
  value: string;
}

interface EquationCardProps {
  index: number;
  title: string;
  subtitle: string;
  equations: string[];
  glossary: GlossaryEntry[];
  liveValues: LiveChip[];
}

function EquationCard({
  index,
  title,
  subtitle,
  equations,
  glossary,
  liveValues,
}: EquationCardProps) {
  return (
    <article className="flex min-w-0 flex-col justify-between rounded-xl border border-slate-800 bg-slate-900/60 p-4 shadow-sm">
      <div>
        <div className="flex items-start justify-between gap-3 border-b border-slate-800/80 pb-2.5">
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-300 ring-1 ring-sky-500/30">
                {String(index).padStart(2, '0')}
              </span>
              <h3 className="text-sm font-semibold text-white">{title}</h3>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-400">{subtitle}</p>
          </div>
          <span className="shrink-0 rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
            Active Solver
          </span>
        </div>

        {/* KaTeX Equations */}
        <div className="mt-3 max-w-full min-w-0 space-y-1.5 overflow-x-auto rounded-lg border border-slate-800/90 bg-slate-950/70 px-3 py-2 text-xs">
          {equations.map((tex, i) => (
            <MathFormula key={i} tex={tex} displayMode />
          ))}
        </div>

        {/* Compact Variable Glossary */}
        <div className="mt-3 grid grid-cols-1 gap-1 sm:grid-cols-2">
          {glossary.map((g, i) => (
            <div
              key={i}
              className="flex items-baseline justify-between gap-2 rounded bg-slate-950/40 px-2 py-1 text-[11px]"
            >
              <span className="flex items-baseline gap-1.5 truncate text-slate-300">
                <MathFormula tex={g.sym} className="text-sky-300" />
                <span className="truncate text-slate-400">{g.desc}</span>
              </span>
              <span className="shrink-0 font-mono text-[10px] text-slate-500">
                {g.unit}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Live Design Values Strip */}
      <div className="mt-3 rounded-lg border border-sky-500/20 bg-sky-950/20 px-3 py-2">
        <div className="mb-1 text-[10px] font-semibold tracking-wider text-sky-300/80 uppercase">
          Current Design Live Values
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {liveValues.map((lv) => (
            <div key={lv.label} className="text-[11px]">
              <span className="text-slate-400">{lv.label}: </span>
              <span className="font-mono font-semibold text-slate-100">
                {lv.value}
              </span>
            </div>
          ))}
        </div>
      </div>
    </article>
  );
}

function splitInputs(inputs: FullAircraftInput): {
  config: AircraftConfig;
  flight: FlightState;
} {
  const { altitude_m, airspeed_ms, alpha_deg, ...config } = inputs;
  return {
    config: config as AircraftConfig,
    flight: { altitude_m, airspeed_ms, alpha_deg },
  };
}

export function PhysicsReferenceView() {
  const [refOpen, setRefOpen] = useState(false);

  const config = useAircraftStore((s) => s.config);
  const flight = useAircraftStore((s) => s.flight);
  const output = useAircraftStore((s) => s.output);
  const unitSystem = useAircraftStore((s) => s.unitSystem);

  const vStallEas =
    output.v_stall_ms * Math.sqrt(output.atmosphere.rho / 1.225);

  const benchmarkRows = useMemo(() => {
    const cases = (benchmarkData as { cases: BenchmarkCase[] }).cases;
    return cases.map((tc) => {
      const { config: c, flight: f } = splitInputs(tc.inputs);
      const actual = analyze(c, f);
      const exp = tc.expected;
      const clErrPct =
        (Math.abs(actual.cl - exp.cl) / Math.max(Math.abs(exp.cl), 1e-9)) * 100;
      const cdiErrPct =
        (Math.abs(actual.cdi - exp.cdi) / Math.max(Math.abs(exp.cdi), 1e-9)) * 100;
      const smDiffPct = Math.abs(actual.static_margin - exp.static_margin) * 100;
      return { id: tc.id, actual, exp, clErrPct, cdiErrPct, smDiffPct };
    });
  }, []);

  return (
    <div className="w-full bg-[#090d16] px-3 py-4 text-slate-100 sm:px-6 sm:py-6 lg:h-full lg:overflow-y-auto">
      <div className="mx-auto max-w-7xl space-y-8">
        {/* Workspace Header */}
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-white">
              Physics Engine &amp; Aerodynamic Formulation
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              All solver equations execute client-side in pure TypeScript under strict SI units
              (m, m², kg, N, W, Pa, K, s, rad). Live values below reflect your active 3D cockpit state.
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <span className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 font-mono text-slate-300">
              h = {formatQuantity(flight.altitude_m, 'altitude', unitSystem, 0)}
            </span>
            <span className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 font-mono text-slate-300">
              V = {formatQuantity(flight.airspeed_ms, 'airspeed', unitSystem, 1)}
            </span>
            <span className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 font-mono text-sky-300">
              α = {flight.alpha_deg.toFixed(1)}°
            </span>
          </div>
        </header>

        {/* SECTION 1: 10 Active Solver Equation Cards */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold tracking-wider text-slate-400 uppercase">
              Section 1 — Active Solver Equations
            </h3>
            <span className="text-[11px] text-slate-500">
              10 Coupled Modules · Real-time Telemetry ({unitSystem === 'si' ? 'SI' : 'Imperial'})
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* 01. ISA Standard Atmosphere */}
            <EquationCard
              index={1}
              title="ISA Standard Atmosphere"
              subtitle="Troposphere lapse & stratosphere isothermal pressure + Sutherland viscosity"
              equations={[
                String.raw`T = \begin{cases} T_0 - L\,h & h \le 11{,}000\text{ m} \\ 216.65\text{ K} & h > 11{,}000\text{ m} \end{cases}, \quad P = \begin{cases} P_0 \left(\frac{T}{T_0}\right)^{\frac{g_0}{R\,L}} & h \le 11{,}000\text{ m} \\ P_{11}\exp\!\left(-\frac{g_0(h-11{,}000)}{R\,T}\right) & h > 11{,}000\text{ m} \end{cases}`,
                String.raw`\rho = \frac{P}{R\,T}, \quad \mu = 1.716\times 10^{-5}\left(\frac{T}{273.15}\right)^{1.5}\frac{273.15 + 110.4}{T + 110.4}`,
              ]}
              glossary={[
                { sym: 'T_0, P_0', desc: 'Sea-level ISA', unit: unitSystem === 'si' ? '288.15 K, 101.3 kPa' : '59.0 °F, 14.70 psi' },
                { sym: 'L', desc: 'Lapse rate', unit: '0.0065 K/m' },
                { sym: '\\rho', desc: 'Air density', unit: unitSystem === 'si' ? 'kg/m³' : 'slug/ft³' },
                { sym: '\\mu', desc: 'Dynamic viscosity', unit: 'Pa·s' },
              ]}
              liveValues={[
                {
                  label: 'T',
                  value:
                    unitSystem === 'si'
                      ? `${output.atmosphere.T_K.toFixed(2)} K`
                      : `${((output.atmosphere.T_K - 273.15) * 1.8 + 32).toFixed(1)} °F`,
                },
                {
                  label: 'P',
                  value:
                    unitSystem === 'si'
                      ? `${(output.atmosphere.P_Pa / 1000).toFixed(2)} kPa`
                      : `${(output.atmosphere.P_Pa * 0.00014503773773).toFixed(2)} psi`,
                },
                {
                  label: 'ρ',
                  value:
                    unitSystem === 'si'
                      ? `${output.atmosphere.rho.toFixed(4)} kg/m³`
                      : `${(output.atmosphere.rho * 0.00194032033).toFixed(5)} slug/ft³`,
                },
                { label: 'Mach', value: output.mach.toFixed(3) },
              ]}
            />

            {/* 02. Wing Planform Geometry & MAC */}
            <EquationCard
              index={2}
              title="Wing Planform Geometry & MAC"
              subtitle="Trapezoidal aspect ratio, root/tip chords, mean aerodynamic chord, and wing AC"
              equations={[
                String.raw`AR = \frac{b^2}{S}, \quad c_r = \frac{2S}{b(1+\lambda)}, \quad c_t = \lambda c_r, \quad \bar{c} = \frac{2}{3}c_r\frac{1+\lambda+\lambda^2}{1+\lambda}`,
                String.raw`y_{\text{mac}} = \frac{b}{6}\frac{1+2\lambda}{1+\lambda}, \quad x_{AC,w} = x_{LE,r} + y_{\text{mac}}\tan\Lambda_{LE} + 0.25\,\bar{c}`,
              ]}
              glossary={[
                { sym: 'b, S', desc: 'Span & ref area', unit: `${unitLabel('length', unitSystem)}, ${unitLabel('area', unitSystem)}` },
                { sym: '\\lambda', desc: 'Taper ratio', unit: '–' },
                { sym: '\\bar{c}', desc: 'Mean aero chord', unit: unitLabel('length', unitSystem) },
                { sym: 'x_{AC,w}', desc: 'Wing aero center', unit: unitLabel('length', unitSystem) },
              ]}
              liveValues={[
                { label: 'AR', value: output.wing.ar.toFixed(2) },
                {
                  label: 'c_r / c_t',
                  value: `${toDisplay(output.wing.c_r, 'length', unitSystem).toFixed(2)} / ${toDisplay(output.wing.c_t, 'length', unitSystem).toFixed(2)} ${unitLabel('length', unitSystem)}`,
                },
                { label: 'MAC', value: formatQuantity(output.wing.mac, 'length', unitSystem, 2) },
                { label: 'x_AC,w', value: formatQuantity(output.wing.x_ac_w, 'length', unitSystem, 2) },
              ]}
            />

            {/* 03. Coupled Weight Snowball Loop */}
            <EquationCard
              index={3}
              title="Coupled Weight Snowball Loop"
              subtitle={`Baseline-anchored C172S empty mass (${formatQuantity(743.01, 'mass', unitSystem, 0)}) scaled with Raymer exponents`}
              equations={[
                String.raw`m_w = k_{\text{mat}}\,105\left(\frac{S}{S_0}\right)^{0.758}\left(\frac{AR}{AR_0}\right)^{0.60}\left(\frac{1}{\cos\Lambda_{c/4}}\right)^{0.90}\left(\frac{(t/c)_0}{t/c}\right)^{0.30}\left(\frac{N_z m_{\text{tot}}}{N_{z,0} m_{\text{tot},0}}\right)^{0.49}`,
                config.propulsionType === 'electric'
                  ? String.raw`m_{\text{empty}} = m_w + m_{\text{fus}} + m_{\text{tail}} + m_{\text{prop}} + m_{\text{sys}}, \quad m_{\text{tot}}^{(k+1)} = m_{\text{empty}}^{(k)} + m_{\text{batt}} + m_{\text{pay}}`
                  : String.raw`m_{\text{empty}} = m_w + m_{\text{fus}} + m_{\text{tail}} + m_{\text{prop}} + m_{\text{sys}}, \quad m_{\text{tot}}^{(k+1)} = m_{\text{empty}}^{(k)} + m_{\text{fuel}} + m_{\text{pay}}`,
              ]}
              glossary={[
                { sym: 'k_{\\text{mat}}', desc: 'Material factor', unit: '0.85–1.10' },
                { sym: 'N_z', desc: 'Ultimate load', unit: `${config.ult_load_factor.toFixed(1)} g` },
                { sym: 'm_{\\text{empty}}', desc: 'Empty mass', unit: unitLabel('mass', unitSystem) },
                { sym: 'm_{\\text{tot}}', desc: 'Takeoff mass', unit: unitLabel('mass', unitSystem) },
              ]}
              liveValues={[
                { label: 'Material', value: config.material.toUpperCase() },
                { label: 'm_wing', value: formatQuantity(output.weights.m_wing_kg, 'mass', unitSystem, 0) },
                { label: 'm_empty', value: formatQuantity(output.weights.m_empty_kg, 'mass', unitSystem, 0) },
                { label: 'MTOW', value: formatQuantity(output.weights.m_tot_kg, 'mass', unitSystem, 1) },
              ]}
            />

            {/* 04. Raymer Component Parasite Drag Buildup */}
            <EquationCard
              index={4}
              title="Raymer Parasite Drag Buildup"
              subtitle="Turbulent skin friction, form factors, Torenbeek wetted area, D/q, and flap drag"
              equations={[
                String.raw`C_{f,i} = \frac{0.455}{\left(\log_{10}\max(Re_i, 10^4)\right)^{2.58}(1 + 0.144M^2)^{0.65}}, \quad FF_w = \left(1 + \frac{0.6}{(x/c)_m}\frac{t}{c} + 100\left(\frac{t}{c}\right)^4\right)M_{\text{sweep}}`,
                String.raw`C_{D0} = \frac{1.07}{S}\sum_i C_{f,i}\,FF_i\,Q_i\,S_{\text{wet},i} + \frac{(D/q)_{\text{gear}} + 0.045 + 0.040}{S} + \Delta C_{D0,\text{flap}}`,
              ]}
              glossary={[
                { sym: 'C_{f,i}', desc: 'Skin friction (Eq 12.27)', unit: '–' },
                { sym: 'FF_i, Q_i', desc: 'Form & interference', unit: '–' },
                { sym: 'S_{\\text{wet},i}', desc: 'Wetted area', unit: unitLabel('area', unitSystem) },
                { sym: '(D/q)_{\\text{gear}}', desc: 'Gear drag area', unit: formatQuantity(config.retractable_gear ? 0 : 0.162, 'area', unitSystem, 2) },
              ]}
              liveValues={[
                { label: 'CD0', value: output.cd0.toFixed(5) },
                { label: 'ΔCD0,flap', value: output.delta_cd0_flap.toFixed(5) },
                {
                  label: 'Gear',
                  value: config.retractable_gear
                    ? 'Retracted (0)'
                    : `Fixed (${formatQuantity(0.162, 'area', unitSystem, 2)})`,
                },
                {
                  label: 'Drag',
                  value:
                    unitSystem === 'si'
                      ? `${output.drag_n.toFixed(1)} N`
                      : `${(output.drag_n * 0.2248089431).toFixed(1)} lbf`,
                },
              ]}
            />

            {/* 05. Horseshoe Vortex Lattice Method */}
            <EquationCard
              index={5}
              title="Horseshoe Vortex Lattice Method (VLM)"
              subtitle="Symmetric Biot-Savart AIC matrix (N=96) over wing + H-tail with NACA + flap slopes"
              equations={[
                String.raw`\mathbf{v}_{AB}(\mathbf{P}) = \frac{\Gamma}{4\pi}\frac{(r_1 + r_2)(\mathbf{r}_1 \times \mathbf{r}_2)}{r_1 r_2(r_1 r_2 + \mathbf{r}_1\cdot\mathbf{r}_2) + \epsilon^2}, \quad \sum_{k=1}^{N} A_{ik}\Gamma_k = -\mathbf{V}_\infty\cdot\mathbf{n}_i`,
                String.raw`\mathbf{F}_i = \rho\,\Gamma_i\left(\mathbf{V}_{\text{tot}}(\mathbf{x}_{v,i}) \times \mathbf{dl}_i\right), \quad C_L = \frac{L}{q_\infty S}, \quad C_{Di} = \frac{D_i}{q_\infty S}`,
              ]}
              glossary={[
                { sym: '\\Gamma_k', desc: 'Horseshoe strength', unit: unitSystem === 'si' ? 'm²/s' : 'ft²/s' },
                { sym: '\\mathbf{n}_i', desc: 'Cambered panel normal', unit: '–' },
                { sym: 'C_L, C_{Di}', desc: 'Lift & induced drag', unit: '–' },
                { sym: 'c_l(y)', desc: 'Spanwise section lift', unit: '–' },
              ]}
              liveValues={[
                { label: 'CL', value: output.cl.toFixed(4) },
                { label: 'CDi', value: output.cdi.toFixed(5) },
                { label: 'L/D', value: output.ld_ratio.toFixed(2) },
                { label: 'Max c_l(y)', value: `${output.max_section_cl.toFixed(3)} / ${config.cl_max_section.toFixed(2)}` },
              ]}
            />

            {/* 06. High-Lift Flaps & Trailing-Edge Camber */}
            {(() => {
              const { tau } = glauertFlapEffectiveness(config.flapChordRatio);
              return (
                <EquationCard
                  index={6}
                  title="High-Lift Flaps & Trailing-Edge Camber"
                  subtitle="Glauert VLM zero-lift shift (with >25° saturation) + Raymer/DATCOM viscous increments"
                  equations={[
                    String.raw`\theta_f = \arccos\!\left(2\frac{c_f}{c}-1\right), \quad \tau = 1 - \frac{\theta_f - \sin\theta_f}{\pi}, \quad \Delta\alpha_{0L} = -\eta_f\,\tau\,\delta_{\text{eff}}`,
                    String.raw`\delta_{\text{eff}} = \begin{cases} \delta_f & \delta_f \le 25^\circ \\ 25^\circ + 12^\circ\tanh\!\left(\frac{\delta_f - 25^\circ}{12^\circ}\right) & \delta_f > 25^\circ \end{cases}`,
                    String.raw`\Delta C_{L,\max} = 0.9\,\Delta c_{l,\max,\text{ref}}\,f(\delta_f)\left(\frac{S_{\text{flap}}}{S}\right)\cos\Lambda_{hl}, \quad \Delta C_{D0,\text{flap}} = K_d\left(\frac{c_f}{c}\right)^{1.38}\left(\frac{S_{\text{flap}}}{S}\right)\sin^2\delta_f`,
                    String.raw`\Delta C_{m,\text{flap}} = -k_F\sin\theta_f\!\left(1-\frac{c_f}{c}\right)\eta_f\,\delta_{\text{eff}}\left(\frac{S_{\text{flap}}}{S}\right)\frac{\bar{c}_{\text{flap}}}{\bar{c}}`,
                  ]}
                  glossary={[
                    { sym: '\\tau(c_f/c)', desc: 'Glauert effectiveness', unit: `${tau.toFixed(3)}` },
                    { sym: '\\eta_f', desc: 'Hinge eff. (P/S/F)', unit: '0.60 / 0.78 / 0.88' },
                    { sym: 'k_F', desc: 'Fowler moment mult.', unit: '1.25 F / 1.00 P,S' },
                    { sym: 'C_{L,\\max,3D}', desc: 'Flapped 3D CL_max', unit: `${output.cl_max_3d.toFixed(3)}` },
                  ]}
                  liveValues={[
                    { label: 'Config', value: `${config.flapType.toUpperCase()} · ${config.flapDeflectionDeg.toFixed(0)}°` },
                    { label: 'τ(cf/c)', value: tau.toFixed(3) },
                    { label: 'ΔCL,max', value: `+${output.delta_cl_max_flap.toFixed(3)}` },
                    { label: 'ΔCD0,flap', value: `+${output.delta_cd0_flap.toFixed(5)}` },
                    { label: 'ΔCm,flap', value: output.delta_cm_flap.toFixed(4) },
                  ]}
                />
              );
            })()}

            {/* 07. Longitudinal Static Stability */}
            <EquationCard
              index={7}
              title="Longitudinal Static Stability"
              subtitle="Finite-difference alpha perturbation across wing + tail + flap pitching moment"
              equations={[
                String.raw`C_{m\alpha} = \frac{C_m(\alpha + \Delta\alpha) - C_m(\alpha)}{\Delta\alpha}, \quad C_{L\alpha} = \frac{C_L(\alpha + \Delta\alpha) - C_L(\alpha)}{\Delta\alpha}`,
                String.raw`\text{SM} = -\frac{C_{m\alpha}}{C_{L\alpha}} = \frac{x_{NP} - x_{CG}}{\bar{c}}, \quad C_m = C_{m,\text{VLM}} + \Delta C_{m,\text{flap}}`,
              ]}
              glossary={[
                { sym: 'C_{m\\alpha}', desc: 'Pitch stiffness', unit: 'rad⁻¹' },
                { sym: 'x_{CG}', desc: 'Center of gravity', unit: unitLabel('length', unitSystem) },
                { sym: 'x_{NP}', desc: 'Neutral point', unit: unitLabel('length', unitSystem) },
                { sym: '\\text{SM}', desc: 'Static margin', unit: '%' },
              ]}
              liveValues={[
                { label: 'Cm', value: output.cm.toFixed(4) },
                { label: 'Cm_α', value: `${output.cm_alpha_per_rad.toFixed(3)} /rad` },
                { label: 'x_CG / x_NP', value: `${toDisplay(config.x_cg_m, 'length', unitSystem).toFixed(2)} / ${toDisplay(output.x_np_m, 'length', unitSystem).toFixed(2)} ${unitLabel('length', unitSystem)}` },
                { label: 'SM', value: `${(output.static_margin * 100).toFixed(1)}%` },
              ]}
            />

            {/* 08. Propulsion, Stall & Climb / Sink Rate (Dynamic by propulsionType) */}
            {(() => {
              const pMode = config.propulsionType;
              const stallLabel = config.flapDeflectionDeg > 0 ? 'V_S0' : 'V_S1';
              const vDesDisp = formatQuantity(config.propDesignCruiseMs, 'airspeed', unitSystem, 1);

              let subtitle = '';
              let eq1 = '';
              let eq2 = '';
              let modeGlossary: GlossaryEntry[] = [];
              let modeLive: LiveChip[] = [];

              if (pMode === 'glider') {
                subtitle = 'Unpowered sailplane equilibrium: zero shaft power, clean sink rate, and glide ratio';
                eq1 = String.raw`P_{\text{shaft}} = 0, \quad P_{\text{avail}} = 0, \quad V_{\text{sink}} = \frac{P_{\text{req}}}{W} = \frac{D\,V}{W} = -\text{RoC}`;
                eq2 = String.raw`\frac{L}{D} = \frac{C_L}{C_D}, \quad V_{S,\text{EAS}} = \sqrt{\frac{2W}{\rho_0 S\,(0.90\,c_{l,\max}\cos\Lambda_{c/4} + \Delta C_{L,\max})}}`;
                modeGlossary = [
                  { sym: 'V_{\\text{sink}}', desc: 'Sink rate', unit: unitLabel('roc', unitSystem) },
                  { sym: 'L/D', desc: 'Glide ratio', unit: '–' },
                  { sym: `${stallLabel}`, desc: 'Stall (EAS)', unit: unitLabel('airspeed', unitSystem) },
                  { sym: 'P_{\\text{req}}', desc: 'Power required', unit: unitLabel('power', unitSystem) },
                ];
                modeLive = [
                  { label: 'Mode', value: 'GLIDER (0 thrust)' },
                  { label: 'Sink Rate', value: formatQuantity(output.sink_rate_ms, 'roc', unitSystem, unitSystem === 'si' ? 2 : 0) },
                  { label: `${stallLabel} (EAS)`, value: formatQuantity(vStallEas, 'airspeed', unitSystem, 1) },
                  { label: `${stallLabel} (TAS)`, value: formatQuantity(output.v_stall_ms, 'airspeed', unitSystem, 1) },
                ];
              } else if (pMode === 'electric') {
                subtitle = 'Zero altitude power lapse, smooth low-speed prop roll-off (k_η = r_V^0.44), V_S, and RoC';
                eq1 = String.raw`P_{\text{shaft}} = P_{\max,0}\;\text{(no altitude lapse)}, \quad P_{\text{avail}} = \eta_p\,r_V^{0.44}\,P_{\text{shaft}}`;
                eq2 = String.raw`r_V = \text{clamp}\!\left(\frac{V}{V_{\text{des}}},\,0.25,\,1.0\right), \quad \text{RoC} = \frac{P_{\text{avail}} - D\,V}{W}, \quad V_{S,\text{EAS}} = \sqrt{\frac{2W}{\rho_0 S\,C_{L,\max,3D}}}`;
                modeGlossary = [
                  { sym: 'P_{\\max,0}', desc: 'Rated shaft power', unit: unitLabel('power', unitSystem) },
                  { sym: 'V_{\\text{des}}', desc: 'Design cruise', unit: vDesDisp },
                  { sym: '\\text{RoC}', desc: 'Rate of climb', unit: unitLabel('roc', unitSystem) },
                  { sym: `${stallLabel}`, desc: 'Stall (EAS)', unit: unitLabel('airspeed', unitSystem) },
                ];
                modeLive = [
                  { label: 'P_shaft', value: formatQuantity(output.p_shaft_w, 'power', unitSystem, 1) },
                  { label: 'P_avail', value: formatQuantity(output.p_avail_w, 'power', unitSystem, 1) },
                  { label: 'RoC', value: formatQuantity(output.roc_ms, 'roc', unitSystem, unitSystem === 'si' ? 2 : 0) },
                  { label: `${stallLabel} (EAS)`, value: formatQuantity(vStallEas, 'airspeed', unitSystem, 1) },
                ];
              } else if (pMode === 'constant_speed') {
                subtitle = 'Gagg-Farrar lapse, 100% governed shaft RPM, low-speed η_p roll-off (r_V^0.44), and RoC';
                eq1 = String.raw`P_{\text{shaft}} = P_{\max,0}\max\!\left(0,\,\frac{\rho/\rho_0 - 0.12}{0.88}\right), \quad P_{\text{avail}} = \eta_p\,r_V^{0.44}\,P_{\text{shaft}}`;
                eq2 = String.raw`r_V = \text{clamp}\!\left(\frac{V}{V_{\text{des}}},\,0.25,\,1.0\right), \quad \text{RoC} = \frac{P_{\text{avail}} - D\,V}{W}, \quad V_{S,\text{EAS}} = \sqrt{\frac{2W}{\rho_0 S\,C_{L,\max,3D}}}`;
                modeGlossary = [
                  { sym: '\\eta_p', desc: 'Cruise prop eff.', unit: config.prop_efficiency.toFixed(2) },
                  { sym: 'V_{\\text{des}}', desc: 'Design cruise', unit: vDesDisp },
                  { sym: '\\text{RoC}', desc: 'Rate of climb', unit: unitLabel('roc', unitSystem) },
                  { sym: `${stallLabel}`, desc: 'Stall (EAS)', unit: unitLabel('airspeed', unitSystem) },
                ];
                modeLive = [
                  { label: 'P_shaft', value: formatQuantity(output.p_shaft_w, 'power', unitSystem, 1) },
                  { label: 'P_avail', value: formatQuantity(output.p_avail_w, 'power', unitSystem, 1) },
                  { label: 'RoC', value: formatQuantity(output.roc_ms, 'roc', unitSystem, unitSystem === 'si' ? 2 : 0) },
                  { label: `${stallLabel} (EAS)`, value: formatQuantity(vStallEas, 'airspeed', unitSystem, 1) },
                ];
              } else {
                subtitle = 'Gagg-Farrar lapse, fixed-pitch RPM & advance-ratio derate around V_des, V_S, and RoC';
                eq1 = String.raw`P_{\text{shaft}} = P_{\max,0}\max\!\left(0,\,\frac{\rho/\rho_0 - 0.12}{0.88}\right)(0.78 + 0.22\,r_V), \quad P_{\text{avail}} = \eta_p\,r_V^{0.57}\,P_{\text{shaft}}`;
                eq2 = String.raw`r_V = \text{clamp}\!\left(\frac{V}{V_{\text{des}}},\,0.25,\,1.0\right), \quad \text{RoC} = \frac{P_{\text{avail}} - D\,V}{W}, \quad V_{S,\text{EAS}} = \sqrt{\frac{2W}{\rho_0 S\,C_{L,\max,3D}}}`;
                modeGlossary = [
                  { sym: '\\eta_p', desc: 'Cruise prop eff.', unit: config.prop_efficiency.toFixed(2) },
                  { sym: 'V_{\\text{des}}', desc: 'Design cruise', unit: vDesDisp },
                  { sym: '\\text{RoC}', desc: 'Rate of climb', unit: unitLabel('roc', unitSystem) },
                  { sym: `${stallLabel}`, desc: 'Stall (EAS)', unit: unitLabel('airspeed', unitSystem) },
                ];
                modeLive = [
                  { label: 'V_des', value: vDesDisp },
                  { label: 'P_avail', value: formatQuantity(output.p_avail_w, 'power', unitSystem, 1) },
                  { label: 'RoC', value: formatQuantity(output.roc_ms, 'roc', unitSystem, unitSystem === 'si' ? 2 : 0) },
                  { label: `${stallLabel} (EAS/TAS)`, value: `${formatQuantity(vStallEas, 'airspeed', unitSystem, 1)} / ${formatQuantity(output.v_stall_ms, 'airspeed', unitSystem, 1)}` },
                ];
              }

              return (
                <EquationCard
                  index={8}
                  title="Propulsion, Stall & Climb / Sink Rate"
                  subtitle={subtitle}
                  equations={[eq1, eq2]}
                  glossary={modeGlossary}
                  liveValues={modeLive}
                />
              );
            })()}

            {/* 09. Range & Endurance (Dynamic by propulsionType) */}
            {(() => {
              const pMode = config.propulsionType;
              if (pMode === 'electric') {
                const mBatt = effectiveBatteryMassKg(config);
                const eUsableKwh = (0.85 * mBatt * config.batteryWhPerKg) / 1000.0;
                return (
                  <EquationCard
                    index={9}
                    title="Electric Battery Range & Endurance"
                    subtitle="Constant-weight battery energy formulation (85% usable DoD, 90% motor/ESC efficiency)"
                    equations={[
                      String.raw`E_{\text{use}} = 0.85\,m_{\text{batt}}\,e_{\text{batt}}, \quad R = \eta_{\text{elec}}\,\eta_p\left(\frac{C_L}{C_D}\right)\frac{E_{\text{use}}}{W}`,
                      String.raw`E = \eta_{\text{elec}}\,\eta_p\,E_{\text{use}}\left(\frac{C_L^{3/2}}{C_D}\right)\frac{\sqrt{\frac{1}{2}\rho S}}{W^{3/2}}`,
                    ]}
                    glossary={[
                      { sym: 'm_{\\text{batt}}', desc: 'Effective battery', unit: formatQuantity(mBatt, 'mass', unitSystem, 0) },
                      { sym: 'e_{\\text{batt}}', desc: 'Specific energy', unit: `${config.batteryWhPerKg.toFixed(0)} Wh/kg` },
                      { sym: '\\eta_{\\text{elec}}', desc: 'Motor/ESC eff.', unit: '0.90' },
                      { sym: 'R, E', desc: 'Range & endurance', unit: `${unitLabel('range', unitSystem)}, hr` },
                    ]}
                    liveValues={[
                      { label: 'Battery', value: formatQuantity(mBatt, 'mass', unitSystem, 0) },
                      { label: 'Usable', value: `${eUsableKwh.toFixed(1)} kWh` },
                      { label: 'Range', value: formatQuantity(output.range_km, 'range', unitSystem, 0) },
                      { label: 'Endurance', value: `${output.endurance_hr.toFixed(2)} hr` },
                    ]}
                  />
                );
              }
              if (pMode === 'glider') {
                return (
                  <EquationCard
                    index={9}
                    title="Unpowered Glide Range & Endurance"
                    subtitle="Zero fuel/battery energy storage; glide distance scales directly with height AGL and L/D"
                    equations={[
                      String.raw`R_{\text{glide}} = h_{\text{AGL}}\left(\frac{L}{D}\right) = h_{\text{AGL}}\left(\frac{C_L}{C_D}\right), \quad E_{\text{still-air}} = \frac{h_{\text{AGL}}}{V_{\text{sink}}}`,
                      String.raw`V_{\text{sink}} = \frac{D\,V}{W} = \sqrt{\frac{2W}{\rho S}}\frac{C_D}{C_L^{3/2}}`,
                    ]}
                    glossary={[
                      { sym: 'L/D', desc: 'Instantaneous glide', unit: output.ld_ratio.toFixed(2) },
                      { sym: 'V_{\\text{sink}}', desc: 'Sink rate', unit: unitLabel('roc', unitSystem) },
                      { sym: 'h_{\\text{AGL}}', desc: 'Height above ground', unit: unitLabel('altitude', unitSystem) },
                      { sym: 'R, E', desc: 'Powered cruise', unit: '— (Unpowered)' },
                    ]}
                    liveValues={[
                      { label: 'L/D', value: output.ld_ratio.toFixed(2) },
                      { label: 'Sink Rate', value: formatQuantity(output.sink_rate_ms, 'roc', unitSystem, unitSystem === 'si' ? 2 : 0) },
                      { label: 'Cruise Range', value: '—' },
                      { label: 'Endurance', value: '—' },
                    ]}
                  />
                );
              }
              return (
                <EquationCard
                  index={9}
                  title="Breguet Propeller Range & Endurance"
                  subtitle="Strict-SI mass-based BSFC formulation accounting for reserve fuel mass"
                  equations={[
                    String.raw`R\,[\text{km}] = \frac{\eta_p}{1000\,g_0\,\text{BSFC}}\left(\frac{C_L}{C_D}\right)\ln\!\left(\frac{m_{\text{tot}}}{m_{\text{final}}}\right), \quad m_{\text{final}} = m_{\text{tot}} - \max(0, m_{\text{fuel}} - m_{\text{res}})`,
                    String.raw`E\,[\text{hr}] = \frac{\eta_p}{3600\,g_0\,\text{BSFC}}\left(\frac{C_L^{3/2}}{C_D}\right)\sqrt{2\rho S}\left(\frac{1}{\sqrt{m_{\text{final}}g_0}} - \frac{1}{\sqrt{m_{\text{tot}}g_0}}\right)`,
                  ]}
                  glossary={[
                    { sym: '\\text{BSFC}', desc: 'Mass fuel flow/W', unit: 'kg/(W·s)' },
                    { sym: 'm_{\\text{res}}', desc: 'Reserve fuel', unit: formatQuantity(config.reserve_fuel_kg, 'mass', unitSystem, 1) },
                    { sym: 'R', desc: 'Cruise range', unit: unitLabel('range', unitSystem) },
                    { sym: 'E', desc: 'Endurance', unit: 'hr' },
                  ]}
                  liveValues={[
                    { label: 'Usable Fuel', value: formatQuantity(Math.max(0, config.fuel_mass_kg - config.reserve_fuel_kg), 'mass', unitSystem, 0) },
                    { label: 'Reserve', value: formatQuantity(config.reserve_fuel_kg, 'mass', unitSystem, 0) },
                    { label: 'Range', value: formatQuantity(output.range_km, 'range', unitSystem, 0) },
                    { label: 'Endurance', value: `${output.endurance_hr.toFixed(2)} hr` },
                  ]}
                />
              );
            })()}

            {/* 10. Takeoff & Landing Field Performance */}
            <EquationCard
              index={10}
              title="Takeoff & Landing Field Performance"
              subtitle={`Dry paved runway ground roll & ${formatQuantity(15.24, 'length', unitSystem, 1)} obstacle clearance (Raymer / Anderson)`}
              equations={[
                String.raw`S_{G,\text{TO}} = \frac{W\,V_{\text{LOF}}^2}{2g_0\bigl[T - D - \mu_r(W - L)\bigr]_{0.7 V_{\text{LOF}}}}, \quad S_{\text{TO},50} = S_{G,\text{TO}} + S_{\text{rot}} + S_{\text{tr}} + \frac{h_{\text{obs}} - h_{\text{tr}}}{\tan\gamma_{1.2V_S}}`,
                String.raw`S_{\text{LDG},50} = \frac{h_{\text{obs}} - h_{\text{fl}}}{\tan 3^\circ} + S_{\text{fl}} + S_{\text{free}} + \frac{W\,V_{\text{TD}}^2}{2g_0\bigl[\mu_b(W - L) + D\bigr]_{0.7 V_{\text{TD}}}}`,
              ]}
              glossary={[
                { sym: '\\mu_r, \\mu_b', desc: 'Rolling / braking', unit: '0.04 / 0.40' },
                { sym: 'h_{\\text{obs}}', desc: 'Obstacle height', unit: formatQuantity(15.24, 'length', unitSystem, 1) },
                { sym: 'V_{\\text{LOF}}, V_{\\text{TD}}', desc: 'Liftoff / touchdown', unit: '1.15 V_S' },
                { sym: 'V_{\\text{app}}', desc: 'Approach speed', unit: '1.30 V_S (3°)' },
              ]}
              liveValues={[
                {
                  label: 'TO Roll',
                  value:
                    output.takeoffGroundRollM !== null
                      ? formatQuantity(output.takeoffGroundRollM, 'length', unitSystem, 0)
                      : '—',
                },
                {
                  label: `TO (${formatQuantity(15.24, 'length', unitSystem, 0)})`,
                  value:
                    output.takeoffDistance50ftM !== null
                      ? formatQuantity(output.takeoffDistance50ftM, 'length', unitSystem, 0)
                      : '—',
                },
                {
                  label: 'Ldg Roll',
                  value: formatQuantity(output.landingGroundRollM, 'length', unitSystem, 0),
                },
                {
                  label: `Ldg (${formatQuantity(15.24, 'length', unitSystem, 0)})`,
                  value: formatQuantity(output.landingDistance50ftM, 'length', unitSystem, 0),
                },
              ]}
            />
          </div>
        </section>

        {/* SECTION 2: AeroSandbox & C172S POH Validation Table */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold tracking-wider text-slate-400 uppercase">
              Section 2 — Live AeroSandbox &amp; C172S POH Validation Table
            </h3>
            <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
              6 / 6 Benchmark Cases Evaluated Live
            </span>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/60">
            <table className="w-full min-w-[780px] text-left text-xs">
              <thead className="border-b border-slate-800 bg-slate-950/70 text-[11px] text-slate-400 uppercase">
                <tr>
                  <th className="px-4 py-2.5">Scenario</th>
                  <th className="px-3 py-2.5 text-right">MTOW (kg)</th>
                  <th className="px-3 py-2.5 text-right">CD0</th>
                  <th className="px-3 py-2.5 text-right">CL (TS / ASB)</th>
                  <th className="px-3 py-2.5 text-right">CDi (TS / ASB)</th>
                  <th className="px-3 py-2.5 text-right">L/D (TS / ASB)</th>
                  <th className="px-3 py-2.5 text-right">SM% (TS / ASB)</th>
                  <th className="px-3 py-2.5 text-right">Range (km)</th>
                  <th className="px-4 py-2.5 text-right">CL Δ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 font-mono">
                {benchmarkRows.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-800/30">
                    <td className="px-4 py-2 font-sans font-medium text-slate-200">
                      {row.id}
                    </td>
                    <td className="px-3 py-2 text-right text-slate-300">
                      {row.actual.weights.m_tot_kg.toFixed(1)}
                    </td>
                    <td className="px-3 py-2 text-right text-slate-300">
                      {row.actual.cd0.toFixed(4)}
                    </td>
                    <td className="px-3 py-2 text-right text-slate-100">
                      {row.actual.cl.toFixed(3)}{' '}
                      <span className="text-slate-500">/ {row.exp.cl.toFixed(3)}</span>
                    </td>
                    <td className="px-3 py-2 text-right text-slate-100">
                      {row.actual.cdi.toFixed(4)}{' '}
                      <span className="text-slate-500">/ {row.exp.cdi.toFixed(4)}</span>
                    </td>
                    <td className="px-3 py-2 text-right text-sky-300">
                      {row.actual.ld_ratio.toFixed(2)}{' '}
                      <span className="text-slate-500">/ {row.exp.ld_ratio.toFixed(2)}</span>
                    </td>
                    <td
                      className={`px-3 py-2 text-right ${
                        row.actual.static_margin < 0
                          ? 'text-red-400'
                          : 'text-emerald-400'
                      }`}
                    >
                      {(row.actual.static_margin * 100).toFixed(1)}%{' '}
                      <span className="text-slate-500">
                        / {(row.exp.static_margin * 100).toFixed(1)}%
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right text-slate-300">
                      {row.actual.range_km.toFixed(1)}{' '}
                      <span className="text-slate-500">/ {row.exp.range_km.toFixed(1)}</span>
                    </td>
                    <td className="px-4 py-2 text-right">
                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                        {row.clErrPct.toFixed(2)}%
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-900/40 px-4 py-3 text-xs leading-relaxed text-slate-400">
            <span className="font-semibold text-slate-200">
              Baseline Spec Provenance:
            </span>{' '}
            Reference aircraft parameters are anchored to the{' '}
            <span className="text-slate-200">
              Cessna 172S Skyhawk SP Pilot&apos;s Operating Handbook (POH)
            </span>{' '}
            and{' '}
            <span className="text-slate-200">
              Jane&apos;s All the World&apos;s Aircraft
            </span>
            . Tail reference areas reflect full fixed + movable surface planforms (
            <MathFormula tex="S_h = 3.35\text{ m}^2" /> = 21.56 ft² stabilizer +
            14.53 ft² elevators; <MathFormula tex="S_v = 1.73\text{ m}^2" /> = 11.24 ft²
            fin + 7.43 ft² rudder). Clean stall speed <MathFormula tex="V_{S1}" /> is
            computed internally as altitude <MathFormula tex="\text{TAS}" /> and
            presented in the cockpit primary readout as sea-level equivalent{' '}
            <MathFormula tex="\text{EAS} = \text{TAS}\sqrt{\rho/\rho_0}" /> (~53–56 kt,
            consistent with POH calibrated airspeed).
          </div>
        </section>

        {/* SECTION 3: General Aviation Reference (Collapsible Accordion) */}
        <section className="rounded-xl border border-slate-800 bg-slate-900/40">
          <button
            type="button"
            onClick={() => setRefOpen(!refOpen)}
            className="flex w-full cursor-pointer items-center justify-between px-4 py-3 text-left transition hover:bg-slate-800/40"
          >
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-xs font-semibold tracking-wider text-slate-200 uppercase">
                Section 3 — General Aviation Performance Reference
              </span>
              <span className="rounded border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-300">
                Reference Only — Not Active in Solver
              </span>
            </div>
            <span className="font-mono text-xs text-slate-400">
              {refOpen ? '▲ Collapse' : '▼ Expand'}
            </span>
          </button>

          {refOpen && (
            <div className="grid grid-cols-1 gap-4 border-t border-slate-800 p-4 md:grid-cols-2">
              <div className="min-w-0 rounded-lg border border-slate-800 bg-slate-950/60 p-3.5 text-xs">
                <h4 className="font-semibold text-slate-200">
                  Level Turn Load Factor &amp; Turn Radius
                </h4>
                <MathFormula
                  tex={String.raw`n = \frac{1}{\cos\phi}, \quad R_{\text{turn}} = \frac{V^2}{g_0 \tan\phi}, \quad \omega = \frac{g_0 \tan\phi}{V}`}
                  displayMode
                />
                <p className="mt-1.5 text-[11px] text-slate-400">
                  <MathFormula tex="\phi" /> bank angle (rad), <MathFormula tex="n" /> load
                  factor (g), <MathFormula tex="R_{\text{turn}}" /> turn radius (m),{' '}
                  <MathFormula tex="\omega" /> turn rate (rad/s). Stall speed increases by{' '}
                  <MathFormula tex="\sqrt{n}" /> in sustained level turns.
                </p>
              </div>

              <div className="min-w-0 rounded-lg border border-slate-800 bg-slate-950/60 p-3.5 text-xs">
                <h4 className="font-semibold text-slate-200">
                  Parabolic Drag Polar &amp; Oswald Efficiency
                </h4>
                <MathFormula
                  tex={String.raw`C_D = C_{D0} + \frac{C_L^2}{\pi\,AR\,e}, \quad e_{\text{eff}} = \frac{C_L^2}{\pi\,AR\,C_{Di}}`}
                  displayMode
                />
                <p className="mt-1.5 text-[11px] text-slate-400">
                  Classical parabolic approximation for preliminary sizing. PlaneMod Pro computes{' '}
                  <MathFormula tex="C_{Di}" /> directly via 3D Kutta-Joukowski force
                  integration in the VLM solver.
                </p>
              </div>

              <div className="min-w-0 rounded-lg border border-slate-800 bg-slate-950/60 p-3.5 text-xs">
                <h4 className="font-semibold text-slate-200">
                  Best Glide / Maximum L/D Condition
                </h4>
                <MathFormula
                  tex={String.raw`C_{D0} = C_{Di} \implies C_{L,\text{md}} = \sqrt{\pi\,AR\,e\,C_{D0}}, \quad \left(\frac{L}{D}\right)_{\max} = \frac{1}{2}\sqrt{\frac{\pi\,AR\,e}{C_{D0}}}`}
                  displayMode
                />
                <p className="mt-1.5 text-[11px] text-slate-400">
                  Maximum lift-to-drag ratio (best glide range speed{' '}
                  <MathFormula tex="V_{bg}" />) occurs where zero-lift parasite drag
                  equals induced drag.
                </p>
              </div>

              <div className="min-w-0 rounded-lg border border-slate-800 bg-slate-950/60 p-3.5 text-xs">
                <h4 className="font-semibold text-slate-200">
                  Jet Breguet Range (For Comparison)
                </h4>
                <MathFormula
                  tex={String.raw`R_{\text{jet}} = \frac{V}{g_0\,\text{TSFC}}\left(\frac{C_L}{C_D}\right)\ln\!\left(\frac{m_i}{m_f}\right)`}
                  displayMode
                />
                <p className="mt-1.5 text-[11px] text-slate-400">
                  Unlike piston-propeller aircraft (whose range depends on{' '}
                  <MathFormula tex="\eta_p" /> and is independent of <MathFormula tex="V" />{' '}
                  at fixed <MathFormula tex="L/D" />), jet range scales linearly with true
                  airspeed <MathFormula tex="V" /> and thrust-specific fuel consumption{' '}
                  <MathFormula tex="\text{TSFC}" />.
                </p>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
