"""Run with: python -m pytest pipeline"""
import numpy as np
from astro import RE, site_ecef, obs_pos, unit
from model import pos
from link import shift, candidates, fit_groups, prep, init_orbit, predict_err

EL = np.array([RE + 800, np.radians(98.6), 1.0, 0.5, 0.001, -0.0005])
T0 = 1795000000.0


def synth(t, st=11):
    e = site_ecef(52.8344, 6.3785, 10.0)
    ts = t + np.linspace(-10, 10, 10)
    R, _ = obs_pos(e, ts)
    us = unit(pos(EL, ts - T0) - R)
    R0, V0 = obs_pos(e, t)
    u = unit(pos(EL, t - T0) - R0)
    u2 = unit(pos(EL, t - T0 + 0.01) - R0 - V0 * 0.01)
    du = (u2 - u) / 0.01
    o = dict(id=int(t), st=st, t0=t, u=u, du=du - u * (du @ u), ts=ts, us=us, norad=1, unk=None)
    o['m'], o['rho'] = init_orbit(o)
    return prep(o)


def visible(start):
    e = site_ecef(52.8344, 6.3785, 10.0)
    ts = start + np.arange(0, 4 * 86400, 20.0)
    R, _ = obs_pos(e, ts)
    u = unit(pos(EL, ts - T0) - R)
    up = np.sum(u * unit(R), 1)
    idx = [i for i in range(1, len(ts) - 1) if up[i] > 0.5 and up[i] >= up[i - 1] and up[i] >= up[i + 1]]
    return ts[idx]


def test_shift_matches_propagation():
    assert np.linalg.norm(pos(shift(EL, 5000.0), 100.0) - pos(EL, 5100.0)) < 1e-6


def test_recovers_orbit_from_three_passes():
    ts = visible(T0)
    W = [synth(t) for t in ts[[0, 2, 4]]]
    assert abs(W[0]['m'][0] - EL[0]) < 40
    C = candidates(W)
    assert C
    i, j, a = C[0]
    seed = np.array([a, W[i]['m'][1], W[i]['m'][2], W[i]['m'][3], 0, 0])
    E, s = fit_groups(W, [(i, j)], [seed])
    E, s = fit_groups(W, [(0, 1, 2)], [shift(E[0], W[0]['t0'] - W[i]['t0'])], iters=30, eprior=0.01, warm=True)
    assert s[0] < 0.005 and abs(E[0][0] - EL[0]) < 0.5
    later = synth(ts[-1])
    assert abs(predict_err(E[0], W[0]['t0'], later)[0]) < 1
