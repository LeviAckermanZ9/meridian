import { readFileSync } from "node:fs";
import { describe as suite, expect, it } from "vitest";
import { twoline2satrec, sgp4 } from "satellite.js";
import { groupPasses, parseIod, parseObservations } from "./formats";
import { satnum, toTle } from "./tle";
import { DEG, RE, angleDeg, applyT, describe, norm, position, precession, sub, vecToRadec, type Elements, type Vec } from "./model";
import { predictPasses } from "./predict";
import { parseTdm, SITES } from "./score";
import { hypotheses, makePass, planeGap, solveSet, summarize } from "./solve";

type P = { id: string; st: number; t0: number; u: Vec; du: Vec; ts: number[]; us: Vec[] };
const objects: { id: string; status: string; el: Elements; passes: P[] }[] = JSON.parse(readFileSync("public/data/objects.json", "utf8"));
const summary = JSON.parse(readFileSync("public/data/summary.json", "utf8"));
const unpack = (p: P) => makePass(p.id, SITES[p.st], p.t0, p.u, p.du, p.ts.map((t) => p.t0 + t), p.us);
const cases = objects.filter((o) => o.status === "benchmark");

suite("browser orbit solver on real sightings", () => {
  it("recovers altitude and inclination from a single pass", () => {
    const errs = cases.map((o) => {
      const p = unpack(o.passes[0]);
      return [Math.abs(p.el![0] - o.el[0]), Math.abs(p.el![1] - o.el[1]) / DEG];
    });
    const med = (k: number) => errs.map((e) => e[k]).sort((a, b) => a - b)[errs.length >> 1];
    expect(med(0)).toBeLessThan(25);
    expect(med(1)).toBeLessThan(0.2);
  });

  it("matches the pipeline's multi-pass solution", () => {
    for (const o of cases.slice(0, 4)) {
      const ps = o.passes.slice(0, 5).map(unpack);
      const [best] = solveSet(ps);
      expect(best).toBeDefined();
      expect(best.rms).toBeLessThan(0.05);
      expect(Math.abs(best.el[0] - o.el[0])).toBeLessThan(2);
      expect(Math.abs(best.el[1] - o.el[1]) / DEG).toBeLessThan(0.05);
      expect(planeGap(ps[0], ps[1])).toBeLessThan(1);
    }
  });

  it("builds an admissible region around the circular solution", () => {
    const p = unpack(cases[0].passes[0]);
    const h = hypotheses(p);
    expect(h.length).toBeGreaterThan(20);
    expect(h.every((x) => x.el[0] > RE)).toBe(true);
  });

  it("finds the observed pass again when predicting", () => {
    const o = cases[0];
    const p = o.passes[1];
    const site = { id: "x", ...SITES[p.st] };
    const tref = (o as unknown as { tref: number }).tref;
    const found = predictPasses(o.el, tref, site, p.t0 - 1800, 1, 5);
    expect(found.some((f) => f.start <= p.t0 + 30 && f.end >= p.t0 - 30)).toBe(true);
  });
});

suite("formats", () => {
  it("round-trips pasted observations", () => {
    const o = cases[0];
    const M = precession(o.passes[0].t0);
    const text = o.passes.slice(0, 3).flatMap((p) => p.ts.map((t, i) => `${new Date((p.t0 + t) * 1000).toISOString()}, ${vecToRadec(applyT(M, p.us[i])).join(", ")}`)).join("\n");
    const { obs, skipped } = parseObservations(text + "\nnonsense");
    expect(skipped).toBe(1);
    const g = groupPasses(obs);
    expect(g.length).toBe(3);
    const f = summarize(g[0].map((x) => x.t), g[0].map((x) => x.u));
    expect(angleDeg(f.du, o.passes[0].du)).toBeLessThan(0.5);
  });

  it("parses an IOD line", () => {
    const o = parseIod("54235 22 151A     15 G 20261228163509158 66 25 0955765+753753 75 S");
    expect(o?.label).toBe("54235");
    expect(new Date(o!.t * 1000).toISOString()).toBe("2026-12-28T16:35:09.158Z");
  });

  it("writes TLEs that track the fitted orbit", () => {
    for (const o of cases.slice(0, 6)) {
      const tref = (o as unknown as { tref: number }).tref;
      const [, l1, l2] = toTle(o.el, tref, "X", 25544).split("\n");
      expect(l1).toHaveLength(69);
      expect(l2).toHaveLength(69);
      expect(Math.abs(Number(l2.slice(52, 63)) - 1440 / describe(o.el).periodMin)).toBeLessThan(0.05);
      const rec = twoline2satrec(l1, l2);
      for (const min of [0, 360, 720, 1440]) {
        const p = sgp4(rec, min)!.position as { x: number; y: number; z: number };
        expect(norm(sub([p.x, p.y, p.z], position(o.el, min * 60)))).toBeLessThan(5);
      }
    }
  });

  it("encodes large catalogue numbers in Alpha-5", () => {
    expect(satnum(5)).toBe("00005");
    expect(satnum(100404)).toBe("A0404");
    expect(satnum(null)).toBe("99999");
  });

  it("parses TDM segments", () => {
    const tdm = "META_START\n  COMMENT         = track 7\n  PARTICIPANT_1   = SATNOGS-OPTICAL-0015\n  PARTICIPANT_2   = 54235\nMETA_STOP\nDATA_START\n  ANGLE_1         = 2026-12-28T16:35:09.158795 148.94\n  ANGLE_2         = 2026-12-28T16:35:09.158795 75.62\nDATA_STOP";
    const [s] = parseTdm(tdm, new Set([54235]));
    expect(s).toMatchObject({ track: 7, st: 15, norad: 54235, ra: [148.94], dec: [75.62] });
  });
});

it("accounts for every unidentified pass", () => {
  const total = Object.values<number>(summary.fate).reduce((a, b) => a + b, 0);
  expect(total).toBe(summary.passes.unknown);
});
