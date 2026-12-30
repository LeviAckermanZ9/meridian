import type { Vec3 } from "./types";

export function vec(x: number, y: number, z: number): Vec3 {
  return { x, y, z };
}

export function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function scale(a: Vec3, k: number): Vec3 {
  return { x: a.x * k, y: a.y * k, z: a.z * k };
}

export function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function mag(a: Vec3): number {
  return Math.hypot(a.x, a.y, a.z);
}

export function unit(a: Vec3): Vec3 {
  const n = mag(a);
  if (n === 0) return { x: 0, y: 0, z: 0 };
  return scale(a, 1 / n);
}

/**
 * Straight-line time of closest approach.
 * `dt` is seconds after the instant when `relPos` and `relVel` were taken.
 */
export function linearClosest(
  relPos: Vec3,
  relVel: Vec3,
): { dtSec: number; missKm: number } {
  const vv = dot(relVel, relVel);
  const dt = vv < 1e-8 ? 0 : -dot(relPos, relVel) / vv;
  const miss = mag(add(relPos, scale(relVel, dt)));
  return { dtSec: dt, missKm: miss };
}
