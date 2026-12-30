"""Blind association of short optical tracklets into multi-pass orbits.

1. Each tracklet gets a circular single-pass solution.
2. Pairs in the same orbital plane are enumerated over revolution counts and fitted jointly.
3. A pair is only trusted once a third pass confirms it.
4. Confirmed triplets grow pass by pass; conflicts go to the longest, tightest chain.
"""
import collections
import numpy as np
from astro import MU, RE, SITES, site_ecef, obs_pos, unit, ang, elems
from model import pos, rates, mean_from_state, fit_many

DAY = 86400.0
CFG = dict(maxda=140, maxpl=0.8, tolk=0.004, maxgap=4.5 * DAY, ext=6 * DAY, gate_s=30, maxs6=0.02, maxe=0.03,
           seed_th=0.022, acc_th=0.025, ext_gate=12, eprior=0.012)


def prep(o):
    if 'R' not in o:
        e = site_ecef(*SITES[o['st']])
        o['R'], o['V'] = obs_pos(e, o['t0'])
        o['Rs'], _ = obs_pos(e, o['ts'])
        o['rate'] = float(np.linalg.norm(o['du']))
        o['d'] = o['du'] / o['rate']
        o['c'] = np.cross(o['u'], o['d'])
    return o


def hyp_states(o, rho, rd=None):
    """States on the line of sight. rd=None picks the range rate of a circular orbit."""
    rho = np.asarray(rho, float)[:, None]
    r = o['R'] + rho * o['u']
    vt = o['V'] + rho * o['du']
    if rd is None:
        rd = -np.sum(r * vt, 1) / np.sum(r * o['u'], 1)
    return r, vt + np.asarray(rd)[:, None] * o['u'], rd


def init_orbit(o):
    prep(o)
    rho = np.geomspace(150, 20000, 500)
    r, v, _ = hyp_states(o, rho)
    q = np.sum(v * v, 1) * np.linalg.norm(r, axis=1) / MU
    s = np.where(np.diff(np.sign(q - 1)) != 0)[0]
    if not len(s):
        return None, None
    k = s[0]
    rr = rho[k] + (1 - q[k]) / (q[k + 1] - q[k]) * (rho[k + 1] - rho[k])
    r, v, _ = hyp_states(o, [rr])
    el = mean_from_state(r[0], v[0])
    el[4:] = 0
    el[3] = np.radians(elems(r[0], v[0])[4])
    return el, float(rr)


def annotate(tr, amax=RE + 2600):
    out = []
    for o in tr:
        if 'm' not in o:
            o['m'], o['rho'] = init_orbit(o)
        prep(o)
        if o['m'] is not None and RE + 180 < o['m'][0] < amax:
            out.append(o)
    return sorted(out, key=lambda o: o['t0'])


def normal(el):
    i, O = el[..., 1], el[..., 2]
    return np.stack([np.sin(i) * np.sin(O), -np.sin(i) * np.cos(O), np.cos(i)], -1)


def shift(el, dt):
    a, i, O, L, ex, ey = [el[..., q] for q in range(6)]
    dO, dw, dM = rates(a, i, ex * ex + ey * ey)
    cw, sw = np.cos(dw * dt), np.sin(dw * dt)
    return np.stack([a + 0 * dt, i + 0 * dt, O + dO * dt, L + (dM + dw) * dt, ex * cw - ey * sw, ex * sw + ey * cw], -1)


def predict_err(el, tref, o):
    """Along-track offset (s), cross-track (deg), heading error (deg), rate ratio."""
    dt = o['t0'] - tref
    p0 = unit(pos(el, dt) - o['R'])
    p1 = unit(pos(el, dt + 1.0) - o['R'] - o['V'])
    pv = p1 - p0
    pv = pv - p0 * (pv @ p0)
    pr = np.linalg.norm(pv)
    off = p0 - o['u']
    return float(off @ o['d'] / o['rate']), float(np.degrees(off @ o['c'])), \
        float(np.degrees(np.arccos(np.clip((pv / pr) @ o['d'], -1, 1)))), float(pr / o['rate'])


def merge_fragments(W, gap=240):
    W = sorted(W, key=lambda o: (o['st'], o['t0']))
    out = []
    for o in W:
        merged = False
        for p in reversed(out[-8:]):
            if p['st'] != o['st'] or o['ts'][0] - p['ts'][-1] > gap:
                break
            if o['ts'][0] < p['ts'][-1] - 1 or abs(p['m'][0] - o['m'][0]) > 80 or abs(p['m'][1] - o['m'][1]) > np.radians(0.6):
                continue
            al, cr, de, _ = predict_err(p['m'], p['t0'], o)
            if abs(al) < 4 and abs(cr) < 0.3 and de < 1.5:
                p.setdefault('parts', [dict(id=p['id'], norad=p['norad'], unk=p['unk'])]).append(dict(id=o['id'], norad=o['norad'], unk=o['unk']))
                for k in ('ts', 'us', 'Rs'):
                    p[k] = np.concatenate([p[k], o[k]])
                p['n'] += o['n']
                merged = True
                break
        if not merged:
            out.append(o)
    return sorted(out, key=lambda o: o['t0'])


def candidates(W, cfg=CFG, mingap=900):
    E = np.array([o['m'] for o in W]); T = np.array([o['t0'] for o in W]); N = normal(E)
    out = []
    for i in range(len(W)):
        idx = np.arange(i + 1, np.searchsorted(T, T[i] + cfg['maxgap']))
        m = idx[(T[idx] - T[i] > mingap) & (np.abs(E[idx, 0] - E[i, 0]) < cfg['maxda']) & (np.abs(E[idx, 1] - E[i, 1]) < np.radians(cfg['maxpl']))]
        if not len(m):
            continue
        d = T[m] - T[i]; am = 0.5 * (E[i, 0] + E[m, 0])
        dO, dw, dM = rates(am, 0.5 * (E[i, 1] + E[m, 1])); du = dw + dM
        e2 = np.stack([am, np.full(len(m), E[i, 1]), E[i, 2] + dO * d], 1)
        keep = ang(normal(e2), N[m]) < cfg['maxpl']
        m, d, am, du = m[keep], d[keep], am[keep], du[keep]
        if not len(m):
            continue
        ph = (E[m, 3] - (E[i, 3] + du * d) + np.pi) % (2 * np.pi) - np.pi
        lo = np.minimum(E[i, 0], E[m, 0]); hi = np.maximum(E[i, 0], E[m, 0]); tol = cfg['tolk'] * am
        for k in (-2, -1, 0, 1, 2):
            tot = du * d + ph + 2 * np.pi * k
            with np.errstate(invalid='ignore', divide='ignore'):
                aimp = np.where(tot > 0, am * (du * d / np.maximum(tot, 1e-9)) ** (2 / 3), 0)
            for q in np.where((aimp > lo - tol) & (aimp < hi + tol))[0]:
                out.append((i, int(m[q]), float(aimp[q])))
    return out


def sub(o, n):
    idx = np.linspace(0, len(o['ts']) - 1, n).astype(int)
    return o['ts'][idx], o['Rs'][idx], o['us'][idx]


def fit_groups(W, groups, E0, n=4, iters=15, eprior=0.004, chunk=800, warm=False):
    E, S = [], []
    for s in range(0, len(groups), chunk):
        T, R, U = [], [], []
        for g in groups[s:s + chunk]:
            parts = [sub(W[k], n) for k in g]
            T.append(np.concatenate([p[0] for p in parts]) - W[g[0]]['t0'])
            R.append(np.concatenate([p[1] for p in parts])); U.append(np.concatenate([p[2] for p in parts]))
        T, R, U = np.array(T), np.array(R), np.array(U)
        e = np.array(E0[s:s + chunk], float)
        if not warm:
            e, _ = fit_many(e, T, R, U, nfree=4, iters=iters)
        e, rms = fit_many(e, T, R, U, nfree=6, iters=iters, eprior=eprior)
        E.append(e); S.append(rms)
    return (np.concatenate(E), np.concatenate(S)) if E else (np.zeros((0, 6)), np.zeros(0))


class Index:
    def __init__(self, W):
        self.W = W
        self.T = np.array([o['t0'] for o in W]); self.E = np.array([o['m'] for o in W]).reshape(-1, 6)
        for k in ('R', 'u', 'd', 'c'):
            setattr(self, k, np.array([o[k] for o in W]).reshape(-1, 3))
        self.rate = np.array([o['rate'] for o in W])

    def search(self, el, tref, lo, hi, gate_s=20, gate_c=0.5, gate_a=200, gate_i=0.8):
        idx = np.arange(np.searchsorted(self.T, lo), np.searchsorted(self.T, hi))
        idx = idx[(np.abs(self.E[idx, 0] - el[0]) < gate_a) & (np.abs(self.E[idx, 1] - el[1]) < np.radians(gate_i))]
        if not len(idx):
            return []
        p = unit(pos(el, self.T[idx] - tref) - self.R[idx])
        off = p - self.u[idx]
        al = np.sum(off * self.d[idx], 1) / self.rate[idx]
        cr = np.degrees(np.sum(off * self.c[idx], 1))
        ok = (np.sum(p * self.u[idx], 1) > 0.9) & (np.abs(al) < gate_s) & (np.abs(cr) < gate_c)
        return [(int(k), float(x), float(y)) for k, x, y in zip(idx[ok], al[ok], cr[ok])]


def track_rms(o, el, tref):
    r = unit(pos(el, o['ts'] - tref) - o['Rs']) - o['us']
    return float(np.degrees(np.sqrt(np.mean(np.sum(r * r, 1)))))


def seeds(W, cfg=CFG, log=print):
    X = Index(W); T, E = X.T, X.E
    C = candidates(W, cfg)
    G = [(i, j) for i, j, _ in C]
    E0 = [np.array([a, 0.5 * (E[i, 1] + E[j, 1]), E[i, 2], E[i, 3], 0, 0]) for i, j, a in C]
    E6, S6 = fit_groups(W, G, E0, eprior=cfg['eprior'])
    keep = np.where((S6 < cfg['maxs6']) & (np.hypot(E6[:, 4], E6[:, 5]) < cfg['maxe']))[0]
    log(f'  {len(C)} candidate pairs, {len(keep)} fit')
    trip = {}
    for q in keep:
        i, j = G[q]
        hits = [h for h in X.search(E6[q], T[i], T[i] - cfg['ext'], T[j] + cfg['ext'], gate_s=cfg['gate_s'])
                if min(abs(T[h[0]] - T[i]), abs(T[h[0]] - T[j])) >= 1800]
        hits.sort(key=lambda h: abs(h[1]) / cfg['gate_s'] + abs(h[2]) / 0.5)
        for k, _, _ in hits[:8]:
            g = tuple(sorted((i, j, k)))
            if g not in trip:
                trip[g] = shift(E6[q], T[g[0]] - T[i])
    G3 = list(trip)
    E3, S3 = fit_groups(W, G3, [trip[g] for g in G3], iters=20, eprior=cfg['eprior'], warm=True)
    log(f'  {len(G3)} triplets, {(S3 < cfg["seed_th"]).sum()} confirmed')
    return X, G3, E3, S3


def grow(X, g, el, cfg=CFG, used=(), max_iter=40):
    W, T = X.W, X.T
    tref = T[g[0]]
    s = float(np.sqrt(np.mean([track_rms(W[k], el, tref) ** 2 for k in g])))
    for _ in range(max_iter):
        tg = T[list(g)]
        cands = [c for c in X.search(el, tref, tg[0] - cfg['ext'], tg[-1] + cfg['ext'], gate_s=cfg['ext_gate'], gate_c=0.4)
                 if c[0] not in used and np.min(np.abs(tg - T[c[0]])) > 300]
        if not cands:
            break
        cands.sort(key=lambda c: abs(c[1]) / cfg['ext_gate'] + abs(c[2]) / 0.4)
        cands = cands[:6]
        groups = [tuple(sorted(g + (k,))) for k, _, _ in cands]
        Ef, Sf = fit_groups(W, groups, [shift(el, T[gg[0]] - tref) for gg in groups], iters=12, eprior=cfg['eprior'], warm=True)
        best = None
        for gg, e, sf, (k, _, _) in zip(groups, Ef, Sf, cands):
            if sf < cfg['acc_th'] and track_rms(W[k], e, T[gg[0]]) < 1.8 * cfg['acc_th'] and (best is None or sf < best[2]):
                best = (gg, e, float(sf))
        if best is None:
            break
        g, el, s = best
        tref = T[g[0]]
    return dict(g=g, el=el, rms=s, tref=float(tref))


def link(W, cfg=CFG, log=print):
    if len(W) < 3:
        return []
    X, G3, E3, S3 = seeds(W, cfg, log)
    order = [q for q in np.argsort(S3) if S3[q] < cfg['seed_th']]
    chains, owner = [], {}
    for q in order:
        g = G3[q]
        if sum(k in owner for k in g) >= 2:
            continue
        c = grow(X, g, E3[q], cfg)
        chains.append(c)
        for k in c['g']:
            owner[k] = len(chains)
    chains.sort(key=lambda c: (-len(c['g']), c['rms']))
    used, out = set(), []
    for c in chains:
        if any(k in used for k in c['g']):
            rest = tuple(k for k in c['g'] if k not in used)
            if len(rest) < 3:
                continue
            c = grow(X, rest, shift(c['el'], X.T[rest[0]] - c['tref']), cfg, used)
            if c['rms'] > cfg['acc_th']:
                continue
        used |= set(c['g'])
        out.append(c)
    return out


def evaluate(W, chains, window=4.5 * DAY):
    by = collections.defaultdict(list)
    for i, o in enumerate(W):
        by[o['norad']].append(i)
    linkable = set()
    for l in by.values():
        run = [l[0]]
        for k in l[1:] + [None]:
            if k is not None and W[k]['t0'] - W[run[-1]]['t0'] < window:
                run.append(k); continue
            if len(run) >= 3:
                linkable |= set(run)
            run = [k]
    pure = good = tot = rec = 0
    for c in chains:
        n, m = collections.Counter(W[k]['norad'] for k in c['g']).most_common(1)[0]
        pure += m == len(c['g']); good += m; tot += len(c['g'])
        rec += sum(1 for k in c['g'] if W[k]['norad'] == n and k in linkable)
    return dict(chains=len(chains), pure=pure, precision=good / max(1, tot), purity=pure / max(1, len(chains)),
                recall=rec / max(1, len(linkable)), linkable=len(linkable), linked=tot, correct=good)
