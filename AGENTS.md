# PlaneMod Pro — Engineering & Architecture Constitution

## 1. Mission & Core Architecture
PlaneMod Pro is a 100% browser-based, interactive 3D conceptual aircraft design and aerodynamics sandbox (V1 baseline: **Cessna 172S Skyhawk**).
- **Zero Backend / $0 Hosting:** All physics, VLM linear algebra, and 3D procedural geometry execute strictly client-side in TypeScript/React. Deploy target is static hosting (Vercel). Do NOT introduce Python servers, FastAPI, Docker, databases, or user authentication.
- **Tech Stack:** Vite + React + TypeScript + Vitest (Slice 1). React Three Fiber (`@react-three/fiber`, `@react-three/drei`), Three.js, Tailwind CSS, Zustand, and Plotly.js (Slices 2–4).
- **Offline Truth:** `benchmark/` holds our offline Python + AeroSandbox reference generator and `benchmark/benchmark_cases.json`.

## 2. Hard Rules (Never Violate)
1. **Strict SI Units Internally:** Every physics function in `src/physics/` operates exclusively in SI (`m`, `m^2`, `kg`, `N`, `W`, `Pa`, `K`, `s`, `rad` for trig). Unit conversion (SI ↔ Imperial) happens ONLY in the UI display layer.
2. **Never Cheat Tests:** NEVER edit `benchmark/benchmark_cases.json` or weaken tolerances to make a failing physics test pass. Fix the math in `src/physics/`.
3. **Physics-First Validation Gate:** Do NOT install Three.js or build UI components until Slice 1 passes 100% of `npx vitest run` against `benchmark/benchmark_cases.json`.
4. **No Fake Geometry Stretching:** 3D aircraft surfaces (wings, tail, fuselage) MUST be generated procedurally from `AircraftConfig` (NACA 4-digit cross-sections + multi-station fuselage lofting). Never stretch static `.obj`/`.glb` files.
5. **Pure Deterministic Physics:** `src/physics/` must have zero React/DOM dependencies and run in < 10 ms per evaluation so sliders stay responsive at 60 FPS.

## 3. Repository Layout
- `benchmark/` — Offline Python AeroSandbox script (`generate_truth.py`) + locked `benchmark_cases.json`.
- `src/physics/` — Schema/types, ISA atmosphere, Raymer C_D0 buildup, coupled weight snowball loop, custom TypeScript horseshoe VLM, stability & performance (`*.test.ts` alongside).
- `src/scene/` — Procedural 3D Cessna generator (NACA wings/tail, lofted fuselage, gear/struts, CG/NP markers, spanwise lift ribbon).
- `src/store/` — Zustand state store, hard min/max input clamping, URL querycfg=`) serializer.
- `src/ui/` — Desktop-first 3-pane cockpit: 4 input tabs (Wing, Body & Tail, Power & Weight, Flight State), 6 KPI cards, stall/stability/power alert badges, 3 Plotly charts, SI/Imperial toggle, "About the Physics" validation modal.

## 4. Locked V1 Physics Model (Cessna 172S Baseline)
- **ISA Atmosphere:** Troposphere lapse (L = 0.0065 K/m, T_0 = 288.15 K, P_0 = 101325 Pa) clamped at tropopause (h = 11000 m, T = 216.65 K) + Sutherland dynamic viscosity.
- **Parasite Drag (C_D0):** Component Reynolds number + turbulent flat-plate C_f (Raymer Eq. 12.27) + form factors with low-Mach clamp max(1.0, 1.34 M^0.18 (cos Lambda)^0.28) + Torenbeek fuselage wetted area + fixed drag areas (D/q) for landing gear (0 when retracted), struts, and cooling + 7% leakage/protuberance.
- **Coupled Weight Loop:** Baseline-anchored C172S empty mass (743 kg split across wing 105, fuselage 135, tail 22, prop 175, systems 306) scaled via Raymer exponents + structural material factor (`aluminum: 1.00`, `cfrp: 0.85`, `fiberglass: 0.93`, `wood_fabric: 1.10`). Iterate fixed-point loop until |Delta m_tot| < 0.01 kg.
- **Lift, Induced Drag & Stability (Custom TS VLM):** Horseshoe vortex lattice solver over main wing + horizontal tail using Biot-Savart AIC matrix + Gaussian elimination with partial pivoting (`Float64Array`). Outputs C_L, C_Di, spanwise c_l(y), C_m_alpha, Neutral Point x_NP, Static Margin SM, and stall flag (max c_l(y) > c_l,max).
- **Prop Performance:** Gagg-Farrar altitude power lapse P_shaft = P_max,0 * (rho/rho_0 - 0.12)/0.88, Rate of Climb, clean stall speed V_S1, and strict-SI mass-based BSFC Breguet Range & Endurance.

## 5. 4-Slice Execution Order (Build One Slice at a Time)
- **Slice 1:** `src/physics/` + `vitest` suite passing all cases in `benchmark/benchmark_cases.json` within tolerance.
- **Slice 2:** Procedural 3D Cessna in React Three Fiber + 3 test sliders (Wingspan, Sweep, Gear toggle) verifying clean 60 FPS mesh updates.
- **Slice 3:** Full 4-tab input cockpit, 6 KPI cards, alert badges, CG/NP 3D spheres, spanwise lift ribbon, 3 Plotly charts (Drag Polar, Power Curve, Spanwise Lift), and SI/Imperial toggle.
- **Slice 4:** URL `?cfg=` share link, "About the Physics & POH Validation" modal, production build check (`npm run build`).
