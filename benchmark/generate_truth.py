import json
import math
from pathlib import Path
import aerosandbox as asb

G0 = 9.80665
R_AIR = 287.058
GAMMA = 1.4
T0, P0, RHO0, LAPSE = 288.15, 101325.0, 1.225, 0.0065

MATERIAL_FACTORS = {
    "aluminum": 1.00,
    "cfrp": 0.85,
    "fiberglass": 0.93,
    "wood_fabric": 1.10,
}

BASE_C172S = {
    "span_m": 11.00,
    "area_m2": 16.17,
    "taper_ratio": 0.687,
    "sweep_qc_deg": 0.0,
    "dihedral_deg": 1.73,
    "naca_code": "2412",
    "thickness_ratio": 0.12,
    "max_thickness_loc": 0.30,
    "cl_max_section": 1.55,
    "x_le_root_m": 2.15,
    "fuselage_length_m": 8.28,
    "fuselage_diameter_m": 1.15,
    "h_area_m2": 3.35,
    "h_span_m": 3.45,
    "h_arm_m": 4.45,
    "h_tc_ratio": 0.09,
    "v_area_m2": 1.73,
    "v_span_m": 1.50,
    "v_tc_ratio": 0.09,
    "retractable_gear": False,
    "max_power_sl_w": 134226.0,
    "prop_efficiency": 0.80,
    "bsfc_kg_per_ws": 7.604e-8,
    "material": "aluminum",
    "payload_mass_kg": 270.0,
    "fuel_mass_kg": 144.2,
    "reserve_fuel_kg": 22.0,
    "ult_load_factor": 5.7,
    "x_cg_m": 2.65,
    "altitude_m": 2438.4,   # 8,000 ft cruise
    "airspeed_ms": 63.0,    # ~122 KTAS
    "alpha_deg": 2.2,
}


def isa_atmosphere(h_m: float) -> dict:
    if h_m <= 11000.0:
        T = T0 - LAPSE * h_m
        P = P0 * (T / T0) ** (G0 / (R_AIR * LAPSE))
    else:
        T = 216.65
        P_trop = P0 * (T / T0) ** (G0 / (R_AIR * LAPSE))
        P = P_trop * math.exp(-G0 * (h_m - 11000.0) / (R_AIR * T))
    rho = P / (R_AIR * T)
    mu = 1.716e-5 * ((T / 273.15) ** 1.5) * (273.15 + 110.4) / (T + 110.4)
    a = math.sqrt(GAMMA * R_AIR * T)
    return {"T_K": T, "P_Pa": P, "rho": rho, "mu": mu, "a_ms": a}


def wing_derived(c: dict) -> dict:
    b, S, lam = c["span_m"], c["area_m2"], c["taper_ratio"]
    ar = (b ** 2) / S
    c_r = (2.0 * S) / (b * (1.0 + lam))
    c_t = c_r * lam
    mac = (2.0 / 3.0) * c_r * (1.0 + lam + lam**2) / (1.0 + lam)
    sweep_rad = math.radians(c["sweep_qc_deg"])
    dihedral_rad = math.radians(c["dihedral_deg"])
    y_tip = b / 2.0
    x_qc_root = c["x_le_root_m"] + 0.25 * c_r
    x_le_tip = (x_qc_root + y_tip * math.tan(sweep_rad)) - 0.25 * c_t
    z_tip = y_tip * math.tan(dihedral_rad)
    y_mac = (b / 6.0) * (1.0 + 2.0 * lam) / (1.0 + lam)
    tan_le = (x_le_tip - c["x_le_root_m"]) / y_tip
    x_ac_w = c["x_le_root_m"] + y_mac * tan_le + 0.25 * mac
    return {
        "ar": ar, "c_r": c_r, "c_t": c_t, "mac": mac,
        "sweep_rad": sweep_rad, "x_le_tip": x_le_tip, "z_tip": z_tip, "x_ac_w": x_ac_w,
    }


def fuselage_wetted_area(l_f: float, d_f: float) -> float:
    f = l_f / d_f
    return math.pi * d_f * l_f * ((1.0 - 2.0 / f) ** (2.0 / 3.0)) * (1.0 + 1.0 / (f ** 2))


def coupled_weight(c: dict, wd: dict) -> dict:
    k_mat = MATERIAL_FACTORS[c["material"]]
    S0, AR0, tc0, Nz0, mtot0 = 16.17, (11.0**2) / 16.17, 0.12, 5.7, 1157.0
    f0 = 8.28 / 1.15
    swet_f0 = fuselage_wetted_area(8.28, 1.15)
    stail0, pmax0 = 3.35 + 1.73, 134226.0

    f = c["fuselage_length_m"] / c["fuselage_diameter_m"]
    swet_f = fuselage_wetted_area(c["fuselage_length_m"], c["fuselage_diameter_m"])

    m_f = k_mat * 135.0 * ((swet_f / swet_f0) ** 1.086) * ((f0 / f) ** 0.051)
    m_tail = k_mat * 22.0 * (((c["h_area_m2"] + c["v_area_m2"]) / stail0) ** 0.85)
    m_prop = 175.0 * ((c["max_power_sl_w"] / pmax0) ** 0.78)
    m_sys = 306.0

    m_tot = mtot0
    for _ in range(50):
        m_w = (
            k_mat * 105.0
            * ((c["area_m2"] / S0) ** 0.758)
            * ((wd["ar"] / AR0) ** 0.60)
            * ((1.0 / math.cos(wd["sweep_rad"])) ** 0.90)
            * ((tc0 / c["thickness_ratio"]) ** 0.30)
            * (((c["ult_load_factor"] * m_tot) / (Nz0 * mtot0)) ** 0.49)
        )
        m_empty = m_w + m_f + m_tail + m_prop + m_sys
        m_new = m_empty + c["fuel_mass_kg"] + c["payload_mass_kg"]
        if abs(m_new - m_tot) < 0.01:
            m_tot = m_new
            break
        m_tot = m_new
    return {"m_empty_kg": m_empty, "m_tot_kg": m_tot, "m_wing_kg": m_w}


def parasite_drag_cd0(c: dict, wd: dict, atm: dict) -> float:
    rho, mu, V, a = atm["rho"], atm["mu"], c["airspeed_ms"], atm["a_ms"]
    M = V / a

    def cf(re: float) -> float:
        return 0.455 / ((math.log10(max(re, 1e4)) ** 2.58) * ((1.0 + 0.144 * M**2) ** 0.65))

    re_w = rho * V * wd["mac"] / mu
    re_f = rho * V * c["fuselage_length_m"] / mu
    c_h = c["h_area_m2"] / c["h_span_m"]
    c_v = c["v_area_m2"] / c["v_span_m"]
    re_h = rho * V * c_h / mu
    re_v = rho * V * c_v / mu

    tc_w, xcm = c["thickness_ratio"], c["max_thickness_loc"]
    ff_w = (1.0 + (0.6 / xcm) * tc_w + 100.0 * (tc_w**4)) * max(
        1.0, 1.34 * (M**0.18) * (math.cos(wd["sweep_rad"]) ** 0.28)
    )
    f = c["fuselage_length_m"] / c["fuselage_diameter_m"]
    ff_f = 1.0 + 60.0 / (f**3) + f / 400.0
    ff_h = (1.0 + (0.6 / 0.30) * c["h_tc_ratio"] + 100.0 * (c["h_tc_ratio"] ** 4)) * max(1.0, 1.34 * (M**0.18))
    ff_v = (1.0 + (0.6 / 0.30) * c["v_tc_ratio"] + 100.0 * (c["v_tc_ratio"] ** 4)) * max(1.0, 1.34 * (M**0.18))

    s_exp = max(0.5 * c["area_m2"], c["area_m2"] - wd["c_r"] * c["fuselage_diameter_m"])
    swet_w = s_exp * (1.977 + 0.52 * tc_w)
    swet_f = fuselage_wetted_area(c["fuselage_length_m"], c["fuselage_diameter_m"])
    swet_h = c["h_area_m2"] * (1.977 + 0.52 * c["h_tc_ratio"])
    swet_v = c["v_area_m2"] * (1.977 + 0.52 * c["v_tc_ratio"])

    clean_area = (
        cf(re_w) * ff_w * 1.00 * swet_w
        + cf(re_f) * ff_f * 1.00 * swet_f
        + cf(re_h) * ff_h * 1.04 * swet_h
        + cf(re_v) * ff_v * 1.04 * swet_v
    )
    cd0_clean = 1.07 * clean_area / c["area_m2"]
    f_gear = 0.0 if c["retractable_gear"] else 0.162
    return cd0_clean + (f_gear + 0.045 + 0.040) / c["area_m2"]


def evaluate_case(case_id: str, overrides: dict) -> dict:
    c = {**BASE_C172S, **overrides}
    atm = isa_atmosphere(c["altitude_m"])
    wd = wing_derived(c)
    wt = coupled_weight(c, wd)
    cd0 = parasite_drag_cd0(c, wd, atm)

    # High-wing C172: H-tail sits 0.60 m below wing plane (physically accurate + avoids wake collision)
    c_h = c["h_area_m2"] / c["h_span_m"]
    x_le_h = wd["x_ac_w"] + c["h_arm_m"] - 0.25 * c_h
    z_tail = -0.60

    wing_asb = asb.Wing(
        name="Main Wing",
        symmetric=True,
        xsecs=[
            asb.WingXSec(
                xyz_le=[c["x_le_root_m"], 0.0, 0.0],
                chord=wd["c_r"],
                airfoil=asb.Airfoil(f"naca{c['naca_code']}"),
            ),
            asb.WingXSec(
                xyz_le=[wd["x_le_tip"], c["span_m"] / 2.0, wd["z_tip"]],
                chord=wd["c_t"],
                airfoil=asb.Airfoil(f"naca{c['naca_code']}"),
            ),
        ],
    )
    htail_asb = asb.Wing(
        name="H-Tail",
        symmetric=True,
        xsecs=[
            asb.WingXSec(xyz_le=[x_le_h, 0.0, z_tail], chord=c_h, airfoil=asb.Airfoil("naca0009")),
            asb.WingXSec(xyz_le=[x_le_h, c["h_span_m"] / 2.0, z_tail], chord=c_h, airfoil=asb.Airfoil("naca0009")),
        ],
    )
    plane = asb.Airplane(
        name=case_id,
        xyz_ref=[c["x_cg_m"], 0.0, 0.0],
        s_ref=c["area_m2"],
        c_ref=wd["mac"],
        b_ref=c["span_m"],
        wings=[wing_asb, htail_asb],
    )
    op = asb.OperatingPoint(
        atmosphere=asb.Atmosphere(altitude=c["altitude_m"]),
        velocity=c["airspeed_ms"],
        alpha=c["alpha_deg"],
    )
    vlm = asb.VortexLatticeMethod(
        airplane=plane,
        op_point=op,
        spanwise_resolution=12,
        chordwise_resolution=4,
        align_trailing_vortices_with_wind=False,
    )
    aero = vlm.run_with_stability_derivatives(alpha=True, beta=False, p=False, q=False, r=False)

    cl = float(aero["CL"])
    cdi = float(aero["CD"])
    cd_tot = cd0 + cdi
    ld = cl / cd_tot if cd_tot > 0 else 0.0
    x_np = float(aero["x_np"])
    sm = (x_np - c["x_cg_m"]) / wd["mac"]
    cma = float(aero["Cma"])

    q_dyn = 0.5 * atm["rho"] * (c["airspeed_ms"] ** 2)
    lift_n = q_dyn * c["area_m2"] * cl
    drag_n = q_dyn * c["area_m2"] * cd_tot
    weight_n = wt["m_tot_kg"] * G0

    p_shaft_base = c["max_power_sl_w"] * max(0.0, (atm["rho"] / RHO0 - 0.12) / 0.88)
    r_v = min(1.0, max(0.25, c["airspeed_ms"] / 63.0))
    k_rpm = 0.78 + 0.22 * r_v
    k_eta = r_v ** 0.57
    p_shaft = p_shaft_base * k_rpm
    p_avail = c["prop_efficiency"] * k_eta * p_shaft
    p_req = drag_n * c["airspeed_ms"]
    roc_ms = (p_avail - p_req) / weight_n

    cl_max_3d = 0.90 * c["cl_max_section"] * math.cos(wd["sweep_rad"])
    v_stall = math.sqrt(2.0 * weight_n / (atm["rho"] * c["area_m2"] * cl_max_3d))

    m_usable = max(0.0, c["fuel_mass_kg"] - c["reserve_fuel_kg"])
    m_final = wt["m_tot_kg"] - m_usable
    if cl > 0.05 and m_final > 0:
        range_km = ((c["prop_efficiency"] / (G0 * c["bsfc_kg_per_ws"])) * ld * math.log(wt["m_tot_kg"] / m_final)) / 1000.0
        endurance_hr = (
            (c["prop_efficiency"] / (G0 * c["bsfc_kg_per_ws"]))
            * ((cl ** 1.5) / cd_tot)
            * math.sqrt(2.0 * atm["rho"] * c["area_m2"])
            * (1.0 / math.sqrt(m_final * G0) - 1.0 / math.sqrt(weight_n))
        ) / 3600.0
    else:
        range_km, endurance_hr = 0.0, 0.0

    return {
        "id": case_id,
        "inputs": c,
        "expected": {
            "rho": round(atm["rho"], 5),
            "mu": float(f"{atm['mu']:.5e}"),
            "m_empty_kg": round(wt["m_empty_kg"], 2),
            "m_tot_kg": round(wt["m_tot_kg"], 2),
            "cd0": round(cd0, 5),
            "cl": round(cl, 4),
            "cdi": round(cdi, 5),
            "cd_total": round(cd_tot, 5),
            "ld_ratio": round(ld, 3),
            "lift_n": round(lift_n, 1),
            "drag_n": round(drag_n, 1),
            "cm_alpha_per_rad": round(cma, 4),
            "x_np_m": round(x_np, 4),
            "static_margin": round(sm, 4),
            "v_stall_ms": round(v_stall, 2),
            "roc_ms": round(roc_ms, 3),
            "range_km": round(range_km, 1),
            "endurance_hr": round(endurance_hr, 2),
        },
    }


SCENARIOS = [
    ("c172s_cruise", {}),
    ("c172s_high_aoa_stall", {"altitude_m": 0.0, "airspeed_ms": 30.0, "alpha_deg": 14.0}),
    ("c172s_long_wing_cfrp", {"span_m": 16.0, "material": "cfrp"}),
    ("c172s_swept_wing", {"sweep_qc_deg": 25.0, "taper_ratio": 0.45}),
    ("c172s_retractable_gear", {"retractable_gear": True}),
    ("c172s_unstable_tail", {"h_area_m2": 0.85, "x_le_root_m": 1.85}),
]

if __name__ == "__main__":
    results = [evaluate_case(name, ov) for name, ov in SCENARIOS]
    out_path = Path("benchmark/benchmark_cases.json")
    out_path.write_text(json.dumps({"cases": results}, indent=2))

    print(f"\nSaved {len(results)} AeroSandbox benchmark cases -> {out_path}\n")
    print(f"{'CASE':<24} {'MTOW(kg)':>8} {'CD0':>8} {'CL':>7} {'CDi':>8} {'L/D':>6} {'SM%':>7} {'Vstall':>7} {'Range(km)':>10}")
    print("-" * 93)
    for r in results:
        e = r["expected"]
        print(
            f"{r['id']:<24} {e['m_tot_kg']:>8.1f} {e['cd0']:>8.4f} {e['cl']:>7.3f} "
            f"{e['cdi']:>8.4f} {e['ld_ratio']:>6.2f} {e['static_margin']*100:>6.1f}% "
            f"{e['v_stall_ms']:>7.1f} {e['range_km']:>10.1f}"
        )
