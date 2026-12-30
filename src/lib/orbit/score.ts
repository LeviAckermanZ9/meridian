import { MU, RE, apply, shift, precession, radecToVec, type Elements, type Vec } from "./model";
import { makePass, predictError, summarize } from "./solve";

export const SITES: Record<number, { lat: number; lon: number; h: number; name: string }> = {
  4: { lat: 36.970648, lon: 22.146465, h: 6, name: "Kalamata A" },
  7: { lat: 53.1094, lon: 6.1076, h: 46, name: "Drachten" },
  11: { lat: 52.8344, lon: 6.3785, h: 10, name: "Dwingeloo" },
  12: { lat: 36.9705402, lon: 22.1464347, h: 20.6, name: "Kalamata B" },
  13: { lat: 37.2592424, lon: 22.5874235, h: 1441, name: "Mpakano" },
  14: { lat: 36.9708, lon: 22.14646, h: 20, name: "Kalamata C" },
  15: { lat: 52.0, lon: 4.198, h: 1.2, name: "Monster" },
  18: { lat: 51.99155, lon: 4.1989, h: 56, name: "Monster B" },
};

export type Segment = { track: number; st: number; norad: number; ts: number[]; ra: number[]; dec: number[] };
export type Entry = { norad: number | null; name: string; tref: number; last: number; n: number; el: Elements };
export type Scored = { track: number; norad: number; name: string; site: string; t: number; lead: number; along: number; cross: number; km: number; n: number };

/** Parse CCSDS TDM text, keeping only the wanted objects. */
export function parseTdm(text: string, want: Set<number>): Segment[] {
  const out: Segment[] = [];
  for (const block of text.split("META_START").slice(1)) {
    const norad = Number(/PARTICIPANT_2\s*=\s*(\d+)/.exec(block)?.[1]);
    if (!want.has(norad)) continue;
    const st = Number(/PARTICIPANT_1\s*=\s*SATNOGS-OPTICAL-(\d+)/.exec(block)?.[1]);
    const track = Number(/COMMENT\s*=\s*track (\d+)/.exec(block)?.[1]);
    const seg: Segment = { track, st, norad, ts: [], ra: [], dec: [] };
    const re = /ANGLE_1\s*=\s*(\S+)\s+([-\d.]+)\s*\n\s*ANGLE_2\s*=\s*\S+\s+([-\d.]+)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(block))) {
      seg.ts.push(Date.parse(m[1].slice(0, 23) + "Z") / 1000);
      seg.ra.push(+m[2]);
      seg.dec.push(+m[3]);
    }
    out.push(seg);
  }
  return out;
}

export type Drag = { k: number; H: number };
/** Seconds a real object runs ahead of a drag-free prediction (pipeline/forecast.py). */
export function dragDrift(e: Entry, t: number, d?: Drag) {
  if (!d) return 0;
  const tm = (t - (e.tref + e.last) / 2) / 86400, sp = (e.last - e.tref) / 86400;
  return d.k * Math.exp(-(e.el[0] - RE - 800) / d.H) * (tm * tm - (sp / 2) ** 2 / 3);
}

export function scoreSegments(segs: Segment[], entries: Entry[], after: number, drag?: Drag): Scored[] {
  const by = new Map(entries.filter((e) => e.norad).map((e) => [e.norad!, e]));
  const out: Scored[] = [];
  for (const g of segs) {
    const e = by.get(g.norad);
    const site = SITES[g.st];
    if (!e || !site || g.ts.length < 20 || g.ts[g.ts.length - 1] - g.ts[0] < 6 || g.ts[0] <= after) continue;
    const M = precession(g.ts[0]);
    let ts = g.ts;
    let us: Vec[] = g.ra.map((r, i) => apply(M, radecToVec(r, g.dec[i])));
    let f = summarize(ts, us);
    if (f.rmsArcsec > 120) {
      // drop stray points around the median-centred half
      const mid = Math.floor(ts.length / 2);
      const half = ts.length > 60 ? [Math.floor(mid / 2), Math.floor(mid * 1.5)] : [0, mid];
      ts = ts.slice(half[0], half[1]);
      us = us.slice(half[0], half[1]);
      if (ts.length < 10) continue;
      f = summarize(ts, us);
      if (f.rmsArcsec > 120) continue;
    }
    const p = makePass(String(g.track), site, f.t0, f.u, f.du, [ts[0], ts[ts.length - 1]], [us[0], us[us.length - 1]]);
    const err = predictError(shift(e.el, dragDrift(e, f.t0, drag)), e.tref, p);
    if (!err.front || Math.abs(err.cross) > 3) continue;
    out.push({ track: g.track, norad: g.norad, name: e.name, site: site.name, t: f.t0, lead: f.t0 - e.last, along: err.along, cross: err.cross * 3600, km: Math.abs(err.along) * Math.sqrt(MU / e.el[0]), n: e.n });
  }
  return out;
}
