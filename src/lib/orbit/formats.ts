import { apply, precession, radecToVec, type Vec } from "./model";

export type RawObs = { t: number; u: Vec; station: string; label: string };

/** Parse one Interactive Observer Designation line (angle formats 1, 2 and 7). */
export function parseIod(line: string): RawObs | null {
  if (line.length < 58) return null;
  const ts = line.slice(23, 40);
  if (!/^\d{14}/.test(ts)) return null;
  const num = (s: string) => Number(s.replace(/ /g, "0"));
  const t = Date.UTC(+ts.slice(0, 4), +ts.slice(4, 6) - 1, +ts.slice(6, 8), +ts.slice(8, 10), +ts.slice(10, 12), +ts.slice(12, 14)) / 1000 + num(ts.slice(14, 17)) / 1000;
  const fmt = line[44];
  const a = line.slice(47, 54);
  const sign = line[54] === "-" ? -1 : 1;
  const d = line.slice(55, 61);
  let ra: number;
  let dec: number;
  if (fmt === "1") {
    ra = 15 * (num(a.slice(0, 2)) + (num(a.slice(2, 4)) + num(a.slice(4, 7)) / 1000) / 60);
    dec = num(d.slice(0, 2)) + (num(d.slice(2, 4)) + num(d.slice(4, 6)) / 100) / 60;
  } else if (fmt === "2") {
    ra = 15 * (num(a.slice(0, 2)) + (num(a.slice(2, 4)) + num(a.slice(4, 7)) / 1000) / 60);
    dec = num(d.slice(0, 2)) + num(d.slice(2, 6)) / 10000;
  } else if (fmt === "7") {
    ra = 15 * (num(a.slice(0, 2)) + (num(a.slice(2, 4)) + num(a.slice(4, 7)) / 1000) / 60);
    dec = num(d.slice(0, 2)) + (num(d.slice(2, 4)) + num(d.slice(4, 6)) / 60) / 60;
  } else return null;
  dec *= sign;
  if (!Number.isFinite(ra) || !Number.isFinite(dec) || Math.abs(dec) > 90 || ra >= 360) return null;
  return { t, u: apply(precession(t), radecToVec(ra, dec)), station: line.slice(16, 20).trim(), label: line.slice(0, 5).trim() };
}

/** Accepts IOD lines or CSV rows of "ISO time, RA deg, Dec deg". */
export function parseObservations(text: string): { obs: RawObs[]; skipped: number } {
  const obs: RawObs[] = [];
  let skipped = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (!line.trim() || line.startsWith("#")) continue;
    const parts = line.split(/[,\t;]/).map((s) => s.trim());
    if (parts.length >= 3) {
      const t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(parts[0]) ? parts[0] : parts[0] + "Z") / 1000;
      const ra = Number(parts[1]);
      const dec = Number(parts[2]);
      if (Number.isFinite(t) && parts[1] !== "" && Number.isFinite(ra) && Number.isFinite(dec) && Math.abs(dec) <= 90) {
        obs.push({ t, u: apply(precession(t), radecToVec(ra, dec)), station: "", label: "" });
      } else skipped++;
      continue;
    }
    const o = parseIod(line);
    if (o) obs.push(o);
    else skipped++;
  }
  obs.sort((a, b) => a.t - b.t);
  return { obs, skipped };
}

/** Split a stream of observations into passes separated by more than five minutes. */
export function groupPasses(obs: RawObs[], gap = 300) {
  const out: RawObs[][] = [];
  for (const o of obs) {
    const last = out[out.length - 1];
    if (last && o.t - last[last.length - 1].t < gap) last.push(o);
    else out.push([o]);
  }
  return out;
}
