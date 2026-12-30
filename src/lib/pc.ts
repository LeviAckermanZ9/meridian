/**
 * Chan's series for collision probability with isotropic covariance.
 *
 *   ξ = R² / 2σ²,  η = d² / 2σ²
 *   Pc = e^{-η} Σ_m (η^m / m!) (1 - e^{-ξ} Σ_{k=0}^{m} ξ^k / k!)
 */
export function chanPc(missKm: number, sigmaKm: number, radiusKm: number): number {
  if (!(sigmaKm > 0) || !(radiusKm > 0)) return missKm <= radiusKm ? 1 : 0;
  if (missKm <= radiusKm && sigmaKm < radiusKm * 0.02) return 1;

  const eta = (missKm * missKm) / (2 * sigmaKm * sigmaKm);
  const xi = (radiusKm * radiusKm) / (2 * sigmaKm * sigmaKm);
  const expNegXi = Math.exp(-Math.min(xi, 700));
  const terms = 24;
  let poisson = 0;
  let xiTerm = 1;
  let etaTerm = 1;
  let sum = 0;
  for (let m = 0; m < terms; m += 1) {
    poisson += xiTerm;
    const cumulative = Math.min(1, expNegXi * poisson);
    sum += etaTerm * (1 - cumulative);
    etaTerm *= eta / (m + 1);
    xiTerm *= xi / (m + 1);
    if (etaTerm < 1e-18 && m > 8) break;
  }
  const pc = Math.exp(-Math.min(eta, 700)) * sum;
  if (!Number.isFinite(pc)) return 0;
  return Math.min(1, Math.max(0, pc));
}

/** Assumed combined 1-sigma uncertainty. */
export function combinedSigmaKm(epochA: string, epochB: string, atMs: number): number {
  const hours = (epoch: string) =>
    Math.abs(atMs - Date.parse(epoch)) / 3_600_000;
  const one = (ageHours: number) => 0.15 + 0.04 * ageHours;
  return Math.min(8, Math.hypot(one(hours(epochA)), one(hours(epochB))));
}

export const HARD_BODY_KM = 0.02;
