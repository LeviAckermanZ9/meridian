import {
  DEG, MU, RE, add, angleDeg, cross, dot, elementsFromState, norm, observer, planeNormal, position, rates, scale, shift, siteEcef, sub, unit,
  type Elements, type Vec,
} from "./model";

/** One pass across a camera: a fitted line of sight plus a handful of samples. */
export type Pass = {
  id: string;
  t0: number;
  u: Vec;
  du: Vec;
  ts: number[];
  us: Vec[];
  ecef: Vec;
  R: Vec;
  V: Vec;
  Rs: Vec[];
  rate: number;
  d: Vec;
  c: Vec;
  el: Elements | null;
  rho: number | null;
};

export function makePass(id: string, site: { lat: number; lon: number; h?: number }, t0: number, u: Vec, du: Vec, ts: number[], us: Vec[]): Pass {
  const ecef = siteEcef(site.lat, site.lon, site.h ?? 0);
  const { r, v } = observer(ecef, t0);
  const rate = norm(du);
  const d = scale(du, 1 / rate);
  const p: Pass = { id, t0, u, du, ts, us, ecef, R: r, V: v, Rs: ts.map((t) => observer(ecef, t).r), rate, d, c: cross(u, d), el: null, rho: null };
  const sol = circularSolution(p);
  if (sol) {
    p.el = sol.el;
    p.rho = sol.rho;
  }
  return p;
}

/** State on the line of sight at range rho. Without rd, the range rate of a circular orbit is used. */
export function stateAt(p: Pass, rho: number, rd?: number) {
  const r = add(p.R, scale(p.u, rho));
  const vt = add(p.V, scale(p.du, rho));
  const rate = rd ?? -dot(r, vt) / dot(r, p.u);
  return { r, v: add(vt, scale(p.u, rate)), rd: rate };
}

export function circularSolution(p: Pass) {
  const q = (rho: number) => {
    const s = stateAt(p, rho);
    return (dot(s.v, s.v) * norm(s.r)) / MU - 1;
  };
  const n = 300;
  let lo = 150;
  let qlo = q(lo);
  for (let k = 1; k <= n; k++) {
    const hi = 150 * (20000 / 150) ** (k / n);
    const qhi = q(hi);
    if (qlo * qhi < 0) {
      let a = lo;
      let b = hi;
      let qa = qlo;
      for (let it = 0; it < 40; it++) {
        const m = (a + b) / 2;
        const qm = q(m);
        if (qa * qm <= 0) b = m;
        else {
          a = m;
          qa = qm;
        }
      }
      const rho = (a + b) / 2;
      const s = stateAt(p, rho);
      const el = elementsFromState(s.r, s.v);
      el[4] = 0;
      el[5] = 0;
      return { rho, el };
    }
    lo = hi;
    qlo = qhi;
  }
  return null;
}

export type Hypothesis = { rho: number; rd: number; el: Elements };

/** Every bound low orbit consistent with one pass (the admissible region). */
export function hypotheses(p: Pass, maxEcc = 0.04, step = 1): Hypothesis[] {
  const out: Hypothesis[] = [];
  const center = p.rho ?? 1000;
  const width = maxEcc * 2.2;
  for (let j = -20; j <= 20; j += step) {
    const rho = center * (1 + (j / 20) * width);
    const base = stateAt(p, rho).rd;
    for (let k = -10; k <= 10; k += step) {
      const rd = base + (k / 10) * maxEcc * 9;
      const s = stateAt(p, rho, rd);
      const el = elementsFromState(s.r, s.v);
      const e = Math.hypot(el[4], el[5]);
      if (!(el[0] > RE + 200 && el[0] < RE + 3000) || e > maxEcc || el[0] * (1 - e) < RE + 180) continue;
      out.push({ rho, rd, el });
    }
  }
  return out;
}

export function predictError(el: Elements, tref: number, p: Pass) {
  const dt = p.t0 - tref;
  const p0 = unit(sub(position(el, dt), p.R));
  const p1 = unit(sub(position(el, dt + 1), add(p.R, p.V)));
  let pv = sub(p1, p0);
  pv = sub(pv, scale(p0, dot(pv, p0)));
  const pr = norm(pv);
  const off = sub(p0, p.u);
  return { along: dot(off, p.d) / p.rate, cross: dot(off, p.c) / DEG, heading: angleDeg(pv, p.d), ratio: pr / p.rate, front: dot(p0, p.u) > 0.9 };
}

export function passRms(el: Elements, tref: number, p: Pass) {
  let s = 0;
  for (let k = 0; k < p.ts.length; k++) {
    const r = sub(unit(sub(position(el, p.ts[k] - tref), p.Rs[k])), p.us[k]);
    s += dot(r, r);
  }
  return Math.sqrt(s / p.ts.length) / DEG;
}

const SC = [2, 1e-3, 1e-3, 1e-3, 1e-3, 1e-3];

export function solveLinear(A: number[][], b: number[]) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let i = 0; i < n; i++) {
    let piv = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[piv][i])) piv = r;
    [M[i], M[piv]] = [M[piv], M[i]];
    if (Math.abs(M[i][i]) < 1e-300) return new Array(n).fill(0);
    for (let r = i + 1; r < n; r++) {
      const f = M[r][i] / M[i][i];
      for (let c = i; c <= n; c++) M[r][c] -= f * M[i][c];
    }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = M[i][n];
    for (let c = i + 1; c < n; c++) s -= M[i][c] * x[c];
    x[i] = s / M[i][i];
  }
  return x as number[];
}

/** Levenberg–Marquardt fit of mean elements to one or more passes. */
export function fit(el0: Elements, tref: number, passes: Pass[], opts: { free?: number; iters?: number; eprior?: number; samples?: number } = {}) {
  const free = opts.free ?? 6;
  const iters = opts.iters ?? 25;
  const eprior = opts.eprior ?? 0.012;
  const ns = opts.samples ?? 5;
  const sig = 1e-4;
  const T: number[] = [];
  const R: Vec[] = [];
  const U: Vec[] = [];
  for (const p of passes) {
    const m = Math.min(ns, p.ts.length);
    for (let k = 0; k < m; k++) {
      const idx = Math.round((k * (p.ts.length - 1)) / Math.max(1, m - 1));
      T.push(p.ts[idx] - tref);
      R.push(p.Rs[idx]);
      U.push(p.us[idx]);
    }
  }
  const tmp: Vec = [0, 0, 0];
  const resid = (el: Elements) => {
    const out = new Float64Array(T.length * 3 + (free === 6 ? 2 : 0));
    for (let k = 0; k < T.length; k++) {
      const q = unit(sub(position(el, T[k], tmp), R[k]));
      for (let j = 0; j < 3; j++) out[3 * k + j] = (q[j] - U[k][j]) / sig;
    }
    if (free === 6) {
      out[3 * T.length] = el[4] / eprior;
      out[3 * T.length + 1] = el[5] / eprior;
    }
    return out;
  };
  const cost = (r: Float64Array) => r.reduce((s, x) => s + x * x, 0);
  let el = [...el0] as Elements;
  let r = resid(el);
  let c = cost(r);
  let lam = 1e-2;
  for (let it = 0; it < iters; it++) {
    const J: Float64Array[] = [];
    for (let k = 0; k < free; k++) {
      const e2 = [...el] as Elements;
      e2[k] += SC[k] * 0.02;
      const r2 = resid(e2);
      J.push(r2.map((x, i) => (x - r[i]) / 0.02));
    }
    const A = J.map((a) => J.map((b) => a.reduce((s, x, i) => s + x * b[i], 0)));
    const g = J.map((a) => -a.reduce((s, x, i) => s + x * r[i], 0));
    for (let k = 0; k < free; k++) A[k][k] += lam * A[k][k] + 1e-8;
    const dx = solveLinear(A, g).map((x) => Math.max(-10, Math.min(10, x)));
    const e2 = [...el] as Elements;
    for (let k = 0; k < free; k++) e2[k] += dx[k] * SC[k];
    const en = Math.hypot(e2[4], e2[5]);
    if (en > 0.1) {
      e2[4] *= 0.1 / en;
      e2[5] *= 0.1 / en;
    }
    const r2 = resid(e2);
    const c2 = cost(r2);
    if (c2 < c) {
      const done = c - c2 < 1e-6 * c;
      el = e2;
      r = r2;
      c = c2;
      lam *= 0.3;
      if (done) break;
    } else lam = Math.min(lam * 5, 1e6);
  }
  let s = 0;
  for (let k = 0; k < 3 * T.length; k++) s += r[k] * r[k];
  return { el, rms: Math.sqrt(s / T.length) * sig / DEG };
}

export type Solution = { el: Elements; tref: number; rms: number; revs: number };

/** Candidate joint orbits for two passes, one per plausible revolution count. */
export function pairSeeds(a: Pass, b: Pass, tol = 60) {
  if (!a.el || !b.el) return [];
  const d = b.t0 - a.t0;
  const am = (a.el[0] + b.el[0]) / 2;
  const im = (a.el[1] + b.el[1]) / 2;
  const { dw, dM } = rates(am, im);
  const du = dw + dM;
  const ph = ((((b.el[3] - (a.el[3] + du * d) + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
  const lo = Math.min(a.el[0], b.el[0]) - tol;
  const hi = Math.max(a.el[0], b.el[0]) + tol;
  const out: { el: Elements; revs: number }[] = [];
  for (let k = -3; k <= 3; k++) {
    const tot = du * d + ph + 2 * Math.PI * k;
    if (tot <= 1) continue;
    const ai = am * ((du * d) / tot) ** (2 / 3);
    if (ai > lo && ai < hi) out.push({ el: [ai, im, a.el[2], a.el[3], 0, 0], revs: Math.round(tot / (2 * Math.PI)) });
  }
  return out;
}

export function planeGap(a: Pass, b: Pass) {
  if (!a.el || !b.el) return Infinity;
  return angleDeg(planeNormal(shift(a.el, b.t0 - a.t0)), planeNormal(b.el));
}

/** Fit every plausible orbit through a set of passes, best first. */
export function solveSet(input: Pass[]): Solution[] {
  const ps = [...input].sort((x, y) => x.t0 - y.t0);
  if (!ps.length || !ps[0].el) return [];
  const a = ps[0];
  if (ps.length === 1) return [{ el: a.el!, tref: a.t0, rms: passRms(a.el!, a.t0, a), revs: 0 }];
  const b = ps.find((p) => p.t0 - a.t0 > 900 && p.el);
  if (!b) {
    const f = fit(a.el!, a.t0, ps, { free: 4 });
    return [{ ...f, tref: a.t0, revs: 0 }];
  }
  const sols = pairSeeds(a, b).map((s) => {
    const c = fit(s.el, a.t0, ps, { free: 4, iters: 20 });
    const f = fit(c.el, a.t0, ps, { free: 6, iters: 25 });
    return { ...f, tref: a.t0, revs: s.revs };
  });
  return sols.sort((x, y) => x.rms - y.rms);
}

/** Fit a pass summary from raw samples (t in seconds, u in the of-date frame). */
export function summarize(ts: number[], us: Vec[]) {
  const t0 = (ts[0] + ts[ts.length - 1]) / 2;
  const h = Math.max(1, (ts[ts.length - 1] - ts[0]) / 2);
  const deg = ts.length >= 6 && h > 4 ? 2 : 1;
  const basis = (t: number) => {
    const x = (t - t0) / h;
    return deg === 2 ? [1, x, x * x] : [1, x];
  };
  const B = ts.map(basis);
  const A = B[0].map((_, i) => B[0].map((__, j) => B.reduce((s, row) => s + row[i] * row[j], 0)));
  const C = [0, 1, 2].map((ax) => solveLinear(A, B[0].map((_, i) => B.reduce((s, row, k) => s + row[i] * us[k][ax], 0))));
  const u = unit([C[0][0], C[1][0], C[2][0]]);
  let du: Vec = [C[0][1] / h, C[1][1] / h, C[2][1] / h];
  du = sub(du, scale(u, dot(du, u)));
  let s = 0;
  B.forEach((row, k) => {
    const f = [0, 1, 2].map((ax) => row.reduce((acc, x, i) => acc + x * C[ax][i], 0)) as Vec;
    const r = sub(f, us[k]);
    s += dot(r, r);
  });
  return { t0, u, du, rmsArcsec: (Math.sqrt(s / ts.length) / DEG) * 3600 };
}
