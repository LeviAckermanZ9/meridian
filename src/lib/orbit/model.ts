/**
 * Port of pipeline/model.py and pipeline/astro.py: an analytic mean-element
 * propagator with secular and first-order short-period J2 terms.
 * Vectors are in km in the mean equator of date; times are Unix seconds.
 */
export type Vec = [number, number, number];
/** a (km), inclination, node, mean argument of latitude (rad), e·cos ω, e·sin ω */
export type Elements = [number, number, number, number, number, number];

export const MU = 398600.4418;
export const RE = 6378.137;
export const J2 = 1.08262668e-3;
export const WE = 7.292115e-5;
export const DEG = Math.PI / 180;

export const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec, s: number): Vec => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const norm = (a: Vec) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: Vec): Vec => scale(a, 1 / norm(a));
export const angleDeg = (a: Vec, b: Vec) => Math.atan2(norm(cross(a, b)), dot(a, b)) / DEG;

export function rates(a: number, i: number, e2 = 0) {
  const n = Math.sqrt(MU / (a * a * a));
  const p = a * (1 - e2);
  const k = 1.5 * J2 * (RE / p) ** 2 * n;
  const c = Math.cos(i);
  const c2 = c * c;
  return { dO: -k * c, dw: 0.5 * k * (5 * c2 - 1), dM: n + 0.5 * k * Math.sqrt(1 - e2) * (3 * c2 - 1) };
}

export function position(el: Elements, dt: number, out: Vec = [0, 0, 0]): Vec {
  const [a, i] = el;
  const e2 = el[4] * el[4] + el[5] * el[5];
  const { dO, dw, dM } = rates(a, i, e2);
  const O = el[2] + dO * dt;
  const L = el[3] + (dM + dw) * dt;
  const cw = Math.cos(dw * dt);
  const sw = Math.sin(dw * dt);
  const ex = el[4] * cw - el[5] * sw;
  const ey = el[4] * sw + el[5] * cw;
  const cL = Math.cos(L);
  const sL = Math.sin(L);
  const er = ex * cL + ey * sL;
  const et = ex * sL - ey * cL;
  let u = L + 2 * et + 2.5 * er * et;
  const ci = Math.cos(i);
  const si = Math.sin(i);
  const s2 = si * si;
  const g = (J2 * RE * RE) / a;
  const r = a * (1 - er + et * et) + g * (0.25 * s2 * Math.cos(2 * u) + 0.75 * (3 * s2 - 2));
  u += (g / a) * 0.125 * s2 * Math.sin(2 * u);
  const cu = Math.cos(u);
  const su = Math.sin(u);
  const cO = Math.cos(O);
  const sO = Math.sin(O);
  out[0] = r * (cO * cu - sO * su * ci);
  out[1] = r * (sO * cu + cO * su * ci);
  out[2] = r * (su * si);
  return out;
}

export function shift(el: Elements, dt: number): Elements {
  const [a, i, O, L, ex, ey] = el;
  const { dO, dw, dM } = rates(a, i, ex * ex + ey * ey);
  const cw = Math.cos(dw * dt);
  const sw = Math.sin(dw * dt);
  return [a, i, O + dO * dt, L + (dM + dw) * dt, ex * cw - ey * sw, ex * sw + ey * cw];
}

export function periodSec(el: Elements) {
  const { dw, dM } = rates(el[0], el[1], el[4] ** 2 + el[5] ** 2);
  return (2 * Math.PI) / (dw + dM);
}

export function planeNormal(el: Elements): Vec {
  return [Math.sin(el[1]) * Math.sin(el[2]), -Math.sin(el[1]) * Math.cos(el[2]), Math.cos(el[1])];
}

export function describe(el: Elements) {
  const e = Math.hypot(el[4], el[5]);
  return {
    alt: el[0] - RE,
    perigee: el[0] * (1 - e) - RE,
    apogee: el[0] * (1 + e) - RE,
    inc: el[1] / DEG,
    ecc: e,
    periodMin: periodSec(el) / 60,
    node: ((((el[2] / DEG) % 360) + 360) % 360),
  };
}

export function gmst(t: number) {
  const d = 2440587.5 + t / 86400 - 2451545;
  return ((((280.46061837 + 360.98564736629 * d) % 360) + 360) % 360) * DEG;
}

export function siteEcef(lat: number, lon: number, hM = 0): Vec {
  const f = 1 / 298.257223563;
  const e2 = f * (2 - f);
  const la = lat * DEG;
  const lo = lon * DEG;
  const n = RE / Math.sqrt(1 - e2 * Math.sin(la) ** 2);
  const h = hM / 1000;
  return [(n + h) * Math.cos(la) * Math.cos(lo), (n + h) * Math.cos(la) * Math.sin(lo), (n * (1 - e2) + h) * Math.sin(la)];
}

export function rotZ(v: Vec, g: number): Vec {
  const c = Math.cos(g);
  const s = Math.sin(g);
  return [c * v[0] - s * v[1], s * v[0] + c * v[1], v[2]];
}

export function observer(ecef: Vec, t: number): { r: Vec; v: Vec } {
  const r = rotZ(ecef, gmst(t));
  return { r, v: [-WE * r[1], WE * r[0], 0] };
}

export function radecToVec(ra: number, dec: number): Vec {
  const a = ra * DEG;
  const d = dec * DEG;
  return [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
}

export function vecToRadec(v: Vec): [number, number] {
  const u = unit(v);
  return [((Math.atan2(u[1], u[0]) / DEG) + 360) % 360, Math.asin(Math.max(-1, Math.min(1, u[2]))) / DEG];
}

/** Rotation from J2000 to the mean equator of date (IAU 1976). */
export function precession(t: number): number[][] {
  const T = (2440587.5 + t / 86400 - 2451545) / 36525;
  const s = DEG / 3600;
  const ze = (2306.2181 * T + 0.30188 * T * T + 0.017998 * T ** 3) * s;
  const z = (2306.2181 * T + 1.09468 * T * T + 0.018203 * T ** 3) * s;
  const th = (2004.3109 * T - 0.42665 * T * T - 0.041833 * T ** 3) * s;
  const r3 = (a: number) => [[Math.cos(a), Math.sin(a), 0], [-Math.sin(a), Math.cos(a), 0], [0, 0, 1]];
  const r2 = (a: number) => [[Math.cos(a), 0, -Math.sin(a)], [0, 1, 0], [Math.sin(a), 0, Math.cos(a)]];
  const mul = (A: number[][], B: number[][]) => A.map((row) => [0, 1, 2].map((j) => row[0] * B[0][j] + row[1] * B[1][j] + row[2] * B[2][j]));
  return mul(mul(r3(-z), r2(th)), r3(-ze));
}
export const apply = (M: number[][], v: Vec): Vec => [dot(M[0] as Vec, v), dot(M[1] as Vec, v), dot(M[2] as Vec, v)];
export const applyT = (M: number[][], v: Vec): Vec => [0, 1, 2].map((j) => M[0][j] * v[0] + M[1][j] * v[1] + M[2][j] * v[2]) as Vec;

export function sunVec(t: number): Vec {
  const d = 2440587.5 + t / 86400 - 2451545;
  const g = (357.529 + 0.98560028 * d) * DEG;
  const L = (280.459 + 0.98564736 * d) * DEG;
  const lam = L + 1.915 * DEG * Math.sin(g) + 0.02 * DEG * Math.sin(2 * g);
  const e = (23.439 - 3.6e-7 * d) * DEG;
  return [Math.cos(lam), Math.cos(e) * Math.sin(lam), Math.sin(e) * Math.sin(lam)];
}

export function sunlit(r: Vec, sun: Vec) {
  const along = dot(r, sun);
  return along > 0 || norm(sub(r, scale(sun, along))) > RE;
}

/** Mean elements from an osculating state. */
export function elementsFromState(r: Vec, v: Vec): Elements {
  const rn = norm(r);
  const a = 1 / (2 / rn - dot(v, v) / MU);
  const h = cross(r, v);
  const hn = unit(h);
  const i = Math.acos(Math.max(-1, Math.min(1, hn[2])));
  const O = Math.atan2(h[0], -h[1]);
  const node: Vec = [Math.cos(O), Math.sin(O), 0];
  const w = cross(hn, node);
  const u = Math.atan2(dot(r, w), dot(r, node));
  const ev = sub(scale(cross(v, h), 1 / MU), scale(r, 1 / rn));
  const ex = dot(ev, node);
  const ey = dot(ev, w);
  const et = ex * Math.sin(u) - ey * Math.cos(u);
  const g = (J2 * RE * RE) / a;
  const am = a - 1.5 * g * Math.sin(i) ** 2 * Math.cos(2 * u);
  return [am, i, O, u - 2 * et, ex, ey];
}

/** Inertial km to the Y-up scene used by the globe (Earth radius = 1). */
export function toScene(v: Vec, stretch = 1): Vec {
  let k = 1 / RE;
  if (stretch !== 1) {
    const r = norm(v);
    k = (1 + ((r - RE) / RE) * stretch) / r;
  }
  return [v[0] * k, v[2] * k, -v[1] * k];
}
