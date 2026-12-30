"""Turn raw measurements into clean tracklets.

Some published tracks splice two objects together or carry stray points, so each
track is split with a RANSAC fit and every consistent segment is kept.
"""
import argparse, glob, json, os, pickle
import numpy as np, pandas as pd
from astro import SITES, prec, radec2v, unit

ARCSEC = np.pi / 180 / 3600
MIN_PTS, MIN_DUR = 20, 6.0


def polyfit(x, u, deg):
    A = np.stack([np.ones_like(x), x, x * x, x ** 3][:deg + 1], 1)
    C, *_ = np.linalg.lstsq(A, u, rcond=None)
    return A, C


def ransac(t, u, rng, tol=90 * ARCSEC):
    n = len(t)
    x = t - t.mean()
    deg = 2 if np.ptp(t) > 8 else 1
    A, C = polyfit(x, u, deg)
    res = np.linalg.norm(A @ C - u, axis=1)
    if np.mean(res < tol) > 0.97:
        return res < tol
    best = res < tol
    for _ in range(60):
        i = rng.integers(0, n)
        j = np.clip(i + rng.integers(6, max(8, n // 3)), 0, n - 1)
        if j - i < 5 or t[j] - t[i] < 1.5:
            continue
        seg = slice(i, j + 1)
        _, C = polyfit(x[seg], u[seg], 1)
        keep = np.linalg.norm(A[:, :2] @ C - u, axis=1) < 4 * tol
        for d in (1, 2):
            if keep.sum() < 8:
                break
            A2, C = polyfit(x[keep], u[keep], d)
            full = np.stack([np.ones_like(x), x, x * x][:d + 1], 1)
            keep = np.linalg.norm(full @ C - u, axis=1) < (2 * tol if d == 1 else tol)
        if keep.sum() > best.sum():
            best = keep
            if best.mean() > 0.95:
                break
    return best


def summarize(t, u):
    t0 = 0.5 * (t[0] + t[-1])
    x = t - t0
    span = t[-1] - t[0]
    deg = 3 if span > 45 else 2
    h = span / 2
    A, C = polyfit(x / h, u, deg)
    res = np.linalg.norm(A @ C - u, axis=1)
    keep = res < max(4 * np.median(res), 15 * ARCSEC)
    if keep.sum() >= MIN_PTS:
        A, C = polyfit(x[keep] / h, u[keep], deg)
        res = np.linalg.norm(A @ C - u[keep], axis=1)
    else:
        keep = np.ones(len(t), bool)
    u0 = unit(C[0])
    du = C[1] / h
    du = du - u0 * (du @ u0)
    rms = np.sqrt(np.mean(res ** 2)) / ARCSEC
    return t0, u0, du, rms, keep


def segments(t, u, rng):
    out, idx = [], np.arange(len(t))
    for _ in range(3):
        if len(idx) < MIN_PTS or np.ptp(t[idx]) < MIN_DUR:
            break
        k = ransac(t[idx], u[idx], rng)
        if k.sum() < MIN_PTS:
            break
        out.append(idx[k])
        idx = idx[~k]
    return out


def main(work):
    rng = np.random.default_rng(7)
    tracks, stats = [], dict(measurements=0, tracks=0, stellar=0, short=0, known_all=0, unk_all=0, nights={})
    for d in sorted(glob.glob(f'{work}/raw/*')):
        sess = os.path.basename(d)
        T = pd.read_parquet(f'{d}/tracks.parquet')
        cols = ['track_id', 't_utc', 'ra_deg', 'dec_deg', 'snr', 'timing_sigma_ms', 'x_px', 'y_px']
        M = pd.read_parquet(f'{d}/m.parquet', columns=cols)
        T['dur'] = (T.ended_utc - T.started_utc).dt.total_seconds()
        known = T.object_norad_id.notna()
        stellar = T.stellar.fillna(False).astype(bool)
        stats['measurements'] += len(M); stats['tracks'] += len(T); stats['stellar'] += int(stellar.sum())
        stats['known_all'] += int(known.sum()); stats['unk_all'] += int((~known & ~stellar).sum())
        stats['nights'][sess] = dict(tracks=len(T), known=int(known.sum()), unk=int((~known & ~stellar).sum()),
                                     stations=sorted(int(s) for s in T.station_id.unique()), measurements=len(M))
        ok = (T.measurements >= MIN_PTS) & (T.dur >= MIN_DUR) & ~stellar & T.station_id.isin(list(SITES))
        stats['short'] += int((~ok & ~stellar & ~known).sum())
        T = T[ok].set_index('track_id')
        if T.empty:
            continue
        M = M[M.track_id.isin(T.index)].sort_values(['track_id', 't_utc'])
        if M.empty:
            continue
        tt = M.t_utc.dt.as_unit('us').astype('int64').values / 1e6
        P = prec(tt[0])
        U = radec2v(M.ra_deg.values, M.dec_deg.values) @ P.T
        ids = M.track_id.values
        snr, tsig = M.snr.values, M.timing_sigma_ms.values
        cuts = np.flatnonzero(np.diff(ids)) + 1
        for a, b in zip(np.r_[0, cuts], np.r_[cuts, len(ids)]):
            r = T.loc[ids[a]]
            t, u = tt[a:b], U[a:b]
            segs = segments(t, u, rng)
            norad = None if pd.isna(r.object_norad_id) else int(r.object_norad_id)
            if norad is not None and segs:
                segs = [max(segs, key=len)]  # the label belongs to the dominant segment
            for q, s in enumerate(sorted(segs, key=lambda s: -len(s))):
                ts, us = t[s], u[s]
                if ts[-1] - ts[0] < MIN_DUR:
                    continue
                t0, u0, du, rms, keep = summarize(ts, us)
                ts, us = ts[keep], us[keep]
                sel = np.unique(np.linspace(0, len(ts) - 1, 10).astype(int))
                tracks.append(dict(
                    id=int(ids[a]), seg=q, nseg=len(segs), st=int(r.station_id), sess=sess, norad=norad,
                    unk=None if pd.isna(r.unk_designation) else str(r.unk_designation),
                    adv=None if pd.isna(r.advisory_norad_id) else int(r.advisory_norad_id),
                    t0=float(t0), u=u0, du=du, rms=float(rms), n=len(ts), nraw=len(t), dur=float(ts[-1] - ts[0]),
                    ts=ts[sel], us=us[sel], snr=float(np.nanmedian(snr[a:b][s])), tsig=float(np.nanmedian(tsig[a:b][s]))))
    for old in glob.glob(f'{work}/cache_*.pkl'):
        os.remove(old)
    pickle.dump(tracks, open(f'{work}/clean.pkl', 'wb'))
    json.dump(stats, open(f'{work}/stats.json', 'w'))
    print(len(tracks), 'tracklets;', sum(o['norad'] is None for o in tracks), 'unidentified')


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--work', default='work', help='working directory for downloads and caches')
    main(p.parse_args().work)
