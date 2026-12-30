import { json2satrec, sgp4 } from "satellite.js";
import { DEG, position, type Elements, type Vec } from "./model";
import { solveLinear } from "./solve";

const MU72 = 398600.8;
const RE72 = 6378.135;
const K2 = 0.5 * 1.082616e-3 * RE72 * RE72;
const TAU = 2 * Math.PI;
const wrap = (rad: number) => ((((rad / DEG) % 360) + 360) % 360) % 359.99995;

function checksum(line: string) {
  let s = 0;
  for (const ch of line) s += ch === "-" ? 1 : ch >= "0" && ch <= "9" ? +ch : 0;
  return line + (s % 10);
}

/** Catalogue numbers above 99999 use the Alpha-5 scheme (A0000 = 100000). */
export function satnum(n?: number | null) {
  if (!n || n < 1) return "99999";
  if (n < 100000) return String(n).padStart(5, "0");
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const k = Math.floor(n / 10000) - 10;
  return k < letters.length ? letters[k] + String(n % 10000).padStart(4, "0") : "99999";
}

/** SGP4 expects the Kozai mean motion; recover it from the Brouwer semi-major axis. */
function kozai(a: number, i: number, e: number) {
  const n = Math.sqrt(MU72 / a ** 3);
  const d = (1.5 * K2) / (a * a) * ((3 * Math.cos(i) ** 2 - 1) / (1 - e * e) ** 1.5);
  return ((n * (1 + d)) * 86400) / TAU;
}

type Sgp = { mm: number; i: number; O: number; L: number; ex: number; ey: number };

function fields(s: Sgp) {
  const e = Math.min(0.5, Math.max(1e-7, Math.hypot(s.ex, s.ey)));
  const w = Math.atan2(s.ey, s.ex);
  return { e, w, m: s.L - w };
}

function record(s: Sgp, epoch: string) {
  const { e, w, m } = fields(s);
  return json2satrec({
    NORAD_CAT_ID: 99999, EPOCH: epoch, MEAN_MOTION: s.mm, ECCENTRICITY: e, INCLINATION: s.i / DEG,
    RA_OF_ASC_NODE: wrap(s.O), ARG_OF_PERICENTER: wrap(w), MEAN_ANOMALY: wrap(m),
    MEAN_MOTION_DOT: 0, MEAN_MOTION_DDOT: 0, BSTAR: 0, EPHEMERIS_TYPE: 0, CLASSIFICATION_TYPE: "U", ELEMENT_SET_NO: 999, REV_AT_EPOCH: 1,
  } as unknown as Parameters<typeof json2satrec>[0]);
}

const KEYS = ["mm", "i", "O", "L", "ex", "ey"] as const;
const STEP = [1e-3, 1e-4, 1e-4, 1e-4, 1e-4, 1e-4];

/** Least-squares fit of SGP4 mean elements to one day of the analytic orbit. */
export function fitSgp4(el: Elements, epochMs: number, tref: number, samples = 24, iters = 6): Sgp {
  const epoch = new Date(epochMs).toISOString();
  const off = epochMs / 1000 - tref;
  const T = Array.from({ length: samples }, (_, k) => (k * 86400) / (samples - 1));
  const target: Vec[] = T.map((t) => position(el, off + t));
  const resid = (s: Sgp) => {
    const rec = record(s, epoch);
    const out = new Float64Array(samples * 3);
    for (let k = 0; k < samples; k++) {
      const pv = sgp4(rec, T[k] / 60);
      if (!pv || !pv.position) return null;
      out[3 * k] = pv.position.x - target[k][0];
      out[3 * k + 1] = pv.position.y - target[k][1];
      out[3 * k + 2] = pv.position.z - target[k][2];
    }
    return out;
  };
  const cost = (r: Float64Array | null) => (r ? r.reduce((a, x) => a + x * x, 0) : Infinity);
  const bump = (s: Sgp, dx: number[]) => {
    const o = { ...s };
    KEYS.forEach((k, j) => (o[k] += dx[j] * STEP[j]));
    return o;
  };
  let s: Sgp = { mm: kozai(el[0], el[1], Math.hypot(el[4], el[5])), i: el[1], O: el[2], L: el[3], ex: el[4], ey: el[5] };
  let r = resid(s);
  if (!r) return s;
  let c = cost(r);
  for (let it = 0; it < iters; it++) {
    const cur = r;
    const J = KEYS.map((_, j) => {
      const d = [0, 0, 0, 0, 0, 0];
      d[j] = 0.5;
      return (resid(bump(s, d)) ?? cur).map((x, q) => (x - cur[q]) / 0.5);
    });
    const A = J.map((a) => J.map((b) => a.reduce((acc, x, q) => acc + x * b[q], 0)));
    const g = J.map((a) => -a.reduce((acc, x, q) => acc + x * cur[q], 0));
    for (let j = 0; j < 6; j++) A[j][j] = A[j][j] * 1.0001 + 1e-9;
    const dx = solveLinear(A, g);
    let moved = false;
    for (let f = 1; f > 0.1; f /= 2) {
      const s2 = bump(s, dx.map((x) => x * f));
      const r2 = resid(s2);
      const c2 = cost(r2);
      if (r2 && c2 < c) {
        moved = c - c2 > 1e-4 * c;
        s = s2; r = r2; c = c2;
        break;
      }
    }
    if (!moved) break;
  }
  return s;
}

/** Encode fitted mean elements as a TLE whose SGP4 track follows the fitted orbit. */
export function toTle(el: Elements, tref: number, name: string, num?: number | null): string {
  const year = new Date(tref * 1000).getUTCFullYear();
  const jan1 = Date.UTC(year, 0, 1);
  const doy = Number(((tref * 1000 - jan1) / 86400000 + 1).toFixed(8));
  const epochMs = Math.round(jan1 + (doy - 1) * 86400000);
  const s = fitSgp4(el, epochMs, tref);
  const { e, w, m } = fields(s);
  const id = satnum(num);
  const f = (x: number, wdt: number, p: number) => x.toFixed(p).padStart(wdt, " ");
  const l1 = `1 ${id}U 99999A   ${String(year % 100).padStart(2, "0")}${doy.toFixed(8).padStart(12, "0")}  .00000000  00000-0  00000-0 0  999`;
  const ecc = Math.round(e * 1e7).toString().padStart(7, "0");
  const l2 = `2 ${id} ${f(s.i / DEG, 8, 4)} ${f(wrap(s.O), 8, 4)} ${ecc} ${f(wrap(w), 8, 4)} ${f(wrap(m), 8, 4)} ${f(s.mm, 11, 8)}    1`;
  return `${name.slice(0, 24)}\n${checksum(l1)}\n${checksum(l2)}`;
}
