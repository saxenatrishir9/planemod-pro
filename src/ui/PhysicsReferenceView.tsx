import { useMemo, useState } from 'react';
import benchmarkData from '../../benchmark/benchmark_cases.json';
import { analyze } from '../physics/analyze.ts';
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
                0{index}
              </span>
              <h3 className="text-sm font-semibold text-white">{title}</h3>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-400">{subtitle}</p>
          </div>
          <span className="shrink-0 rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
            Active V1 Solver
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

        {/* SECTION 1: 8 Active Solver Equation Cards */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold tracking-wider text-slate-400 uppercase">
              Section 1 — Active V1 Solver Equations
            </h3>
            <span className="text-[11px] text-slate-500">
              8 Coupled Modules · Real-time Telemetry
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* 1. ISA Standard Atmosphere */}
            <EquationCard
              index={1}
              title="ISA Standard Atmosphere"
              subtitle="Troposphere lapse & stratosphere isothermal pressure + Sutherland viscosity"
              equations={[
                String.raw`T = \begin{cases} T_0 - L\,h & h \le 11{,}000\text{ m} \\ 216.65\text{ K} & h > 11{,}000\text{ m} \end{cases}, \quad P = \begin{cases} P_0 \left(\frac{T}{T_0}\right)^{\frac{g_0}{R\,L}} & h \le 11{,}000\text{ m} \\ P_{11}\exp\!\left(-\frac{g_0(h-11{,}000)}{R\,T}\right) & h > 11{,}000\text{ m} \end{cases}`,
                String.raw`\rho = \frac{P}{R\,T}, \quad \mu = 1.716\times 10^{-5}\left(\frac{T}{273.15}\right)^{1.5}\frac{273.15 + 110.4}{T + 110.4}`,
              ]}
              glossary={[
                { sym: 'T_0, P_0', desc: 'Sea-level ISA', unit: '288.15 K, 101325 Pa' },
                { sym: 'L', desc: 'Lapse rate', unit: '0.0065 K/m' },
                { sym: '\\rho', desc: 'Air density', unit: 'kg/m³ (slug/ft³)' },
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

            {/* 2. Wing Planform Geometry & MAC */}
            <EquationCard
              index={2}
              title="Wing Planform Geometry & MAC"
              subtitle="Trapezoidal aspect ratio, root/tip chords, mean aerodynamic chord, and wing AC"
              equations={[
                String.raw`AR = \frac{b^2}{S}, \quad c_r = \frac{2S}{b(1+\lambda)}, \quad c_t = \lambda c_r, \quad \bar{c} = \frac{2}{3}c_r\frac{1+\lambda+\lambda^2}{1+\lambda}`,
                String.raw`y_{\text{mac}} = \frac{b}{6}\frac{1+2\lambda}{1+\lambda}, \quad x_{AC,w} = x_{LE,r} + y_{\text{mac}}\tan\Lambda_{LE} + 0.25\,\bar{c}`,
              ]}
              glossary={[
                { sym: 'b, S', desc: 'Span & ref area', unit: 'm, m² (ft, ft²)' },
                { sym: '\\lambda', desc: 'Taper ratio', unit: '–' },
                { sym: '\\bar{c}', desc: 'Mean aero chord', unit: 'm (ft)' },
                { sym: 'x_{AC,w}', desc: 'Wing aero center', unit: 'm (ft)' },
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

            {/* 3. Coupled Weight Snowball Loop */}
            <EquationCard
              index={3}
              title="Coupled Weight Snowball Loop"
              subtitle="Baseline-anchored C172S empty mass (743 kg) scaled with Raymer exponents & material factor"
              equations={[
                String.raw`m_w = k_{\text{mat}}\,105\left(\frac{S}{S_0}\right)^{0.758}\left(\frac{AR}{AR_0}\right)^{0.60}\left(\frac{1}{\cos\Lambda_{c/4}}\right)^{0.90}\left(\frac{(t/c)_0}{t/c}\right)^{0.30}\left(\frac{N_z m_{\text{tot}}}{N_{z,0} m_{\text{tot},0}}\right)^{0.49}`,
                String.raw`m_{\text{empty}} = m_w + m_{\text{fus}} + m_{\text{tail}} + m_{\text{prop}} + m_{\text{sys}}, \quad m_{\text{tot}}^{(k+1)} = m_{\text{empty}}^{(k)} + m_{\text{fuel}} + m_{\text{pay}}`,
              ]}
              glossary={[
                { sym: 'k_{\\text{mat}}', desc: 'Material factor', unit: '0.85–1.10' },
                { sym: 'N_z', desc: 'Ultimate load', unit: '5.7 g' },
                { sym: 'm_{\\text{empty}}', desc: 'Empty mass', unit: 'kg' },
                { sym: 'm_{\\text{tot}}', desc: 'Takeoff mass', unit: 'kg' },
              ]}
              liveValues={[
                { label: 'Material', value: config.material.toUpperCase() },
                { label: 'm_wing', value: formatQuantity(output.weights.m_wing_kg, 'mass', unitSystem, 0) },
                { label: 'm_empty', value: formatQuantity(output.weights.m_empty_kg, 'mass', unitSystem, 0) },
                { label: 'MTOW', value: formatQuantity(output.weights.m_tot_kg, 'mass', unitSystem, 1) },
              ]}
            />

            {/* 4. Raymer Component Parasite Drag Buildup */}
            <EquationCard
              index={4}
              title="Raymer Parasite Drag Buildup"
              subtitle="Turbulent flat-plate skin friction, form factors, Torenbeek fuselage wetted area & D/q"
              equations={[
                String.raw`C_{f,i} = \frac{0.455}{\left(\log_{10}\max(Re_i, 10^4)\right)^{2.58}(1 + 0.144M^2)^{0.65}}, \quad FF_w = \left(1 + \frac{0.6}{(x/c)_m}\frac{t}{c} + 100\left(\frac{t}{c}\right)^4\right)M_{\text{sweep}}`,
                String.raw`C_{D0} = \frac{1.07}{S}\sum_i C_{f,i}\,FF_i\,Q_i\,S_{\text{wet},i} + \frac{(D/q)_{\text{gear}} + 0.045 + 0.040}{S}`,
              ]}
              glossary={[
                { sym: 'C_{f,i}', desc: 'Skin friction (Eq 12.27)', unit: '–' },
                { sym: 'FF_i, Q_i', desc: 'Form & interference', unit: '–' },
                { sym: 'S_{\\text{wet},i}', desc: 'Wetted area', unit: 'm²' },
                { sym: '(D/q)_{\\text{gear}}', desc: '0.162 fixed / 0 retr.', unit: 'm²' },
              ]}
              liveValues={[
                { label: 'CD0', value: output.cd0.toFixed(5) },
                {
                  label: 'Gear',
                  value: config.retractable_gear
                    ? 'Retracted (0)'
                    : `Fixed (${formatQuantity(0.162, 'area', unitSystem, 2)})`,
                },
                { label: 'CD_total', value: output.cd_total.toFixed(5) },
                {
                  label: 'Drag',
                  value:
                    unitSystem === 'si'
                      ? `${output.drag_n.toFixed(1)} N`
                      : `${(output.drag_n * 0.2248089431).toFixed(1)} lbf`,
                },
              ]}
            />

            {/* 5. Horseshoe Vortex Lattice Method */}
            <EquationCard
              index={5}
              title="Horseshoe Vortex Lattice Method (VLM)"
              subtitle="Symmetric Biot-Savart AIC matrix (N=96) over wing + H-tail with NACA camber slopes"
              equations={[
                String.raw`\mathbf{v}_{AB}(\mathbf{P}) = \frac{\Gamma}{4\pi}\frac{(r_1 + r_2)(\mathbf{r}_1 \times \mathbf{r}_2)}{r_1 r_2(r_1 r_2 + \mathbf{r}_1\cdot\mathbf{r}_2) + \epsilon^2}, \quad \sum_{k=1}^{N} A_{ik}\Gamma_k = -\mathbf{V}_\infty\cdot\mathbf{n}_i`,
                String.raw`\mathbf{F}_i = \rho\,\Gamma_i\left(\mathbf{V}_{\text{tot}}(\mathbf{x}_{v,i}) \times \mathbf{dl}_i\right), \quad C_L = \frac{L}{q_\infty S}, \quad C_{Di} = \frac{D_i}{q_\infty S}`,
              ]}
              glossary={[
                { sym: '\\Gamma_k', desc: 'Horseshoe strength', unit: 'm²/s' },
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

            {/* 6. Longitudinal Static Stability */}
            <EquationCard
              index={6}
              title="Longitudinal Static Stability"
              subtitle="Finite-difference alpha perturbation across wing + tail (z_tail = -0.60 m)"
              equations={[
                String.raw`C_{m\alpha} = \frac{C_m(\alpha + \Delta\alpha) - C_m(\alpha)}{\Delta\alpha}, \quad C_{L\alpha} = \frac{C_L(\alpha + \Delta\alpha) - C_L(\alpha)}{\Delta\alpha}`,
                String.raw`\text{SM} = -\frac{C_{m\alpha}}{C_{L\alpha}} = \frac{x_{NP} - x_{CG}}{\bar{c}}, \quad x_{NP} = x_{CG} + \text{SM}\cdot\bar{c}`,
              ]}
              glossary={[
                { sym: 'C_{m\\alpha}', desc: 'Pitch stiffness', unit: 'rad⁻¹' },
                { sym: 'x_{CG}', desc: 'Center of gravity', unit: 'm' },
                { sym: 'x_{NP}', desc: 'Neutral point', unit: 'm' },
                { sym: '\\text{SM}', desc: 'Static margin', unit: '%' },
              ]}
              liveValues={[
                { label: 'Cm_α', value: `${output.cm_alpha_per_rad.toFixed(3)} /rad` },
                { label: 'x_CG', value: formatQuantity(config.x_cg_m, 'length', unitSystem, 2) },
                { label: 'x_NP', value: formatQuantity(output.x_np_m, 'length', unitSystem, 2) },
                { label: 'SM', value: `${(output.static_margin * 100).toFixed(1)}%` },
              ]}
            />

            {/* 7. Power Lapse, Clean Stall & Rate of Climb */}
            <EquationCard
              index={7}
              title="Piston Power Lapse, Stall & Rate of Climb"
              subtitle="Gagg-Farrar altitude lapse, fixed-pitch prop climb RPM/advance-ratio derate, V_S1, and RoC"
              equations={[
                String.raw`P_{\text{shaft}} = P_{\max,0}\max\!\left(0,\,\frac{\rho/\rho_0 - 0.12}{0.88}\right)(0.78 + 0.22\,r_V), \quad P_{\text{avail}} = \eta_p\,r_V^{0.57}\,P_{\text{shaft}}`,
                String.raw`r_V = \text{clamp}\!\left(\frac{V}{63.0},\,0.25,\,1.0\right), \quad \text{RoC} = \frac{P_{\text{avail}} - D\,V}{W}, \quad V_{S1,\text{EAS}} = \sqrt{\frac{2W}{\rho_0 S\,(0.90\,c_{l,\max}\cos\Lambda_{c/4})}}`,
              ]}
              glossary={[
                { sym: '\\eta_p', desc: 'Cruise prop eff.', unit: '–' },
                { sym: 'r_V', desc: 'Climb speed ratio', unit: '0.25–1.00' },
                { sym: 'V_{S1,\\text{EAS}}', desc: 'Sea-level eq. stall', unit: 'm/s (kt)' },
                { sym: '\\text{RoC}', desc: 'Rate of climb', unit: 'm/s (fpm)' },
              ]}
              liveValues={[
                { label: 'P_avail', value: formatQuantity(output.p_avail_w, 'power', unitSystem, 1) },
                { label: 'RoC', value: formatQuantity(output.roc_ms, 'roc', unitSystem, unitSystem === 'si' ? 2 : 0) },
                { label: 'V_S1 (EAS)', value: formatQuantity(vStallEas, 'airspeed', unitSystem, 1) },
                { label: 'V_S1 (TAS)', value: formatQuantity(output.v_stall_ms, 'airspeed', unitSystem, 1) },
              ]}
            />

            {/* 8. Breguet Propeller Range & Endurance */}
            <EquationCard
              index={8}
              title="Breguet Propeller Range & Endurance"
              subtitle="Strict-SI mass-based BSFC formulation accounting for reserve fuel mass"
              equations={[
                String.raw`R\,[\text{km}] = \frac{\eta_p}{1000\,g_0\,\text{BSFC}}\left(\frac{C_L}{C_D}\right)\ln\!\left(\frac{m_{\text{tot}}}{m_{\text{final}}}\right), \quad m_{\text{final}} = m_{\text{tot}} - \max(0, m_{\text{fuel}} - m_{\text{res}})`,
                String.raw`E\,[\text{hr}] = \frac{\eta_p}{3600\,g_0\,\text{BSFC}}\left(\frac{C_L^{3/2}}{C_D}\right)\sqrt{2\rho S}\left(\frac{1}{\sqrt{m_{\text{final}}g_0}} - \frac{1}{\sqrt{m_{\text{tot}}g_0}}\right)`,
              ]}
              glossary={[
                { sym: '\\text{BSFC}', desc: 'Mass fuel flow/W', unit: 'kg/(W·s)' },
                { sym: 'm_{\\text{res}}', desc: 'Reserve fuel', unit: formatQuantity(config.reserve_fuel_kg, 'mass', unitSystem, 1) },
                { sym: 'R', desc: 'Cruise range', unit: 'km (NM)' },
                { sym: 'E', desc: 'Endurance', unit: 'hr' },
              ]}
              liveValues={[
                { label: 'Usable Fuel', value: formatQuantity(Math.max(0, config.fuel_mass_kg - config.reserve_fuel_kg), 'mass', unitSystem, 0) },
                { label: 'Reserve', value: formatQuantity(config.reserve_fuel_kg, 'mass', unitSystem, 0) },
                { label: 'Range', value: formatQuantity(output.range_km, 'range', unitSystem, 0) },
                { label: 'Endurance', value: `${output.endurance_hr.toFixed(2)} hr` },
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
                Reference Only — Not Active in V1 Solver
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
                  Classical parabolic approximation for preliminary sizing. V1 computes{' '}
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
