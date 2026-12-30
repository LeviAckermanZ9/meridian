"""Run validation, identification and blind linking. Results are cached in the work directory."""
import argparse, collections, os, pickle, time
import numpy as np
from astro import RE, MU, unit, ang
from model import pos
from link import DAY, CFG, annotate, merge_fragments, link, evaluate, fit_groups, shift, predict_err, normal
import identify as I


def cached(work, name, fn):
    p = f'{work}/cache_{name}.pkl'
    if os.path.exists(p):
        return pickle.load(open(p, 'rb'))
    t = time.time()
    print(f'[{name}]', flush=True)
    v = fn()
    pickle.dump(v, open(p, 'wb'))
    print(f'[{name}] done in {time.time() - t:.0f}s', flush=True)
    return v


def public(n):
    return n is not None and not (80000 <= n < 100000)


def holdout(W, c, minfit=3):
    """Refit without the last pass and measure how well that pass is predicted."""
    g = c['g']
    if len(g) < minfit + 1:
        return None
    fit, last = g[:-1], g[-1]
    E, s = fit_groups(W, [fit], [c['el']], n=5, iters=20, eprior=CFG['eprior'], warm=True)
    al, cr, de, rr = predict_err(E[0], W[fit[0]]['t0'], W[last])
    return dict(lead=W[last]['t0'] - W[fit[-1]]['t0'], along=al, cross=cr, n=len(fit), span=W[fit[-1]]['t0'] - W[fit[0]]['t0'],
                km=abs(al) * np.sqrt(MU / E[0][0]), el=E[0], tref=W[fit[0]]['t0'])


def _hold_job(c):
    return holdout(I._W, c)


def windows(W, days=21):
    t0 = W[0]['t0']
    out = collections.defaultdict(list)
    for o in W:
        out[int((o['t0'] - t0) // (days * DAY))].append(o)
    return [out[k] for k in sorted(out)]


def benchmark(K):
    ws = windows(K, 14)
    rows, holds, res = [], [], []
    for w in ws:
        print(' window', w[0]['sess'], len(w), flush=True)
        ch = link(w)
        res.append(ch)
        e = evaluate(w, ch)
        e4 = evaluate(w, [c for c in ch if len(c['g']) >= 4])
        e.update(start=w[0]['sess'], end=w[-1]['sess'], passes=len(w), chains4=e4['chains'], pure4=e4['pure'])
        rows.append(e)
        for c in ch:
            h = holdout(w, c)
            if h:
                h.pop('el'); h['alt'] = c['el'][0] - RE; holds.append(h)
    return dict(windows=rows, holds=holds, chains=[(w, ch) for w, ch in zip(ws, res)])


def attach_benchmark(K):
    W = [dict(o) for o in K]
    rng = np.random.default_rng(1)
    hide = sorted(rng.choice(len(W), len(W) // 6, replace=False).tolist())
    truth = {k: W[k]['norad'] for k in hide}
    for k in hide:
        W[k]['norad'] = None
    refs = I.reference_orbits(W)
    A = I.attach(refs, W, hide)
    cover = collections.defaultdict(list)
    for r in refs:
        cover[r['norad']].append(r)
    possible = sum(any(r['tref'] - 6 * DAY <= W[k]['t0'] <= r['t1'] + 6 * DAY for r in cover[truth[k]]) for k in hide)
    return dict(hidden=len(hide), possible=int(possible), assigned=len(A), correct=sum(v[0] == truth[k] for k, v in A.items()))


def cat_benchmark(C, K):
    now = np.median(C.ep)
    rng = np.random.default_rng(2)
    pool = [o for o in K if o['norad'] in C.row and now - o['t0'] < 45 * DAY]
    pool = [pool[i] for i in rng.choice(len(pool), min(800, len(pool)), replace=False)]
    rows = []
    for o in pool:
        m = I.accept(I.match_catalogue(C, o, window=600))
        rows.append(dict(age=(now - o['t0']) / DAY, assigned=m is not None, ok=bool(m and m['norad'] == o['norad'])))
    return rows


def audit(C, K, days=45):
    """How far the current public catalogue sits from each observed pass, as a function of element age."""
    now = np.median(C.ep)
    rows = []
    for o in K:
        if o['norad'] not in C.row or now - o['t0'] > days * DAY:
            continue
        r = C.row[o['norad']]
        el = C.at(np.array([r]), o['t0'])[0]
        dts = np.arange(-900, 901, 15.0)
        P = unit(pos(el, dts) - o['R'])
        k = int(np.argmax(P @ o['u']))
        if P[k] @ o['u'] < np.cos(np.radians(8)):
            continue
        m = I.refine(C.cat[o['norad']][1], o, dts[k], span=60)
        if not m or abs(m['cross']) > 1.5 or m['head'] > 2:
            continue
        rows.append(dict(norad=o['norad'], st=o['st'], sess=o['sess'], t=o['t0'], age=(C.ep[r] - o['t0']) / DAY, dt=m['dt'],
                         cross=m['cross'], km=m['dt'] * np.sqrt(MU / el[0]), alt=el[0] - RE, rng=m['rng']))
    return rows


def merge_chains(W, chains, reach=25 * DAY):
    """Join chains of the same object separated by gaps in coverage."""
    chains = sorted(chains, key=lambda c: c['tref'])
    changed = True
    while changed:
        changed = False
        for i, a in enumerate(chains):
            for j in range(i + 1, len(chains)):
                b = chains[j]
                gap = b['tref'] - W[a['g'][-1]]['t0']
                if gap > reach or abs(a['el'][0] - b['el'][0]) > 8 or abs(a['el'][1] - b['el'][1]) > np.radians(0.1):
                    continue
                eb = shift(a['el'], b['tref'] - a['tref'])
                if ang(normal(eb), normal(b['el'])) > 0.25:
                    continue
                g = tuple(sorted(set(a['g']) | set(b['g'])))
                E, s = fit_groups(W, [g], [a['el']], n=4, iters=30, eprior=CFG['eprior'], warm=True)
                if s[0] < CFG['acc_th']:
                    chains[i] = dict(g=g, el=E[0], rms=float(s[0]), tref=W[g[0]]['t0'])
                    del chains[j]; changed = True
                    break
            if changed:
                break
    return chains


def classify(C, H, W, c, refs_by):
    el, t = c['el'], c['tref']
    # 1. optical references
    votes = collections.Counter()
    for n, rs in refs_by.items():
        for r in rs:
            if abs(r['el'][0] - el[0]) > 15 or abs(r['el'][1] - el[1]) > np.radians(0.2) or abs(r['tref'] - t) > 20 * DAY:
                continue
            errs = [predict_err(r['el'], r['tref'], W[k]) for k in c['g']]
            if all(abs(e[0]) < 15 and abs(e[1]) < 0.4 and e[2] < 1 for e in errs):
                votes[n] += 1
    pub = C.plane_matches(el, t, da=45, di=0.25)
    hid = H.plane_matches(el, t, da=30, di=0.3, dO=2.5)
    # 2. direct catalogue match for recent chains
    last = W[c['g'][-1]]
    direct = None
    if np.median(C.ep) - last['t0'] < 45 * DAY:
        tally = collections.defaultdict(list)
        for k in c['g']:
            for m in I.match_catalogue(C, W[k], window=900)[:5]:
                if m['score'] < 8:
                    tally[m['norad']].append(m)
        full = sorted(((np.mean([m['score'] for m in v]), n, v) for n, v in tally.items() if len(v) == len(c['g'])), key=lambda x: x[0])
        if full and full[0][0] < 5 and (len(full) == 1 or full[1][0] > 1.8 * max(full[0][0], 0.7)):
            direct = dict(norad=full[0][1], dt=float(np.mean([m['dt'] for m in full[0][2]])), score=float(full[0][0]))
    adv = collections.Counter(W[k]['adv'] for k in c['g'] if W[k]['adv'])
    out = dict(cands=pub[:6], ncand=len(pub), adv=adv.most_common(3), direct=direct)
    best_pub = pub[0]['score'] if pub else 1e9
    if hid and (hid[0]['score'] < best_pub or abs(hid[0]['da']) < 10 and (not pub or abs(pub[0]['da']) > 8)):
        out['status'] = 'withheld'
        return out
    if votes:
        out.update(status='identified', norad=votes.most_common(1)[0][0], how='optical')
    elif direct:
        out.update(status='identified', norad=direct['norad'], how='catalogue')
    elif pub:
        fams = collections.Counter(I.family(C.name(m['norad'])) for m in pub if m['score'] < best_pub + 2.5)
        fam, cnt = fams.most_common(1)[0]
        top = pub[0]
        if (len(pub) == 1 and abs(top['da']) < 15) or (len(pub) > 1 and pub[1]['score'] > 2.5 * max(top['score'], 0.5)):
            out.update(status='identified', norad=top['norad'], how='plane')
        else:
            lead = next(m for m in pub if I.family(C.name(m['norad'])) == fam)
            out.update(status='family', family=fam, norad=lead['norad'], how='plane')
    else:
        # An unmatched orbit inside a shell used by withheld objects is withheld too.
        shell = (np.abs(H.E[:, 0] - el[0]) < 60) & (np.abs(H.E[:, 1] - el[1]) < np.radians(0.6))
        out['status'] = 'withheld' if shell.sum() >= 2 else 'unexplained'
    return out


def main(work):
    tr = pickle.load(open(f'{work}/clean.pkl', 'rb'))
    def ann():
        annotate(tr)
        return tr
    W_all = cached(work, 'ann', ann)
    W = annotate(W_all)
    C = I.Catalogue(f'{work}/cat.tle', f'{work}/satcat.parquet')
    H = I.Catalogue(f'{work}/classfd.tle')
    now = float(np.median(C.ep))

    K = merge_fragments([dict(o) for o in W if public(o['norad'])])
    U = merge_fragments([dict(o) for o in W if o['norad'] is None])
    print(len(K), 'known passes,', len(U), 'unidentified passes')

    cached(work, 'bench', lambda: benchmark(K))
    cached(work, 'abench', lambda: attach_benchmark(K))
    cached(work, 'cbench', lambda: cat_benchmark(C, K))
    cached(work, 'audit', lambda: audit(C, K))

    A = sorted(K + U, key=lambda o: o['t0'])
    refs = cached(work, 'refs', lambda: I.reference_orbits(A))
    cached(work, 'refholds', lambda: I.pmap(_hold_job, [r for r in refs if len(r['g']) >= 4], A))
    targets = [i for i, o in enumerate(A) if o['norad'] is None]
    att = cached(work, 'attach', lambda: I.attach(refs, A, targets))
    print('attached', len(att))

    def direct():
        out = {}
        for i in targets:
            if i in att or now - A[i]['t0'] > 45 * DAY:
                continue
            M = I.match_catalogue(C, A[i], window=600)
            m = I.accept(M)
            if m:
                out[i] = m
        return out
    dm = cached(work, 'direct', direct)
    print('direct', len(dm))

    rest = [A[i] for i in targets if i not in att]
    chains = cached(work, 'chains', lambda: merge_chains(rest, link(rest)))
    refs_by = collections.defaultdict(list)
    for r in refs:
        refs_by[r['norad']].append(r)
    cls = cached(work, 'cls', lambda: [classify(C, H, rest, c, refs_by) for c in chains])
    for c, k in zip(chains, cls):
        print(f"{len(c['g']):2d} {c['el'][0]-RE:6.0f} {np.degrees(c['el'][1]):6.2f} {rest[c['g'][0]]['sess']} {k['status']:12s} {k.get('how','')} "
              f"{C.name(k['norad']) if 'norad' in k else ''} {k.get('family','')} n={k['ncand']} adv={[C.name(a) for a,_ in k['adv']][:2]}")
    pickle.dump(dict(A=A, rest=rest), open(f'{work}/cache_sets.pkl', 'wb'))


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--work', default='work', help='working directory for downloads and caches')
    main(p.parse_args().work)
