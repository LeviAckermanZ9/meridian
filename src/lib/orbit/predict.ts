import { DEG, cross, dot, norm, observer, position, siteEcef, sub, sunVec, sunlit, unit, type Elements, type Vec } from "./model";

export type Site = { id: string; name: string; lat: number; lon: number; h?: number };

export function lookAngles(site: Site, r: Vec, t: number) {
  const o = observer(siteEcef(site.lat, site.lon, site.h ?? 0), t).r;
  const rel = sub(r, o);
  const range = norm(rel);
  const u = unit(rel);
  const up = unit(o);
  const east = unit(cross([0, 0, 1], up));
  const north = cross(up, east);
  return {
    el: Math.asin(Math.max(-1, Math.min(1, dot(u, up)))) / DEG,
    az: ((Math.atan2(dot(u, east), dot(u, north)) / DEG) + 360) % 360,
    range,
    u,
  };
}

export type PredictedPass = {
  start: number;
  peak: number;
  end: number;
  maxEl: number;
  azStart: number;
  azEnd: number;
  visible: boolean;
  path: { t: number; az: number; el: number; lit: boolean }[];
};

/** Passes above `mask` degrees in [from, from + hours]. */
export function predictPasses(el: Elements, tref: number, site: Site, from: number, hours = 48, mask = 15): PredictedPass[] {
  const ecef = siteEcef(site.lat, site.lon, site.h ?? 0);
  const elev = (t: number) => {
    const o = observer(ecef, t).r;
    return Math.asin(dot(unit(sub(position(el, t - tref), o)), unit(o))) / DEG;
  };
  const out: PredictedPass[] = [];
  const step = 40;
  let start: number | null = null;
  const edge = (a: number, b: number) => {
    const ina = elev(a) > mask;
    for (let k = 0; k < 10; k++) {
      const m = (a + b) / 2;
      if (elev(m) > mask === ina) a = m;
      else b = m;
    }
    return (a + b) / 2;
  };
  for (let t = from; t <= from + hours * 3600; t += step) {
    const up = elev(t) > mask;
    if (up && start === null) start = t === from ? t : edge(t - step, t);
    if (!up && start !== null) {
      const end = edge(t - step, t);
      const path = [];
      let peak = start;
      let maxEl = -90;
      let visible = false;
      for (let k = 0; k <= 24; k++) {
        const tt = start + ((end - start) * k) / 24;
        const r = position(el, tt - tref);
        const la = lookAngles(site, r, tt);
        const sun = sunVec(tt);
        const lit = sunlit(r, sun);
        const dark = dot(unit(observer(ecef, tt).r), sun) < Math.sin(-6 * DEG);
        if (lit && dark && la.el > 20) visible = true;
        if (la.el > maxEl) {
          maxEl = la.el;
          peak = tt;
        }
        path.push({ t: tt, az: la.az, el: la.el, lit });
      }
      out.push({ start, peak, end, maxEl, azStart: path[0].az, azEnd: path[24].az, visible, path });
      start = null;
    }
  }
  return out;
}

export const compass = (az: number) => ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(az / 45) % 8];
