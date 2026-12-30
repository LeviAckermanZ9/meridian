import type { Regime } from "./types";

/**
 * Y-up globe. Longitude 0 sits on the texture the way three.js maps an
 * equirectangular image onto SphereGeometry: the seam is shifted by 180°.
 */
export function geoToVec(latDeg: number, lonDeg: number, radius: number): [number, number, number] {
  const phi = ((90 - latDeg) * Math.PI) / 180;
  const theta = ((lonDeg + 180) * Math.PI) / 180;
  const sinPhi = Math.sin(phi);
  return [
    -(radius * sinPhi * Math.cos(theta)),
    radius * Math.cos(phi),
    radius * sinPhi * Math.sin(theta),
  ];
}

/** Exaggerated LEO altitude; MEO and GEO use fixed radii. */
export function visualRadius(altKm: number, regime: Regime): number {
  if (regime === "GEO" || altKm > 20_000) return 1.78;
  if (regime === "MEO" || altKm > 1_800) return 1.46;
  if (regime === "HEO") return 1.92;
  return Math.min(1.62, 1 + (Math.max(0, altKm) / 6371) * 6.5);
}
