"""Transformer thermal model (api/app/grid/thermal.py) — validated against the loading
guide IEC 60076-7:2005 / IS 2026 (Part 7):2009 itself."""
import pytest

from app import gridcontext, livestate
from app.grid import thermal as th
from app.models import Transformer

# ---- Annex C.5 worked example: a 2 h overload in 3-minute steps -------------------------
# Input data (Table C.1): load factor K and ambient temperature at t = 0, 3, ..., 120 min.
EX_K = [0.81, 0.87, 0.88, 0.86, 0.90, 0.92, 0.95, 0.96, 0.97, 1.00, 1.70, 1.70, 1.73,
        1.72, 1.69, 1.68, 1.71, 1.69, 1.67, 1.68, 1.63, 1.59, 1.53, 1.49, 1.41, 1.38,
        1.32, 1.28, 1.21, 1.19, 0.87, 0.88, 0.87, 0.86, 0.85, 0.87, 0.83, 0.86, 0.85,
        0.82, 0.86]
EX_AMBIENT = [30.3, 29.9, 29.8, 29.5, 29.6, 29.5, 29.5, 28.9, 29.0, 28.6, 28.0, 28.7,
              27.8, 28.1, 27.9, 27.1, 26.9, 26.7, 27.2, 26.7, 26.9, 26.5, 26.2, 26.3,
              25.4, 25.6, 25.3, 24.8, 24.5, 24.3, 24.1, 24.3, 24.1, 23.4, 23.6, 23.8,
              23.1, 23.3, 23.1, 22.3, 22.2]
# Output data (Table C.2): hot-spot temperature at each step, deg C.
EX_HOT_SPOT = [90.5, 91.6, 92.7, 93.2, 94.3, 95.6, 97.2, 98.6, 100.0, 101.6, 118.6, 132.1,
               143.5, 152.4, 158.8, 163.6, 168.2, 171.5, 173.6, 175.7, 176.1, 175.6, 173.8,
               171.5, 167.8, 164.3, 160.1, 156.0, 151.1, 146.8, 136.9, 129.1, 122.8,
               117.5, 113.1, 110.0, 106.6, 104.5, 102.6, 100.4, 99.3]
EX_PARAMS = th.ThermalParams(x=0.8, y=1.3, R=8.0, tau_o=150.0, tau_w=7.0, dtheta_or=45.0,
                             dtheta_hr=35.0, k11=0.5, k21=2.0, k22=2.0, upgraded_paper=True)


def test_reproduces_the_standards_worked_example():
    s0 = th.initial_state(EX_K[0], EX_AMBIENT[0], EX_PARAMS)
    # step 3 of the example: initial conditions 63.9 C, 53.2 K, 26.6 K
    assert (round(s0.theta_o, 1), round(s0.dtheta_h1, 1), round(s0.dtheta_h2, 1)) \
        == (63.9, 53.2, 26.6)
    run = th.simulate(EX_K[1:], EX_AMBIENT[1:], 3.0, EX_PARAMS, s0)
    hot = [s0.theta_h] + run.hot_spot_c
    assert len(hot) == len(EX_HOT_SPOT) == 41
    for t, (ours, std) in enumerate(zip(hot, EX_HOT_SPOT)):
        assert ours == pytest.approx(std, abs=0.1), f"t = {3 * t} min"
    # "the loss of life is 6,15 days" -> 8851 min in Table C.2
    assert run.loss_of_life_min == pytest.approx(8851, abs=1.0)


def test_rated_conditions_give_98_c_and_normal_ageing():
    theta_o, theta_h = th.steady_state(1.0, 20.0, th.IEC_DISTRIBUTION_ONAN)
    assert theta_o == pytest.approx(75.0)          # 20 + 55
    assert theta_h == pytest.approx(98.0)          # 20 + 55 + 23
    assert th.ageing_rate(98.0) == pytest.approx(1.0)


@pytest.mark.parametrize("theta_h,v", [(80, 0.125), (92, 0.5), (104, 2.0), (140, 128.0)])
def test_ageing_rate_table_2_normal_paper(theta_h, v):
    assert th.ageing_rate(theta_h) == pytest.approx(v)


@pytest.mark.parametrize("theta_h,v", [(110, 1.0), (122, 3.29), (140, 17.2)])
def test_ageing_rate_table_2_upgraded_paper(theta_h, v):
    assert th.ageing_rate(theta_h, upgraded_paper=True) == pytest.approx(v, rel=0.01)


def test_dynamics_converge_to_steady_state():
    p = th.is1180_params(400)
    run = th.run_profile([1.2] * 24, 35.0, 60.0, p, start_load_pu=0.5)   # 24 h at 1.2 pu
    theta_o, theta_h = th.steady_state(1.2, 35.0, p)
    assert run.top_oil_c[-1] == pytest.approx(theta_o, abs=0.05)
    assert run.hot_spot_c[-1] == pytest.approx(theta_h, abs=0.05)


def test_long_steps_are_split_into_sub_steps_of_at_most_half_tau_w():
    p = th.is1180_params(250)                       # tau_w = 4 min -> sub-steps of 2 min
    coarse = th.run_profile([0.6, 1.3, 1.3], 30.0, 30.0, p, start_load_pu=0.6)
    two_min = th.run_profile([0.6] * 15 + [1.3] * 30, 30.0, 2.0, p, start_load_pu=0.6)
    assert coarse.hot_spot_c[-1] == pytest.approx(two_min.hot_spot_c[-1], abs=1e-9)
    assert coarse.loss_of_life_min == pytest.approx(two_min.loss_of_life_min, rel=1e-9)
    # Halving the step again changes the hot spot by under 0.1 C. Loss of life moves a
    # few per cent (the standard's explicit method, at its own tau_w / 2 step rule).
    one_min = th.run_profile([0.6] * 30 + [1.3] * 60, 30.0, 1.0, p, start_load_pu=0.6)
    assert coarse.hot_spot_c[-1] == pytest.approx(one_min.hot_spot_c[-1], abs=0.1)
    assert coarse.loss_of_life_min == pytest.approx(one_min.loss_of_life_min, rel=0.05)


def test_is1180_parameters():
    big, small = th.is1180_params(400), th.is1180_params(160)
    assert (big.dtheta_or, small.dtheta_or) == (40.0, 35.0)       # IS 1180 top-oil rises
    assert big.dtheta_hr == pytest.approx(1.1 * (45 - 0.8 * 40))  # H * g_r = 14.3 K
    assert small.dtheta_hr == pytest.approx(1.1 * (40 - 0.8 * 35))
    # loss ratio from IS 1180 Level-1 losses for 400 kVA: P50=1225 W, P100=3450 W
    pk = (3450 - 1225) / 0.75
    assert big.R == pytest.approx(pk / (3450 - pk), abs=1e-3)
    # the dynamics are the standard's distribution-transformer column
    assert (big.x, big.y, big.tau_o, big.tau_w, big.k11, big.k21, big.k22) \
        == (0.8, 1.6, 180.0, 4.0, 1.0, 1.0, 2.0)


def test_allowed_load_falls_as_it_gets_hotter():
    p = th.is1180_params(400)
    limits = [th.allowed_load_pu(t, p, cap_pu=1.5) for t in (10, 25, 40, 45, 50)]
    assert limits == sorted(limits, reverse=True)
    assert th.allowed_load_pu(25.0, p, cap_pu=1.0) == 1.0           # capped at nameplate
    k45 = th.allowed_load_pu(45.0, p, cap_pu=1.0)
    assert k45 < 1.0
    assert th.steady_state(k45, 45.0, p)[1] == pytest.approx(98.0, abs=0.01)
    # IEC's higher rises would derate the same transformer far more on a 40 C day
    assert th.allowed_load_pu(40.0, th.IEC_DISTRIBUTION_ONAN, cap_pu=1.0) < 0.85


def test_gridcontext_fills_thermal_limits_only_for_rated_transformers():
    rated = Transformer(transformer_id="A", transformer_capacity_kw=368,
                        current_transformer_load_kw=250, transformer_rating_kva=400)
    legacy = Transformer(transformer_id="B", transformer_capacity_kw=200,
                         current_transformer_load_kw=100)
    hot = gridcontext.with_thermal_limits([rated, legacy], 47.0, 6)
    assert len(hot[0].thermal_limit_pu_by_slot) == 6
    assert hot[0].thermal_limit_pu_by_slot[0] < 1.0
    assert hot[1].thermal_limit_pu_by_slot is None
    assert gridcontext.with_thermal_limits([rated], None, 6)[0].thermal_limit_pu_by_slot is None
    mild = gridcontext.with_thermal_limits([rated], 22.0, 6)[0]
    assert mild.thermal_limit_pu_by_slot == [1.0] * 6


def test_live_state_thermal_view():
    t = Transformer(transformer_id="A", transformer_capacity_kw=368,
                    current_transformer_load_kw=250, transformer_rating_kva=400,
                    baseline_power_factor=0.92)
    snap = livestate.build_live_state([], [], [t], [], [], [], ambient_c=30.0)
    view = snap["transformers"][0]["thermal"]
    p = th.is1180_params(400)
    _, theta_h = th.steady_state((250 / 0.92) / 400, 30.0, p)
    assert view["hot_spot_c_by_slot"][0] == pytest.approx(theta_h, abs=0.1)   # steady
    assert view["ageing_rate_by_slot"][0] < 1.0
    assert view["ambient_c"] == 30.0
    assert livestate.build_live_state([], [], [t], [], [], [])["transformers"][0]["thermal"] \
        is None                                                  # no ambient -> no view
