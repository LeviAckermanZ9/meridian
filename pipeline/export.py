"""Write the compact JSON the web app reads."""
import argparse, collections, json, os, pickle, time
import numpy as np, pandas as pd
from astro import RE, SITES, SITE_NAMES, SITE_COUNTRY, prec, radec2v, unit, ang, site_ecef, obs_pos
from model import pos, rates
from link import DAY, CFG, fit_groups, shift, predict_err, track_rms, normal
from identify import Catalogue, fleet
from run import holdout, public
import forecast

R = lambda x, n=3: None if x is None or not np.isfinite(x) else round(float(x), n)
vec = lambda v: [round(float(x), 7) for x in v]
elm = lambda e: [round(float(e[0]), 4)] + [round(float(x), 9) for x in e[1:]]
key = lambda o: (o['id'], o['seg'])


def load(work, n):
    return pickle.load(open(f'{work}/cache_{n}.pkl', 'rb'))


def dump(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    json.dump(obj, open(path, 'w'), separators=(',', ':'), default=lambda x: x.item() if hasattr(x, 'item') else str(x))
    print(path, f'{os.path.getsize(path) / 1e3:.0f} kB')


def pack(o, el=None, tref=None, **extra):
    idx = np.unique(np.linspace(0, len(o['ts']) - 1, min(8, len(o['ts']))).astype(int))
    d = dict(id=f"{o['id']}" + (f".{o['seg']}" if o['seg'] else ''), track=o['id'], st=o['st'], t0=R(o['t0'], 3), u=vec(o['u']),
             du=[round(float(x), 9) for x in o['du']], ts=[R(t - o['t0'], 3) for t in o['ts'][idx]], us=[vec(v) for v in o['us'][idx]],
             n=int(o['n']), dur=R(o['ts'][-1] - o['ts'][0], 1), noise=R(o['rms'], 1), unk=o['unk'], split=o['nseg'] > 1)
    if el is not None:
        al, cr, de, _ = predict_err(el, tref, o)
        d.update(along=R(al, 3), cross=R(cr * 3600, 1), rms=R(track_rms(o, el, tref) * 3600, 1))
    d.update(extra)
    return d


def orbit_summary(el):
    e = float(np.hypot(el[4], el[5])); _, dw, dM = rates(el[0], el[1], e * e)
    return dict(alt=R(el[0] - RE, 1), perigee=R(el[0] * (1 - e) - RE, 0), apogee=R(el[0] * (1 + e) - RE, 0), inc=R(np.degrees(el[1]), 3),
                ecc=R(e, 5), period=R(2 * np.pi / (dw + dM) / 60, 3))


def hold_json(h):
    return None if not h else dict(lead=R(h['lead'] / 3600, 1), along=R(h['along'], 3), cross=R(h['cross'] * 3600, 1), km=R(h['km'], 2), n=h['n'],
                                   el=elm(h['el']), tref=R(h['tref'], 3))


def refit(W, g, el, tref):
    g = tuple(sorted(set(g), key=lambda k: W[k]['t0']))
    E, s = fit_groups(W, [g], [shift(el, W[g[0]]['t0'] - tref)], n=6, iters=30, eprior=CFG['eprior'], warm=True)
    return dict(g=g, el=E[0], rms=float(s[0]), tref=W[g[0]]['t0'])


def main(work, out, rehearsal_start='2026-11-24'):
    C = Catalogue(f'{work}/cat.tle', f'{work}/satcat.parquet')
    H = Catalogue(f'{work}/classfd.tle')
    now = float(np.median(C.ep))
    hidden = lambda n: n in H.cat or not public(n) or (n not in C.cat and C.name(n).startswith(('USA', 'NROL')))
    S = load(work, 'sets'); A, rest = S['A'], S['rest']
    refs, att, dm, chains, cls = (load(work, n) for n in ('refs', 'attach', 'direct', 'chains', 'cls'))
    B, ab, cb, audit = (load(work, n) for n in ('bench', 'abench', 'cbench', 'audit'))
    stats = json.load(open(f'{work}/stats.json'))
    aidx = {key(o): i for i, o in enumerate(A)}
    fate = {}
    objects = []

    def info(n):
        i = C.info(n); i.pop('launch'); return i

    def cat_compare(n, el, tref):
        if n not in C.row:
            return None
        r = C.row[n]; E = C.at(np.array([r]), tref)[0]
        return dict(da=R(E[0] - el[0], 1), di=R(np.degrees(E[1] - el[1]), 3), dplane=R(ang(normal(E), normal(el)), 3),
                    age=R((C.ep[r] - tref) / DAY, 1))

    # --- recovered objects: unknown passes joined to a known object's own sightings
    by = collections.defaultdict(list)
    for i, v in att.items():
        by[v[0]].append(i)
    for i, m in dm.items():
        by[m['norad']].append(i)
    refs_by = collections.defaultdict(list)
    for r in refs:
        refs_by[r['norad']].append(r)
    known_by = collections.defaultdict(list)
    for i, o in enumerate(A):
        if o['norad']:
            known_by[o['norad']].append(i)
    for n, ks in by.items():
        if hidden(n):
            for k in ks:
                fate[k] = 'withheld'
            continue
        ks.sort()
        clusters = [[ks[0]]]
        for k in ks[1:]:
            (clusters[-1].append(k) if A[k]['t0'] - A[clusters[-1][0]]['t0'] < 8 * DAY else clusters.append([k]))
        for cl in clusters:
            t_mid = np.mean([A[k]['t0'] for k in cl])
            near = [r for r in refs_by[n] if r['tref'] - 6 * DAY <= t_mid <= r['t1'] + 6 * DAY]
            near.sort(key=lambda r: abs(0.5 * (r['tref'] + r['t1']) - t_mid))
            fitc = None
            if near:
                r = near[0]
                fitc = refit(A, tuple(r['g']) + tuple(cl), r['el'], r['tref'])
                if fitc['rms'] > 0.05:
                    fitc = None
            if fitc is None and n in C.row:
                g = tuple(sorted(set(cl) | {k for k in known_by[n] if abs(A[k]['t0'] - t_mid) < 6 * DAY}))
                t0 = A[g[0]]['t0']; E0 = C.at(np.array([C.row[n]]), t0)[0]
                m = dm.get(cl[0])
                if m:
                    E0 = shift(E0, m['dt'])
                if A[g[-1]]['t0'] - t0 > 1800:
                    fitc = refit(A, g, E0, t0)
                    if fitc['rms'] > 0.05:
                        fitc = refit(A, tuple(cl), shift(E0, A[cl[0]]['t0'] - t0), A[cl[0]]['t0']) if A[cl[-1]]['t0'] - A[cl[0]]['t0'] > 1800 else None
                        if fitc and fitc['rms'] > 0.05:
                            fitc = None
                if fitc is None:
                    g = (cl[0],); t0 = A[g[0]]['t0']
                    E0 = shift(C.at(np.array([C.row[n]]), t0)[0], m['dt'] if m else 0)
                    for _ in range(5):  # slide along the track until the pass lines up
                        E0 = shift(E0, -predict_err(E0, t0, A[g[0]])[0])
                    s0 = track_rms(A[g[0]], E0, t0)
                    if s0 > 0.5:
                        continue
                    fitc = dict(g=g, el=E0, rms=s0, tref=t0, single=True)
            if fitc is None:
                continue
            oid = f'r{n}-{A[cl[0]]["id"]}'
            passes = []
            for k in fitc['g']:
                o = A[k]
                if o['norad']:
                    passes.append(pack(o, fitc['el'], fitc['tref'], role='known'))
                else:
                    fate[k] = 'recovered'
                    extra = dict(role='recovered', how='optical' if k in att else 'catalogue')
                    if k in dm:
                        extra['catOffset'] = R(dm[k]['dt'], 1)
                    if o['adv'] and not hidden(o['adv']):
                        extra['advisory'] = C.name(o['adv'])
                    passes.append(pack(o, fitc['el'], fitc['tref'], **extra))
            objects.append(dict(id=oid, status='recovered', title=C.name(n), obj=info(n), el=elm(fitc['el']), tref=R(fitc['tref'], 3),
                                rms=R(fitc['rms'] * 3600, 1), single=bool(fitc.get('single')), orbit=orbit_summary(fitc['el']), passes=passes,
                                hold=hold_json(holdout(A, fitc)), cmp=cat_compare(n, fitc['el'], fitc['tref'])))

    # --- blind chains
    withheld_chains = 0
    for c, k in zip(chains, cls):
        ids = [aidx[key(rest[j])] for j in c['g']]
        if k['status'] == 'withheld' or ('norad' in k and hidden(k['norad'])):
            withheld_chains += 1
            for i in ids:
                fate[i] = 'withheld'
            continue
        for i in ids:
            fate[i] = 'linked'
        n = k.get('norad')
        inf = info(n) if n else None
        title = inf['name'] if k['status'] == 'identified' else (f"{k['family']} group" if k['status'] == 'family' else 'Unexplained object')
        if k['status'] == 'family' and not fleet(inf['name']):
            title = f"{inf['name']} launch group"
        cands = [dict(info(m['norad']), dO=R(m['dO'], 2), da=R(m['da'], 1), di=R(m['di'], 3)) for m in k['cands'] if not hidden(m['norad'])]
        objects.append(dict(id=f"c{rest[c['g'][0]]['id']}", status='linked', verdict=k['status'], how=k.get('how'), title=title,
                            obj=inf if k['status'] == 'identified' else None, fleet=inf['fleet'] if inf else None, el=elm(c['el']),
                            tref=R(c['tref'], 3), rms=R(c['rms'] * 3600, 1), single=False, orbit=orbit_summary(c['el']),
                            passes=[pack(rest[j], c['el'], c['tref'], role='linked') for j in c['g']], hold=hold_json(holdout(rest, c, 2)),
                            cmp=cat_compare(n, c['el'], c['tref']) if n else None, cands=cands, ncand=k['ncand'],
                            catOffset=R(k['direct']['dt'], 1) if k.get('direct') else None))

    # --- single-pass triage for what is left
    census = []
    fleets = ['Starlink', 'Qianfan', 'Guowang', 'OneWeb', 'Kuiper', 'Iridium', 'Globalstar']
    classes = fleets + ['Other payload', 'Rocket body', 'Debris', 'Unattributed']

    def klass(n):
        i = C.info(n)
        if i['fleet'] in fleets:
            return fleets.index(i['fleet'])
        return {'rocket body': 8, 'debris': 9}.get(i['kind'], 7)

    cache = {}
    open_passes = []
    for i, o in enumerate(A):
        alt, inc = o['m'][0] - RE, np.degrees(o['m'][1])
        if o['norad']:
            if hidden(o['norad']):
                continue
            cl = cache.setdefault(o['norad'], klass(o['norad']))
            census += [int(o['t0'] // 60), round(alt), round(inc, 2), cl, 0]
            continue
        f = fate.get(i)
        if f == 'withheld':
            continue
        if f is None:
            hm = H.plane_matches(o['m'], o['t0'], da=40, di=0.4, dO=1.5)
            pm = C.plane_matches(o['m'], o['t0'], da=40, di=0.4, dO=1.0 + 0.008 * abs(now - o['t0']) / DAY)
            if hm and (not pm or hm[0]['score'] < pm[0]['score']):
                fate[i] = 'withheld'; continue
            if pm:
                cnt = collections.Counter(klass(m['norad']) for m in pm[:30])
                cl, top = cnt.most_common(1)[0]
                if cl >= 7 or top < 0.6 * sum(cnt.values()):
                    cl = 10
            else:
                cl = 10
            f = fate[i] = 'attributed' if cl < 7 else 'open'
            if f == 'open' and o['dur'] > 15 and alt > 600:
                open_passes.append(pack(o, role='open', alt=R(alt, 0), inc=R(inc, 2),
                                        near=[C.name(m['norad']) for m in pm[:3]]))
        else:
            n = att[i][0] if i in att else dm[i]['norad'] if i in dm else None
            if n is None:
                pm = C.plane_matches(o['m'], o['t0'], da=60, di=0.5)
                n = pm[0]['norad'] if pm else None
            cl = klass(n) if n else 10
        census += [int(o['t0'] // 60), round(alt), round(inc, 2), cl, {'recovered': 1, 'linked': 2, 'attributed': 3, 'open': 4}[f]]

    # --- examples of blind recoveries
    shows = []
    for w, ch in B['chains']:
        for c in ch:
            ns = {w[j]['norad'] for j in c['g']}
            if len(ns) != 1 or len(c['g']) < 5:
                continue
            n = ns.pop()
            if hidden(n) or n not in C.row:
                continue
            inf = info(n)
            shows.append((len({w[j]['st'] for j in c['g']}) * 3 + len(c['g']) + (6 if not inf['fleet'] else 0) + (4 if inf['kind'] != 'payload' else 0), w, c, n))
    shows.sort(key=lambda x: -x[0])
    seen = set()
    for _, w, c, n in shows:
        nm = C.name(n)
        if n in seen or nm in seen or len(seen) >= 40:
            continue
        seen |= {n, nm}
        objects.append(dict(id=f'b{n}', status='benchmark', title=C.name(n), obj=info(n), el=elm(c['el']), tref=R(c['tref'], 3),
                            rms=R(c['rms'] * 3600, 1), single=False, orbit=orbit_summary(c['el']),
                            passes=[pack(w[j], c['el'], c['tref'], role='blind') for j in c['g']], hold=hold_json(holdout(w, c)),
                            cmp=cat_compare(n, c['el'], c['tref'])))

    # --- independent catalogue: latest optical orbit per object
    latest = {}
    for r in refs:
        if len(r['g']) >= 3 and not hidden(r['norad']):
            latest[r['norad']] = r
    cat_rows = []
    for n, r in latest.items():
        inf = info(n)
        cat_rows.append([n, inf['name'], {'payload': 0, 'rocket body': 1, 'debris': 2}[inf['kind']], inf['owner'] or '', inf['year'] or 0,
                         len(r['g']), R(r['tref'], 1), R(r['t1'], 0), R(r['rms'] * 3600, 0)] + elm(r['el']))

    # --- forward ledger: orbits current at the end of the archive
    tend = A[-1]['t0']
    ledger = []
    recent = {r['norad']: r for r in refs if not hidden(r['norad']) and len(r['g']) >= 3}
    for n, r in recent.items():
        if tend - r['t1'] < 21 * DAY:
            ledger.append(dict(norad=n, name=C.name(n), tref=R(r['tref'], 3), last=R(r['t1'], 0), n=len(r['g']), el=elm(r['el'])))
    for ob in objects:
        if ob['status'] in ('recovered', 'linked') and not ob['single'] and len(ob['passes']) >= 3 and tend - ob['passes'][-1]['t0'] < 14 * DAY:
            ledger.append(dict(norad=ob['obj']['norad'] if ob['obj'] else None, name=ob['title'], ref=ob['id'], tref=ob['tref'],
                               last=ob['passes'][-1]['t0'], n=len(ob['passes']), el=ob['el']))

    # --- benchmark summary
    W_ = B['windows']
    tot = lambda k: sum(w[k] for w in W_)
    holds = pd.DataFrame(B['holds'])
    rh = pd.DataFrame([dict(lead=h['lead'], km=h['km'], along=h['along'], cross=h['cross'], n=h['n']) for h in load(work, 'refholds') if h])
    bins = [0, 0.5, 1.5, 2.5, 4, 7]
    def curve(df, x, y, edges):
        res = []
        for a, b in zip(edges[:-1], edges[1:]):
            s = df[(df[x] >= a) & (df[x] < b)][y].abs()
            if len(s) >= 5:
                res.append(dict(lo=a, hi=b, n=len(s), p50=R(s.median(), 2), p90=R(s.quantile(.9), 2)))
        return res
    holds['d'] = holds.lead / DAY; rh['d'] = rh.lead / DAY
    cbd = pd.DataFrame(cb)
    # mixed chains: how many stayed inside one fleet
    mixed = same = 0
    for w, ch in B['chains']:
        for c in ch:
            ns = {w[j]['norad'] for j in c['g']}
            if len(ns) > 1:
                mixed += 1
                same += len({fleet(C.name(n)) or n for n in ns}) == 1
    # single-pass accuracy against the catalogue
    errs = []
    for o in A:
        if o['norad'] in C.row and now - o['t0'] < 20 * DAY:
            E = C.E[C.row[o['norad']]]
            errs.append((abs(E[0] - o['m'][0]), abs(np.degrees(E[1] - o['m'][1])), np.hypot(E[4], E[5])))
    errs = np.array(errs)
    bench = dict(windows=[dict(start=w['start'], end=w['end'], passes=w['passes'], chains=w['chains'], pure=w['pure'], linked=w['linked'],
                               correct=w['correct'], recall=R(w['recall']), linkable=w['linkable']) for w in W_],
                 chains=tot('chains'), pure=tot('pure'), linked=tot('linked'), correct=tot('correct'), chains4=tot('chains4'), pure4=tot('pure4'),
                 recall=R(sum(w['recall'] * w['linkable'] for w in W_) / tot('linkable')), passes=tot('passes'), mixed=mixed, mixedSameFleet=same,
                 hold=curve(holds, 'd', 'km', bins), holdAll=curve(rh, 'd', 'km', bins), holdN=len(holds),
                 holdMedian=R(holds.km.median(), 2), holdMedianSec=R(holds.along.abs().median(), 3),
                 holdPts=[[R(d, 2), R(k, 2)] for d, k in zip(holds.d, holds.km)],
                 attach=ab, catalogue=dict(n=len(cbd), assigned=int(cbd.assigned.sum()), correct=int(cbd.ok.sum())),
                 single=dict(n=len(errs), da=R(np.median(errs[:, 0]), 1), di=R(np.median(errs[:, 1]), 3),
                             da90=R(np.quantile(errs[:, 0], .9), 0)))

    drag, bench['forward'] = forecast.calibrate(forecast.pairs(A, refs))
    print('forward', drag, bench['forward'])

    # --- audit
    au = pd.DataFrame(audit)
    au = au[au.age > -1]
    au['f'] = [fleet(C.name(n)) or 'Other' for n in au.norad]
    au['k'] = au.km.abs()
    fresh = au[au.age < 7]
    worst = fresh.sort_values('k', ascending=False).drop_duplicates('norad').head(12)
    aud = dict(n=len(au), curve=curve(au, 'age', 'k', [-1, 2, 5, 10, 20, 30, 46]),
               pts=[[R(a, 1), R(max(k, 0.02), 2), 1 if f in ('Starlink', 'Qianfan', 'Guowang', 'OneWeb', 'Kuiper') else 0] for a, k, f in zip(au.age, au.k, au.f)],
               fleets=[dict(name=f, n=len(g), p50=R(g.k.median(), 1)) for f, g in au[au.age > 10].groupby('f') if len(g) >= 15],
               alts=curve(au[(au.age > 10) & (au.f == 'Other')], 'alt', 'k', [200, 600, 800, 1000, 1300, 2600]),
               worst=[dict(info(r.norad), km=R(r.k, 1), dt=R(r.dt, 2), age=R(r.age, 1), alt=R(r.alt, 0), t=R(r.t, 0)) for r in worst.itertuples()],
               freshMedian=R(au[au.age < 2].k.median(), 2), freshN=int((au.age < 2).sum()))

    # --- stations
    stations = []
    for s, (lat, lon, h) in SITES.items():
        mine = [o for o in A if o['st'] == s]
        if not mine:
            continue
        res = [predict_err(r['el'], r['tref'], A[j])[0] for r in refs if len(r['g']) >= 4 and len({A[j]['st'] for j in r['g']}) > 1 for j in r['g'] if A[j]['st'] == s]
        # field of view in the local sky
        up = np.array([o['R'] / np.linalg.norm(o['R']) for o in mine]); U = np.array([o['u'] for o in mine])
        east = unit(np.cross([0, 0, 1.0], up)); north = np.cross(up, east)
        el_ = np.degrees(np.arcsin(np.sum(U * up, 1))); az = np.degrees(np.arctan2(np.sum(U * east, 1), np.sum(U * north, 1))) % 360
        pick = np.linspace(0, len(mine) - 1, min(250, len(mine))).astype(int)
        stations.append(dict(id=s, name=SITE_NAMES[s], country=SITE_COUNTRY[s], lat=lat, lon=lon, h=h, passes=len(mine),
                             unknown=sum(o['norad'] is None for o in mine), nights=len({o['sess'] for o in mine}),
                             first=mine[0]['sess'], last=mine[-1]['sess'], noise=R(np.median([o['rms'] for o in mine]), 1),
                             dur=R(np.median([o['dur'] for o in mine]), 1), clock=R(np.median(res) * 1000, 0) if len(res) > 20 else None,
                             jitter=R(1.4826 * np.median(np.abs(np.array(res) - np.median(res))) * 1000, 0) if len(res) > 20 else None,
                             sky=[[R(az[q], 0), R(el_[q], 0)] for q in pick]))

    # --- nightly replay for the busiest night of each month
    nights = collections.Counter(o['sess'] for o in A)
    months = collections.defaultdict(list)
    for s in nights:
        months[s[:7]].append(s)
    picks = sorted(max(v, key=nights.get) for v in months.values())
    replay = []
    for s in picks:
        rows = []
        for i, o in enumerate(A):
            if o['sess'] != s or (o['norad'] and hidden(o['norad'])) or fate.get(i) == 'withheld':
                continue
            rows.append(dict(st=o['st'], t0=R(o['t0'], 1), el=elm(o['m']), dur=R(o['dur'], 0), name=C.name(o['norad']) if o['norad'] else None,
                             c=klass(o['norad']) if o['norad'] else 10))
        replay.append(dict(night=s, rows=rows))

    # --- spliced track examples
    spliced = []
    cand = [o for o in objects if o['status'] == 'recovered' for p in o['passes'] if p['role'] == 'recovered' and p['split']]
    for ob in cand:
        p = next(p for p in ob['passes'] if p['role'] == 'recovered' and p['split'])
        if any(x['track'] == p['track'] for x in spliced):
            continue
        sess = A[next(i for i, o in enumerate(A) if o['id'] == p['track'])]['sess']
        M = pd.read_parquet(f'{work}/raw/{sess}/m.parquet', columns=['track_id', 't_utc', 'ra_deg', 'dec_deg'])
        M = M[M.track_id == p['track']].sort_values('t_utc')
        t = M.t_utc.dt.as_unit('us').astype('int64').values / 1e6
        u = radec2v(M.ra_deg.values, M.dec_deg.values) @ prec(t[0]).T
        el = np.array(ob['el'])
        Rs, _ = obs_pos(site_ecef(*SITES[p['st']]), t)
        pr = unit(pos(el, t - ob['tref']) - Rs)
        err = ang(pr, u)
        if (err < 0.1).mean() > 0.9 or (err < 0.1).mean() < 0.3:
            continue
        c0 = unit(u.mean(0)); e1 = unit(np.cross([0, 0, 1.0], c0)); e2 = np.cross(c0, e1)
        xy = lambda v: np.degrees(np.stack([v @ e1, v @ e2], 1) / (v @ c0)[:, None])
        step = max(1, len(t) // 160)
        P, Q = xy(u), xy(pr)
        spliced.append(dict(track=p['track'], ref=ob['id'], name=ob['title'], st=p['st'], t=R(t[0], 0),
                            pts=[[R(t[q] - t[0], 2), R(P[q, 0], 3), R(P[q, 1], 3), int(err[q] < 0.1)] for q in range(0, len(t), step)],
                            pred=[[R(Q[q, 0], 3), R(Q[q, 1], 3)] for q in (0, len(t) - 1)]))
        if len(spliced) >= 6:
            break

    fc = collections.Counter(fate.values())
    nU = sum(o['norad'] is None for o in A)
    summary = dict(generated=int(time.time()), catEpoch=int(now), start=int(A[0]['t0']), end=int(tend),
                   raw=dict(measurements=stats['measurements'], tracks=stats['tracks'], stellar=stats['stellar'], known=stats['known_all'],
                            unknown=stats['unk_all'], short=stats['short'], nights=len(stats['nights'])),
                   passes=dict(total=len(A), known=len(A) - nU, unknown=nU, objects=len({o['norad'] for o in A if o['norad']}),
                               split=sum(o['nseg'] > 1 for o in A if o['norad'] is None)),
                   fate={k: fc.get(k, 0) for k in ('recovered', 'linked', 'attributed', 'open', 'withheld')},
                   withheldChains=withheld_chains, refOrbits=len(refs), catalogueSize=len(cat_rows),
                   nights=[[d, v['known'], v['unk']] for d, v in sorted(stats['nights'].items())],
                   usable=[[d, sum(1 for o in A if o['sess'] == d and o['norad']), sum(1 for o in A if o['sess'] == d and not o['norad'])] for d in sorted(nights)],
                   stations=stations, bench=bench, audit=aud, classes=classes)
    objects.sort(key=lambda o: ({'linked': 0, 'recovered': 1, 'benchmark': 2}[o['status']], -len(o['passes'])))
    dump(f'{out}/summary.json', summary)
    dump(f'{out}/objects.json', objects)
    dump(f'{out}/census.json', census)
    dump(f'{out}/catalogue.json', cat_rows)
    dump(f'{out}/replay.json', replay)
    dump(f'{out}/spliced.json', spliced)
    dump(f'{out}/open.json', sorted(open_passes, key=lambda p: -p['dur'])[:150])
    # Rehearsal ledger: orbits frozen at `cut` and scored on the following three nights.
    start = pd.Timestamp(rehearsal_start, tz='UTC')
    cut = int(start.timestamp())
    after = [(start + pd.Timedelta(days=d)).strftime('%Y-%m-%d') for d in range(3)]
    past = {r['norad']: r for r in refs if not hidden(r['norad']) and len(r['g']) >= 3 and r['t1'] < cut and cut - r['t1'] < 10 * DAY}
    rehearsal = [dict(norad=n, name=C.name(n), tref=R(r['tref'], 3), last=R(r['t1'], 0), n=len(r['g']), el=elm(r['el'])) for n, r in past.items()]
    dump(f'{out}/ledger.json', dict(issued=int(time.time()), after=int(tend), entries=ledger, drag=drag,
                                    rehearsal=dict(after=cut, nights=after, entries=rehearsal)))
    print(summary['fate'], len(objects), len(ledger), len(open_passes))


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--work', default='work', help='working directory for downloads and caches')
    p.add_argument('--out', default='../public/data')
    p.add_argument('--rehearsal', default='2026-11-24', help='first night scored in the forecast rehearsal')
    a = p.parse_args()
    main(a.work, a.out, a.rehearsal)
