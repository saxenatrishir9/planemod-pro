# PlaneMod Pro v2.0

**Real-Time Browser-Based Conceptual Aircraft Sizing & Aerodynamic Analysis**

**Live App:** [https://planemodpro.vercel.app](https://planemodpro.vercel.app)

![PlaneMod Pro 3D Cockpit](docs/cockpit.png)
![PlaneMod Pro Physics & Formulas](docs/physics.png)

PlaneMod Pro is a 100% client-side, zero-backend conceptual aircraft design and aerodynamics sandbox. A coupled TypeScript horseshoe Vortex Lattice Method (VLM) solver, Raymer empirical drag and structural weight buildup, and procedural Three.js / React Three Fiber 3D cockpit execute deterministically in the browser under strict internal SI units.

---

## What's New in v2.0 (Core Capabilities)

- **Multi-Aircraft Fleet Presets:** Switch cleanly between **Cessna 172S Skyhawk** (Fixed-Pitch, high-wing), **Cirrus SR22 (G6)** (Constant-Speed, composite low-wing), **Schleicher ASK-21** (Unpowered Glider, mid-wing T-tail), and **Pipistrel Velis Electro** (Battery-Electric, high-wing T-tail), or customize wing mount (`high` / `mid` / `low`) and tail layout (`conventional` / `t_tail`).
- **High-Lift & Field Performance:** Plain, Slotted, and Fowler flap modeling with Glauert VLM zero-lift shift (with $>25^\circ$ saturation), $\Delta C_{L,\max}$, $\Delta C_{D0,\text{flap}}$, $\Delta C_{m,\text{flap}}$, and dry paved-runway Takeoff & Landing ground roll and 50 ft (15.24 m) obstacle distances.
- **Propulsion & Blade Pitch Physics:** Four propulsion architectures—**Fixed-Pitch** (Gagg-Farrar lapse + speed-ratio RPM/efficiency derate), **Constant-Speed** (governed RPM with live $\beta_{0.75}(V)$ blade pitch twist), **Electric** (constant battery mass, zero altitude power lapse, Wh/kg range & endurance), and **Glider** (zero thrust, sink-rate polar, $L/D$ glide).
- **Physical Feasibility Guardrails:** Real-time envelope checks for FAR 23 propeller ground clearance ($< 0.18\text{ m}$), 5° bank wingtip and deployed flap ground strike, takeoff rotation tailstrike angle ($< 9^\circ$), $V_{FE}$ flap overspeed, vertical tail volume coefficient $V_v$, material-aware structural AR limits, static margin bounds ($0\text{–}35\%$), Mach $> 0.50$, and wing tank fuel capacity.
- **Ghost Compare & In-Flight Mode:** Pin any configuration as an immutable Ghost snapshot for side-by-side 3D wireframe overlay, overlaid Drag Polar / Power Curve traces, and semantic KPI deltas; toggle between Hangar inspection and dynamic In-Flight mode with altitude-reactive sky, slipstream streaks, and an alias-safe procedural motion-blur prop disc.
- **Live Physics & Formulas Reference:** 12 interactive KaTeX equation modules pulling live, unit-converted solver values across **SI** and **Imperial** displays alongside a live 6-case MIT AeroSandbox validation table.

---

## Aerodynamic Modeling & Engineering Honesty Note

- **Airfoil Camber Proxy vs. Production Sections:** The thin-airfoil VLM evaluates closed-form NACA 4-digit camber slopes ($dz/dx$) at 3/4-chord collocation points as calibrated aerodynamic proxies for proprietary or tabulated production airfoils—including the Cirrus SR22 **John Roncz** wing section, the ASK-21 blended **Wortmann FX S02-196 (root) $\to$ FX 60-126 (tip)** sections, and the Velis Electro **IMD 029-b** section (while the Cessna 172S uses a direct analytical **NACA 2412** match). Real airfoil thickness ($t/c$) and laminar boundary-layer drag reductions are captured separately via the Raymer form factor ($FF_w$) and preset-specific laminar scaling ($k_{\text{lam}}$).
- **Linear Potential Flow & Symmetric VLM:** The VLM solves steady symmetric longitudinal flight ($N = 96$ panels across main wing + horizontal tail) using `Float64Array` Gaussian elimination with partial pivoting. Stall is flagged heuristically where spanwise $c_l(y) > c_{l,\max}$ rather than solving separated post-stall Navier-Stokes flow.
- **Stall Speed & Tail Reference Convention:** Stall speeds ($V_{S1}$ / $V_{S0}$) are computed internally as altitude True Airspeed (TAS) and presented in the primary cockpit KPI as sea-level equivalent airspeed ($\text{EAS} = \text{TAS}\sqrt{\rho/\rho_0}$). Tail areas ($S_h$, $S_v$) include both fixed stabilizers and movable control surfaces.

---

## Validation vs. MIT AeroSandbox

Reference checks in [benchmark/benchmark_cases.json](benchmark/benchmark_cases.json) (generated via [benchmark/generate_truth.py](benchmark/generate_truth.py) using MIT **AeroSandbox**) verify solver parity (~0.03–0.39% $C_L$ agreement, $< 0.8\%$ $C_{Di}$ agreement):

| Scenario | MTOW (kg) | $C_{D0}$ | $C_L$ (TS / ASB) | $C_{Di}$ (TS / ASB) | $L/D$ (TS / ASB) | Static Margin (TS / ASB) | Range (km, TS / ASB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `c172s_cruise` | 1157.21 | 0.03111 | 0.3271 / 0.3282 | 0.00439 / 0.00436 | 9.216 / 9.255 | 21.9% / 21.8% | 1103.4 / 1108.1 |
| `c172s_high_aoa_stall` | 1157.21 | 0.03265 | 1.3645 / 1.3688 | 0.07884 / 0.07858 | 12.239 / 12.307 | 21.5% / 21.6% | 1465.3 / 1473.5 |
| `c172s_long_wing_cfrp` | 1169.30 | 0.03201 | 0.3809 / 0.3810 | 0.00297 / 0.00296 | 10.889 / 10.898 | 21.4% / 21.4% | 1289.4 / 1290.5 |
| `c172s_swept_wing` | 1167.43 | 0.03087 | 0.3163 / 0.3175 | 0.00416 / 0.00415 | 9.031 / 9.065 | 102.7% / 102.3% | 1071.2 / 1075.2 |
| `c172s_retractable_gear` | 1157.21 | 0.02109 | 0.3271 / 0.3282 | 0.00439 / 0.00436 | 12.839 / 12.899 | 21.9% / 21.8% | 1537.2 / 1544.4 |
| `c172s_unstable_tail` | 1147.13 | 0.02977 | 0.3203 / 0.3216 | 0.00421 / 0.00418 | 9.427 / 9.473 | -14.2% / -14.1% | 1139.2 / 1144.7 |

---

## Tech Stack & Verification

- **Core:** React 19, TypeScript, Vite, Zustand, Tailwind CSS
- **3D & Analytics:** Three.js, `@react-three/fiber`, `@react-three/drei`, Plotly (`plotly.js-basic-dist-min`), KaTeX
- **Testing & Quality:** Vitest, Oxlint — **303 automated unit & physics audit tests** across 4 suites (`physics.test.ts`, `audit.test.ts`, `ghostCompare.test.ts`, `urlState.test.ts`) covering AeroSandbox validation, aerodynamic monotonicity sweeps, extreme bound fuzzing, M3 guardrails, Ghost Compare deltas, and backward-compatible `?cfg=` URL state.

```bash
# Install dependencies
npm install

# Start local dev server
npm run dev

# Run full Vitest suite (303 tests)
npx vitest run

# Run linter
npm run lint

# Typecheck and build production bundle
npm run build
```
