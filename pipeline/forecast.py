"""Forward-prediction test and an empirical drag correction.

The analytic model has no drag, so predictions fall behind quadratically with time.
A single altitude-scaled coefficient is fitted on the earlier half of the archive and
scored on the later half.
"""
import collections
import numpy as np
from astro import MU, RE
from link import DAY, predict_err


def pairs(A, refs, horizon=14):
    by = collections.defaultdict(list)
    for o in A:
        if o['norad']:
            by[o['norad']].append(o)
    rows = []
    for f in refs:
        if len(f['g']) < 3:
            continue
        for o in by[f['norad']]:
            d = (o['t0'] - f['t1']) / DAY
            if 0.2 < d < horizon:
                al, cr, _, _ = predict_err(f['el'], f['tref'], o)
                if abs(al) < 120 and abs(cr) < 3:
                    rows.append((d, al, f['el'][0], f['tref'], f['t1'], o['t0']))
    return np.array(rows)


def drift(a, tref, t1, t, k, H):
    """Seconds by which the object runs ahead of a drag-free prediction."""
    tm = (t - 0.5 * (tref + t1)) / DAY
    sp = (t1 - tref) / DAY
    return k * np.exp(-(a - RE - 800) / H) * (tm ** 2 - (sp / 2) ** 2 / 3)


def calibrate(R):
    d, al, a, tref, t1, t = R.T
    tr = t1 < np.median(t1)
    best = None
    for H in (80, 120, 160, 200, 250, 300, 400):
        g = drift(a[tr], tref[tr], t1[tr], t[tr], 1.0, H)
        for k in np.geomspace(1e-3, 1, 240):
            e = np.median(np.abs(al[tr] + k * g))
            if best is None or e < best[0]:
                best = (e, float(k), H)
    _, k, H = best
    v = np.sqrt(MU / a)
    raw, cor = np.abs(al) * v, np.abs(al + drift(a, tref, t1, t, k, H)) * v
    te = ~tr
    curve = []
    for lo, hi in ((0, 1.5), (1.5, 3), (3, 5), (5, 8), (8, 14)):
        m = te & (d >= lo) & (d < hi)
        if m.sum() >= 5:
            curve.append(dict(lo=lo, hi=hi, n=int(m.sum()), raw=round(float(np.median(raw[m])), 2), p50=round(float(np.median(cor[m])), 2),
                              p90=round(float(np.quantile(cor[m], .9)), 2)))
    return dict(k=k, H=H), curve
