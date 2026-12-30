import type { Approach, CatalogObject, Severity } from "./types";
import { chanPc, combinedSigmaKm, HARD_BODY_KM } from "./pc";
import { sampleTrack, shellAltitudeKm, type TrackSample } from "./propagate";
import { propagateState } from "./propagate";
import { ricFrame } from "./ric";
import { linearClosest, mag, sub } from "./vec";

const GROUP_RANK: Record<CatalogObject["group"], number> = {
  station: 0,
  isro: 1,
  science: 2,
  earth: 3,
  weather: 4,
  gnss: 5,
  constellation: 6,
  debris: 7,
};

export function pairId(a: number, b: number): string {
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}

export function severityFor(missKm: number): Severity {
  if (missKm < 5) return "critical";
  if (missKm < 20) return "caution";
  return "watch";
}

export function shellsCanMeet(a: CatalogObject, b: CatalogObject): boolean {
  if (a.omm.ECCENTRICITY > 0.2 || b.omm.ECCENTRICITY > 0.2) return true;
  const gap = Math.abs(shellAltitudeKm(a.omm.MEAN_MOTION) - shellAltitudeKm(b.omm.MEAN_MOTION));
  return gap < 800;
}

function choosePrimary(a: CatalogObject, b: CatalogObject): [CatalogObject, CatalogObject] {
  const rankA = GROUP_RANK[a.group];
  const rankB = GROUP_RANK[b.group];
  if (rankA !== rankB) return rankA < rankB ? [a, b] : [b, a];
  return a.noradId < b.noradId ? [a, b] : [b, a];
}

type Candidate = { i: number; j: number; missKm: number; tcaMs: number; relSpeed: number };

function scanPair(a: TrackSample, b: TrackSample, stepSec: number): Candidate | null {
  const half = stepSec / 2;
  let best = Infinity;
  let bestT = a.startMs;
  let bestSpeed = 0;
  let farthest = 0;
  for (let k = 0; k < a.count; k += 1) {
    const rx = b.px[k] - a.px[k];
    const ry = b.py[k] - a.py[k];
    const rz = b.pz[k] - a.pz[k];
    const vx = b.vx[k] - a.vx[k];
    const vy = b.vy[k] - a.vy[k];
    const vz = b.vz[k] - a.vz[k];
    const point = Math.hypot(rx, ry, rz);
    if (point > farthest) farthest = point;
    const { dtSec, missKm } = linearClosest(
      { x: rx, y: ry, z: rz },
      { x: vx, y: vy, z: vz },
    );
    if (dtSec < -half || dtSec > half) continue;
    if (missKm < best) {
      best = missKm;
      bestT = a.startMs + k * a.stepMs + dtSec * 1000;
      bestSpeed = Math.hypot(vx, vy, vz);
    }
  }
  if (!Number.isFinite(best)) return null;
  // Identical element sets (a docked vehicle copied by mistake) stay a few
  // kilometres apart for the whole window. A real flyby recedes.
  if (farthest < 8 && best < 2) return null;
  return { i: 0, j: 0, missKm: best, tcaMs: bestT, relSpeed: bestSpeed };
}

function finishApproach(
  primary: CatalogObject,
  secondary: CatalogObject,
  tcaMs: number,
  fallbackMiss: number,
  fallbackSpeed: number,
): Approach {
  const tca = new Date(tcaMs);
  const a = propagateState(primary, tca);
  const b = propagateState(secondary, tca);
  let missKm = fallbackMiss;
  let relSpeed = fallbackSpeed;
  let radial = 0;
  let inTrack = 0;
  let crossTrack = 0;
  if (a && b) {
    const relPos = sub(b.position, a.position);
    const relVel = sub(b.velocity, a.velocity);
    const linear = linearClosest(relPos, relVel);
    // One more step, at the linearly corrected instant, absorbs the last
    // bit of curvature. Clamp so a bad velocity cannot walk off the window.
    const correctedMs = tcaMs + Math.max(-2_000, Math.min(2_000, linear.dtSec * 1000));
    const a2 = propagateState(primary, new Date(correctedMs));
    const b2 = propagateState(secondary, new Date(correctedMs));
    if (a2 && b2) {
      const rel = sub(b2.position, a2.position);
      missKm = mag(rel);
      relSpeed = mag(sub(b2.velocity, a2.velocity));
      const frame = ricFrame(a2.position, a2.velocity, b2.position);
      radial = frame.radial;
      inTrack = frame.inTrack;
      crossTrack = frame.crossTrack;
      tcaMs = correctedMs;
    }
  }
  const sigmaKm = combinedSigmaKm(primary.omm.EPOCH, secondary.omm.EPOCH, tcaMs);
  return {
    id: pairId(primary.noradId, secondary.noradId),
    primaryId: primary.noradId,
    secondaryId: secondary.noradId,
    tcaMs,
    missKm,
    relSpeedKms: relSpeed,
    radialKm: radial,
    inTrackKm: inTrack,
    crossTrackKm: crossTrack,
    pc: chanPc(missKm, sigmaKm, HARD_BODY_KM),
    sigmaKm,
    severity: severityFor(missKm),
  };
}

export type ScreenResult = {
  approaches: Approach[];
  screenedPairs: number;
  skippedPairs: number;
  failedObjects: number[];
};

export async function screenCatalog(
  objects: CatalogObject[],
  start: Date,
  hours: number,
  options?: {
    coarseSec?: number;
    limit?: number;
    signal?: AbortSignal;
    onProgress?: (fraction: number) => void;
  },
): Promise<ScreenResult> {
  const coarseSec = options?.coarseSec ?? 60;
  const limit = options?.limit ?? 12;
  const count = Math.round((hours * 3600) / coarseSec) + 1;
  const samples: TrackSample[] = [];
  const failed: number[] = [];
  for (let i = 0; i < objects.length; i += 1) {
    if (options?.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const sample = sampleTrack(objects[i], start, coarseSec, count);
    if (!sample) failed.push(objects[i].noradId);
    else samples.push(sample);
    if (i % 3 === 2) {
      options?.onProgress?.(0.7 * ((i + 1) / objects.length));
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  const byId = new Map(objects.map((object) => [object.noradId, object]));
  const candidates: Candidate[] = [];
  let screened = 0;
  let skipped = 0;
  for (let i = 0; i < samples.length; i += 1) {
    for (let j = i + 1; j < samples.length; j += 1) {
      const left = byId.get(samples[i].noradId);
      const right = byId.get(samples[j].noradId);
      if (!left || !right) continue;
      if (!shellsCanMeet(left, right)) {
        skipped += 1;
        continue;
      }
      screened += 1;
      const hit = scanPair(samples[i], samples[j], coarseSec);
      if (!hit) continue;
      candidates.push({ ...hit, i, j });
    }
    if (i % 4 === 3) {
      options?.onProgress?.(0.7 + 0.25 * (i / samples.length));
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  candidates.sort((a, b) => a.missKm - b.missKm);
  const chosen = candidates.slice(0, Math.max(limit, 40));
  const approaches = chosen.map((candidate) => {
    const left = byId.get(samples[candidate.i].noradId)!;
    const right = byId.get(samples[candidate.j].noradId)!;
    const [primary, secondary] = choosePrimary(left, right);
    return finishApproach(
      primary,
      secondary,
      candidate.tcaMs,
      candidate.missKm,
      candidate.relSpeed,
    );
  });
  approaches.sort((a, b) => a.missKm - b.missKm);
  options?.onProgress?.(1);
  return {
    approaches: approaches.slice(0, limit),
    screenedPairs: screened,
    skippedPairs: skipped,
    failedObjects: failed,
  };
}

export type TrackPoint = {
  offsetSec: number;
  radialKm: number;
  inTrackKm: number;
  crossTrackKm: number;
  missKm: number;
};

/** Relative motion of the secondary around the primary, for the encounter plot. */
export function encounterTrack(
  primary: CatalogObject,
  secondary: CatalogObject,
  tcaMs: number,
  halfMinutes = 8,
  stepSec = 10,
): TrackPoint[] {
  const points: TrackPoint[] = [];
  const halfMs = halfMinutes * 60 * 1000;
  for (let t = tcaMs - halfMs; t <= tcaMs + halfMs; t += stepSec * 1000) {
    const a = propagateState(primary, new Date(t));
    const b = propagateState(secondary, new Date(t));
    if (!a || !b) continue;
    const frame = ricFrame(a.position, a.velocity, b.position);
    points.push({
      offsetSec: (t - tcaMs) / 1000,
      radialKm: frame.radial,
      inTrackKm: frame.inTrack,
      crossTrackKm: frame.crossTrack,
      missKm: Math.hypot(frame.radial, frame.inTrack, frame.crossTrack),
    });
  }
  return points;
}
