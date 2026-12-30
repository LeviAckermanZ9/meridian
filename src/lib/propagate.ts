import * as satellite from "satellite.js";
import type { CatalogObject, Geodetic, Omm, Regime, State, Vec3 } from "./types";

const MU = 398_600.4418;
const EARTH_KM = 6378.137;

const satrecs = new Map<number, satellite.SatRec>();

export function periodMinutes(meanMotionRevPerDay: number): number {
  return 1440 / meanMotionRevPerDay;
}

export function semiMajorKm(meanMotionRevPerDay: number): number {
  const n = (meanMotionRevPerDay * 2 * Math.PI) / 86_400;
  return Math.cbrt(MU / (n * n));
}

export function shellAltitudeKm(meanMotionRevPerDay: number): number {
  return semiMajorKm(meanMotionRevPerDay) - EARTH_KM;
}

export function classify(omm: Pick<Omm, "MEAN_MOTION" | "ECCENTRICITY">): Regime {
  if (omm.ECCENTRICITY > 0.25) return "HEO";
  const period = periodMinutes(omm.MEAN_MOTION);
  if (period < 128) return "LEO";
  if (period < 800) return "MEO";
  if (period < 1700) return "GEO";
  return "HEO";
}

export function satrecFor(object: CatalogObject): satellite.SatRec {
  const cached = satrecs.get(object.noradId);
  if (cached) return cached;
  const satrec = satellite.json2satrec(object.omm as unknown as Parameters<typeof satellite.json2satrec>[0]);
  satrecs.set(object.noradId, satrec);
  return satrec;
}

function asVec(value: satellite.EciVec3<number> | boolean | undefined): Vec3 | null {
  if (!value || typeof value === "boolean") return null;
  if (!Number.isFinite(value.x) || !Number.isFinite(value.y) || !Number.isFinite(value.z)) {
    return null;
  }
  return { x: value.x, y: value.y, z: value.z };
}

export function geodeticOf(position: Vec3, date: Date): Geodetic {
  const gmst = satellite.gstime(date);
  const geo = satellite.eciToGeodetic(position, gmst);
  return {
    lat: satellite.degreesLat(geo.latitude),
    lon: satellite.degreesLong(geo.longitude),
    altKm: geo.height,
  };
}

export function propagateState(object: CatalogObject, date: Date): State | null {
  const pv = satellite.propagate(satrecFor(object), date);
  if (!pv) return null;
  const position = asVec(pv.position);
  const velocity = asVec(pv.velocity);
  if (!position || !velocity) return null;
  return {
    position,
    velocity,
    geodetic: geodeticOf(position, date),
    speedKms: Math.hypot(velocity.x, velocity.y, velocity.z),
  };
}

export type TrackSample = {
  noradId: number;
  count: number;
  stepMs: number;
  startMs: number;
  px: Float64Array;
  py: Float64Array;
  pz: Float64Array;
  vx: Float64Array;
  vy: Float64Array;
  vz: Float64Array;
};

export function sampleTrack(
  object: CatalogObject,
  start: Date,
  stepSec: number,
  count: number,
): TrackSample | null {
  const satrec = satrecFor(object);
  const px = new Float64Array(count);
  const py = new Float64Array(count);
  const pz = new Float64Array(count);
  const vx = new Float64Array(count);
  const vy = new Float64Array(count);
  const vz = new Float64Array(count);
  const startMs = start.getTime();
  const stepMs = stepSec * 1000;
  for (let i = 0; i < count; i += 1) {
    const pv = satellite.propagate(satrec, new Date(startMs + i * stepMs));
    const position = pv && asVec(pv.position);
    const velocity = pv && asVec(pv.velocity);
    if (!position || !velocity) return null;
    px[i] = position.x;
    py[i] = position.y;
    pz[i] = position.z;
    vx[i] = velocity.x;
    vy[i] = velocity.y;
    vz[i] = velocity.z;
  }
  return { noradId: object.noradId, count, stepMs, startMs, px, py, pz, vx, vy, vz };
}
