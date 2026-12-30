import type { Vec3 } from "./types";
import { cross, dot, sub, unit } from "./vec";

export type Ric = { radial: number; inTrack: number; crossTrack: number };

/** Secondary minus primary, in the primary's radial / in-track / cross-track frame. */
export function ricFrame(primaryPos: Vec3, primaryVel: Vec3, secondaryPos: Vec3): Ric {
  const radialHat = unit(primaryPos);
  const crossHat = unit(cross(primaryPos, primaryVel));
  const inTrackHat = unit(cross(crossHat, radialHat));
  const rel = sub(secondaryPos, primaryPos);
  return {
    radial: dot(rel, radialHat),
    inTrack: dot(rel, inTrackHat),
    crossTrack: dot(rel, crossHat),
  };
}
