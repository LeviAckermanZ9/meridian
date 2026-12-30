import * as satellite from "satellite.js";
import type { CatalogObject, Pass } from "./types";
import { propagateState, satrecFor } from "./propagate";
import type { Station } from "./stations";

export type ElevationSample = { tMs: number; elDeg: number; azDeg: number };

/** Turn a mask-crossing elevation series into passes. Exported for tests. */
export function arcsFromElevations(samples: ElevationSample[], maskDeg: number): Pass[] {
  const passes: Pass[] = [];
  let open: { aosMs: number; aosAz: number; maxEl: number; maxMs: number } | null = null;
  for (let i = 1; i < samples.length; i += 1) {
    const prev = samples[i - 1];
    const next = samples[i];
    const wasUp = prev.elDeg >= maskDeg;
    const isUp = next.elDeg >= maskDeg;
    if (!wasUp && isUp) {
      const span = next.elDeg - prev.elDeg || 1;
      const frac = (maskDeg - prev.elDeg) / span;
      open = {
        aosMs: prev.tMs + frac * (next.tMs - prev.tMs),
        aosAz: prev.azDeg + frac * wrapAz(next.azDeg - prev.azDeg),
        maxEl: next.elDeg,
        maxMs: next.tMs,
      };
    }
    if (open && next.elDeg > open.maxEl) {
      open.maxEl = next.elDeg;
      open.maxMs = next.tMs;
    }
    if (wasUp && !isUp && open) {
      const span = prev.elDeg - next.elDeg || 1;
      const frac = (prev.elDeg - maskDeg) / span;
      const losMs = prev.tMs + frac * (next.tMs - prev.tMs);
      passes.push({
        aosMs: open.aosMs,
        losMs,
        maxElMs: open.maxMs,
        maxElDeg: open.maxEl,
        aosAzDeg: (open.aosAz + 360) % 360,
        durationSec: (losMs - open.aosMs) / 1000,
      });
      open = null;
    }
  }
  return passes;
}

function wrapAz(delta: number): number {
  if (delta > 180) return delta - 360;
  if (delta < -180) return delta + 360;
  return delta;
}

export function predictPasses(
  object: CatalogObject,
  station: Station,
  start: Date,
  hours: number,
  maskDeg = 10,
): Pass[] {
  const stepSec = 20;
  const count = Math.round((hours * 3600) / stepSec);
  const observer = {
    longitude: satellite.degreesToRadians(station.lon),
    latitude: satellite.degreesToRadians(station.lat),
    height: station.altKm,
  };
  const satrec = satrecFor(object);
  const samples: ElevationSample[] = [];
  const startMs = start.getTime();
  for (let i = 0; i <= count; i += 1) {
    const date = new Date(startMs + i * stepSec * 1000);
    const pv = satellite.propagate(satrec, date);
    if (!pv || !pv.position || typeof pv.position === "boolean") continue;
    const gmst = satellite.gstime(date);
    const ecf = satellite.eciToEcf(pv.position, gmst);
    const look = satellite.ecfToLookAngles(observer, ecf);
    samples.push({
      tMs: date.getTime(),
      elDeg: satellite.radiansToDegrees(look.elevation),
      azDeg: satellite.radiansToDegrees(look.azimuth),
    });
  }
  const passes = arcsFromElevations(samples, maskDeg);
  return passes.map((pass) => refineMax(object, station, pass));
}

function refineMax(object: CatalogObject, station: Station, pass: Pass): Pass {
  let bestEl = pass.maxElDeg;
  let bestMs = pass.maxElMs;
  const step = 2_000;
  for (let t = pass.maxElMs - 20_000; t <= pass.maxElMs + 20_000; t += step) {
    const el = elevationDeg(object, station, new Date(t));
    if (el > bestEl) {
      bestEl = el;
      bestMs = t;
    }
  }
  return { ...pass, maxElDeg: bestEl, maxElMs: bestMs };
}

export function elevationDeg(object: CatalogObject, station: Station, date: Date): number {
  const state = propagateState(object, date);
  if (!state) return -90;
  const gmst = satellite.gstime(date);
  const ecf = satellite.eciToEcf(state.position, gmst);
  const look = satellite.ecfToLookAngles(
    {
      longitude: satellite.degreesToRadians(station.lon),
      latitude: satellite.degreesToRadians(station.lat),
      height: station.altKm,
    },
    ecf,
  );
  return satellite.radiansToDegrees(look.elevation);
}
