import * as satellite from "satellite.js";

function wrap360(value: number): number {
  return ((value % 360) + 360) % 360;
}

/** Approximate subsolar point. */
export function subsolar(date: Date): { lat: number; lon: number } {
  const rad = Math.PI / 180;
  const jd = date.getTime() / 86_400_000 + 2_440_587.5;
  const n = jd - 2_451_545.0;
  const g = wrap360(357.528 + 0.9856003 * n) * rad;
  const lambda = wrap360(280.46 + 0.9856474 * n + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
  const eps = (23.439 - 0.0000004 * n) * rad;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const gmst = satellite.gstime(date);
  let lon = ((ra - gmst) * 180) / Math.PI;
  lon = ((lon + 540) % 360) - 180;
  return { lat: (dec * 180) / Math.PI, lon };
}
