"""Identify tracklets and chains.

Two independent references are used:
  * optical reference orbits fitted to passes the network already identified, which
    need no catalogue history and work for the whole archive;
  * the current public catalogue, compared by orbital plane for old passes and by
    full position for recent ones.
"""
import collections, re
import numpy as np, pandas as pd
from astro import MU, RE, load_cat, sgp, unit, ang
from model import pos, rates, mean_from_state
from link import DAY, CFG, Index, fit_groups, shift, predict_err, track_rms, normal

FLEETS = [('STARLINK', 'Starlink'), ('QIANFAN', 'Qianfan'), ('HULIANWANG', 'Guowang'), ('ONEWEB', 'OneWeb'),
          ('KUIPER', 'Kuiper'), ('IRIDIUM', 'Iridium'), ('GLOBALSTAR', 'Globalstar'), ('RASSVET', 'Rassvet'),
          ('GONETS', 'Gonets'), ('YAOGAN', 'Yaogan'), ('FLOCK', 'Planet'), ('LEMUR', 'Spire'), ('ORBCOMM', 'Orbcomm'),
          ('GEESAT', 'Geely'), ('TIANQI', 'Tianqi'), ('JILIN', 'Jilin')]


def fleet(name):
    for k, v in FLEETS:
        if name.upper().startswith(k):
            return v
    return None


def family(name):
    f = fleet(name)
    if f:
        return f
    return re.sub(r'[\s-]*\(?[0-9]*[A-Z]?\)?$', '', name).strip() or name


class Catalogue:
    def __init__(self, path, satcat=None):
        self.cat = load_cat(path)
        self.meta = {}
        if satcat:
            df = pd.read_parquet(satcat)
            for r in df.itertuples():
                self.meta[int(r.norad_id)] = r
        ids, E, ep = [], [], []
        for n, (name, s, _, _) in self.cat.items():
            if s.no_kozai * 1440 / (2 * np.pi) < 9.5 or s.ecco > 0.15:
                continue
            t = (s.jdsatepoch + s.jdsatepochF - 2440587.5) * DAY
            r, v = sgp(s, [t])
            if np.isnan(r).any():
                continue
            ids.append(n); E.append(mean_from_state(r[0], v[0])); ep.append(t)
        self.ids = np.array(ids); self.E = np.array(E); self.ep = np.array(ep)
        self.row = {n: i for i, n in enumerate(ids)}

    def name(self, n):
        if n in self.cat:
            return self.cat[n][0]
        m = self.meta.get(n)
        return m.object_name if m is not None else f'NORAD {n}'

    def info(self, n):
        m = self.meta.get(n)
        name = self.name(n)
        kind = {'PAY': 'payload', 'R/B': 'rocket body', 'DEB': 'debris'}.get(getattr(m, 'object_type', None), None)
        if kind is None:
            kind = 'rocket body' if 'R/B' in name else 'debris' if 'DEB' in name else 'payload'
        year = None
        if n in self.cat:
            c = self.cat[n][2][9:11]
            if c.strip().isdigit():
                year = int(c) + (1900 if int(c) > 56 else 2000)
        launch = self.cat[n][2][9:14] if n in self.cat else None
        return dict(norad=int(n), name=name, kind=kind, owner=getattr(m, 'owner', None) if m is not None else None,
                    year=year, fleet=fleet(name), launch=launch)

    def at(self, rows, t):
        return shift(self.E[rows], t - self.ep[rows])

    def plane_matches(self, el, t, da=40, di=0.3, dO=None):
        """Catalogue objects sharing an orbital plane, nearest first."""
        age = np.abs(t - self.ep) / DAY
        rows = np.where((np.abs(self.E[:, 0] - el[0]) < da) & (np.abs(self.E[:, 1] - el[1]) < np.radians(di)))[0]
        if not len(rows):
            return []
        E = self.at(rows, t)
        d = np.degrees((E[:, 2] - el[2] + np.pi) % (2 * np.pi) - np.pi)
        lim = (0.35 + 0.006 * age[rows]) if dO is None else dO
        out = []
        for k in np.where(np.abs(d) < lim)[0]:
            r = rows[k]
            out.append(dict(norad=int(self.ids[r]), dO=float(d[k]), da=float(E[k, 0] - el[0]),
                            di=float(np.degrees(E[k, 1] - el[1])), de=float(np.hypot(*E[k, 4:]) - np.hypot(*el[4:])),
                            age=float(age[r]), score=float(np.hypot(d[k] / 0.3, (E[k, 0] - el[0]) / 15) + abs(np.degrees(E[k, 1] - el[1])) / 0.1)))
        return sorted(out, key=lambda m: m['score'])


# ---------- optical reference orbits ----------

def seed_pair(a, b):
    d = b['t0'] - a['t0']; am = 0.5 * (a['m'][0] + b['m'][0]); im = 0.5 * (a['m'][1] + b['m'][1])
    _, dw, dM = rates(am, im); du = dw + dM
    ph = (b['m'][3] - (a['m'][3] + du * d) + np.pi) % (2 * np.pi) - np.pi
    return [np.array([am * (du * d / (du * d + ph + 2 * np.pi * k)) ** (2 / 3), im, a['m'][2], a['m'][3], 0, 0])
            for k in (0, -1, 1) if du * d + ph + 2 * np.pi * k > 1]


def fit_known(W, g):
    """Fit one orbit to passes known to share an identity."""
    g = tuple(sorted(g, key=lambda k: W[k]['t0']))
    j = next((k for k in g[1:] if W[k]['t0'] - W[g[0]]['t0'] > 1800), None)
    if j is None:
        return None
    S = seed_pair(W[g[0]], W[j])
    if not S:
        return None
    E, s = fit_groups(W, [g] * len(S), S, iters=20, eprior=CFG['eprior'])
    q = int(np.argmin(s + 0.0005 * np.abs(E[:, 0] - W[g[0]]['m'][0])))
    return dict(g=g, el=E[q], rms=float(s[q]), tref=W[g[0]]['t0'], t1=W[g[-1]]['t0'])


_W = None


def _fit_job(job):
    n, run = job
    c = fit_known(_W, run)
    if c:
        c['norad'] = n
    return c


def pmap(fn, jobs, W, procs=4):
    global _W
    _W = W
    import multiprocessing as mp
    if 'fork' not in mp.get_all_start_methods():
        return [fn(j) for j in jobs]
    with mp.get_context('fork').Pool(procs) as p:
        return p.map(fn, jobs, chunksize=16)


def reference_orbits(W, window=10 * DAY, maxrms=0.04):
    by = collections.defaultdict(list)
    for i, o in enumerate(W):
        if o['norad']:
            by[o['norad']].append(i)
    jobs = []
    for n, l in by.items():
        run = [l[0]]
        for k in l[1:] + [None]:
            if k is not None and W[k]['t0'] - W[run[0]]['t0'] < window:
                run.append(k); continue
            if len(run) >= 2:
                jobs.append((n, run))
            run = [k]
    return [c for c in pmap(_fit_job, jobs, W) if c and c['rms'] < maxrms]


def attach(refs, W, targets, reach=6 * DAY, gate_s=6.0, gate_c=0.25, maxrms=0.03):
    """Assign target passes to reference orbits. Returns {target: (norad, rms, along_s, cross, margin)}."""
    X = Index([W[k] for k in targets])
    hits = collections.defaultdict(list)
    for r in refs:
        g = gate_s if len(r['g']) >= 3 else gate_s * 1.5
        for q, al, cr in X.search(r['el'], r['tref'], r['tref'] - reach, r['t1'] + reach, gate_s=g, gate_c=gate_c):
            hits[targets[q]].append((r, al, cr))
    out = {}
    for k, hs in hits.items():
        scored = {}
        for r, al, cr in hs:
            _, _, de, rr = predict_err(r['el'], r['tref'], W[k])
            if de > 1.0 or abs(rr - 1) > 0.03:
                continue
            g = tuple(sorted(r['g'] + (k,), key=lambda i: W[i]['t0']))
            E, s = fit_groups(W, [g], [shift(r['el'], W[g[0]]['t0'] - r['tref'])], iters=15, eprior=CFG['eprior'], warm=True)
            tr = track_rms(W[k], E[0], W[g[0]]['t0'])
            if s[0] < max(maxrms, r['rms'] * 1.3) and tr < 1.5 * maxrms:
                prev = scored.get(r['norad'])
                if prev is None or s[0] < prev[1]:
                    scored[r['norad']] = (r['norad'], float(s[0]), al, cr, len(r['g']))
        if scored:
            best = sorted(scored.values(), key=lambda x: x[1])
            margin = best[1][1] / max(best[0][1], 1e-4) if len(best) > 1 else 99.0
            out[k] = best[0] + (margin,)
    return out


# ---------- direct catalogue matching ----------

def match_catalogue(C, o, window=300.0, da=400, di=1.5, dO=5.0):
    """Search catalogue objects near this pass's plane, sliding each along its track."""
    el = o['m']
    rows = np.where((np.abs(C.E[:, 0] - el[0]) < da) & (np.abs(C.E[:, 1] - el[1]) < np.radians(di)))[0]
    if not len(rows):
        return []
    E = C.at(rows, o['t0'])
    rows = rows[ang(normal(E), normal(el)) < dO]
    if not len(rows):
        return []
    E = C.at(rows, o['t0'])
    # coarse phase search on the analytic model
    dts = np.arange(-window, window + 1, 10.0)
    P = unit(pos(E[:, None, :], dts[None, :]) - o['R'])
    A = np.sum(P * o['u'], 2)
    k = np.argmax(A, 1)
    out = []
    for q in np.where(A[np.arange(len(rows)), k] > np.cos(np.radians(6)))[0]:
        n = int(C.ids[rows[q]])
        m = refine(C.cat[n][1], o, dts[k[q]], span=max(15.0, window / 10))
        if m:
            m['norad'] = n; m['age'] = float(abs(o['t0'] - C.ep[rows[q]]) / DAY); out.append(m)
    for m in out:
        m['score'] = match_score(m)
    return sorted(out, key=lambda m: m['score'])


def match_score(m):
    tscale = 3 + 4 * m.get('age', 0)
    return float(np.sqrt((m['cross'] / 0.08) ** 2 + (m['dt'] / tscale) ** 2 + (m['head'] / 0.15) ** 2 + ((m['rr'] - 1) / 0.006) ** 2))


def accept(M, limit=4.0, ratio=2.5):
    """Best match if it is good and clearly ahead of the runner-up."""
    if not M or M[0]['score'] > limit:
        return None
    if len(M) > 1 and M[1]['score'] < ratio * max(M[0]['score'], 0.7):
        return None
    return M[0]


def refine(s, o, dt0, span=15.0):
    """Newton search for the along-track time offset that best aligns an SGP4 orbit with a pass."""
    dt = float(dt0)
    for _ in range(6):
        r, _ = sgp(s, [o['t0'] + dt, o['t0'] + dt + 1])
        if np.isnan(r).any():
            return None
        p = unit(r - np.array([o['R'], o['R'] + o['V']])); pv = p[1] - p[0]; pv -= p[0] * (pv @ p[0])
        pr = np.linalg.norm(pv)
        step = ((p[0] - o['u']) @ (pv / pr)) / pr
        if not np.isfinite(step) or pr == 0:
            return None
        dt -= float(np.clip(step, -span * 2, span * 2))
        if abs(step) < 0.01:
            break
    r, _ = sgp(s, [o['t0'] + dt, o['t0'] + dt + 1])
    if np.isnan(r).any():
        return None
    p = unit(r - np.array([o['R'], o['R'] + o['V']])); pv = p[1] - p[0]; pv -= p[0] * (pv @ p[0]); pr = np.linalg.norm(pv)
    off = p[0] - o['u']
    if p[0] @ o['u'] < 0.95:
        return None
    return dict(dt=float(dt), cross=float(np.degrees(off @ o['c'])), head=float(np.degrees(np.arccos(np.clip((pv / pr) @ o['d'], -1, 1)))),
                rr=float(pr / o['rate']), rng=float(np.linalg.norm(r[0] - o['R'])))
