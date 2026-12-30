import { describe, expect, it } from "vitest";
import { CATALOG, objectById } from "./catalog";
import { chanPc } from "./pc";
import { arcsFromElevations } from "./passes";
import { predictPasses } from "./passes";
import { classify, periodMinutes, propagateState, shellAltitudeKm } from "./propagate";
import { ricFrame } from "./ric";
import { screenCatalog } from "./screen";
import { STATIONS } from "./stations";
import { subsolar } from "./sun";
import { linearClosest, vec } from "./vec";

describe("elements", () => {
  it("puts the station in low orbit and a NavIC satellite on a one-day orbit", () => {
    const iss = objectById(25544)!;
    expect(classify(iss.omm)).toBe("LEO");
    expect(periodMinutes(iss.omm.MEAN_MOTION)).toBeGreaterThan(88);
    expect(periodMinutes(iss.omm.MEAN_MOTION)).toBeLessThan(96);
    const navic = CATALOG.objects.find((object) => object.name.startsWith("IRNSS-1B"));
    expect(navic?.regime).toBe("GEO");
    expect(shellAltitudeKm(iss.omm.MEAN_MOTION)).toBeGreaterThan(350);
    expect(shellAltitudeKm(iss.omm.MEAN_MOTION)).toBeLessThan(500);
  });

  it("propagates the ISS near its element epoch to a few hundred kilometres up", () => {
    const iss = objectById(25544)!;
    const state = propagateState(iss, new Date(iss.omm.EPOCH));
    expect(state).not.toBeNull();
    expect(state!.geodetic.altKm).toBeGreaterThan(390);
    expect(state!.geodetic.altKm).toBeLessThan(460);
    expect(Math.abs(state!.geodetic.lat)).toBeLessThan(52);
  });
});

describe("closest approach geometry", () => {
  it("finds a straight-line miss", () => {
    const headOn = linearClosest(vec(0, 10, 0), vec(0, -2, 0));
    expect(headOn.dtSec).toBeCloseTo(5);
    expect(headOn.missKm).toBeCloseTo(0);
    const offset = linearClosest(vec(3, 10, 0), vec(0, -2, 0));
    expect(offset.missKm).toBeCloseTo(3);
  });

  it("keeps a radial offset in the radial channel", () => {
    const frame = ricFrame(vec(7000, 0, 0), vec(0, 7.5, 0), vec(7010, 4, -2));
    expect(frame.radial).toBeCloseTo(10, 5);
    expect(frame.inTrack).toBeCloseTo(4, 5);
    expect(frame.crossTrack).toBeCloseTo(-2, 5);
  });

  it("drops a duplicated element set and still returns real approaches", async () => {
    const iss = objectById(25544)!;
    const clone = { ...iss, noradId: 1, name: "ISS copy", omm: { ...iss.omm, NORAD_CAT_ID: 1 } };
    const result = await screenCatalog([iss, clone, ...CATALOG.objects.slice(0, 12)], new Date(), 6, {
      coarseSec: 120,
      limit: 8,
    });
    expect(
      result.approaches.some(
        (approach) =>
          (approach.primaryId === 1 && approach.secondaryId === 25544) ||
          (approach.primaryId === 25544 && approach.secondaryId === 1),
      ),
    ).toBe(false);
    for (const approach of result.approaches) {
      expect(Number.isFinite(approach.missKm)).toBe(true);
      expect(approach.missKm).toBeGreaterThan(0);
      expect(approach.pc).toBeGreaterThanOrEqual(0);
      expect(approach.pc).toBeLessThanOrEqual(1);
    }
  });
});

describe("probability and passes", () => {
  it("gives a near miss a larger probability than a distant one", () => {
    const close = chanPc(0.05, 0.4, 0.02);
    const far = chanPc(5, 0.4, 0.02);
    const inside = chanPc(0, 1, 3);
    expect(close).toBeGreaterThan(far);
    expect(far).toBeLessThan(1e-6);
    expect(inside).toBeGreaterThan(0.9);
  });

  it("cuts one arc out of a rise and set", () => {
    const samples = [-20, -5, 15, 40, 18, -4, -20].map((elDeg, index) => ({
      tMs: index * 60_000,
      elDeg,
      azDeg: 90 + index,
    }));
    const passes = arcsFromElevations(samples, 10);
    expect(passes).toHaveLength(1);
    expect(passes[0].maxElDeg).toBe(40);
    expect(passes[0].aosMs).toBeGreaterThan(60_000);
    expect(passes[0].aosMs).toBeLessThan(120_000);
    expect(passes[0].durationSec).toBeGreaterThan(60);
  });

  it("finds at least one ISS pass over India in a day", () => {
    const iss = objectById(25544)!;
    const passes = predictPasses(iss, STATIONS[0], new Date(iss.omm.EPOCH), 24, 5);
    expect(passes.length).toBeGreaterThan(0);
    expect(passes[0].maxElDeg).toBeGreaterThan(5);
    expect(passes[0].durationSec).toBeGreaterThan(60);
    expect(passes[0].durationSec).toBeLessThan(900);
  });
});

describe("full desk screen", () => {
  it("ranks a day of geometry without inventing a collision", async () => {
    const started = Date.now();
    const result = await screenCatalog(CATALOG.objects, new Date("2026-12-09T06:00:00Z"), 24, {
      coarseSec: 60,
      limit: 12,
    });
    expect(result.failedObjects).toEqual([]);
    expect(Date.now() - started).toBeLessThan(8_000);
    expect(result.approaches.length).toBeGreaterThan(0);
    expect(result.approaches[0].missKm).toBeLessThan(80);
    expect(result.approaches[0].missKm).toBeGreaterThan(0.05);
  });
});

describe("terminator", () => {
  it("puts the sun far south in December and far north in June", () => {
    expect(subsolar(new Date("2026-12-21T12:00:00Z")).lat).toBeLessThan(-20);
    expect(subsolar(new Date("2026-06-21T12:00:00Z")).lat).toBeGreaterThan(20);
  });
});
