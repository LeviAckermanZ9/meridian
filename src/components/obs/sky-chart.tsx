"use client";

import { useEffect, useMemo, useRef } from "react";
import { useData } from "@/lib/orbit/data";
import { DEG, add, apply, cross, dot, observer, position, precession, radecToVec, sub, unit, vecToRadec, type Elements, type Vec } from "@/lib/orbit/model";
import type { Pass } from "@/lib/orbit/solve";

export type Overlay = { el: Elements; tref: number; color: string; label: string; dashed?: boolean };

/** Gnomonic chart of one pass against the real star field. */
export function SkyChart({ pass, overlays = [], fov = 14, height = 260 }: { pass: Pass; overlays?: Overlay[]; fov?: number; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { data: sky } = useData("sky");
  const field = useMemo(() => {
    if (!sky) return null;
    const M = precession(pass.t0);
    const stars: { v: Vec; m: number; bv: number }[] = [];
    for (let i = 0; i < sky.stars.length; i += 4) stars.push({ v: apply(M, radecToVec(sky.stars[i], sky.stars[i + 1])), m: sky.stars[i + 2], bv: sky.stars[i + 3] });
    const lines = sky.lines.map((l) => {
      const out: Vec[] = [];
      for (let i = 0; i < l.length; i += 2) out.push(apply(M, radecToVec(l[i], l[i + 1])));
      return out;
    });
    return { stars, lines, names: sky.names };
  }, [sky, pass.t0]);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const draw = () => {
      const w = cv.clientWidth, h = cv.clientHeight, dpr = window.devicePixelRatio || 1;
      cv.width = w * dpr;
      cv.height = h * dpr;
      const g = cv.getContext("2d")!;
      g.scale(dpr, dpr);
      g.fillStyle = "#05080d";
      g.fillRect(0, 0, w, h);
      const c = pass.u;
      const east = unit(cross([0, 0, 1], c));
      const north = cross(c, east);
      const k = Math.min(w, h) / 2 / Math.tan((fov / 2) * DEG);
      const P = (v: Vec): [number, number] | null => {
        const z = dot(v, c);
        if (z < 0.3) return null;
        return [w / 2 - (dot(v, east) / z) * k, h / 2 - (dot(v, north) / z) * k];
      };
      const line = (vs: Vec[]) => {
        g.beginPath();
        let on = false;
        for (const v of vs) {
          const p = P(v);
          if (!p) { on = false; continue; }
          if (on) g.lineTo(p[0], p[1]);
          else g.moveTo(p[0], p[1]);
          on = true;
        }
        g.stroke();
      };
      const [ra0, dec0] = vecToRadec(c);
      const step = fov > 20 ? 10 : fov > 6 ? 5 : fov > 2 ? 1 : 0.5;
      g.strokeStyle = "rgba(140,170,210,.09)";
      g.lineWidth = 1;
      for (let d = Math.ceil((dec0 - 40) / step) * step; d <= dec0 + 40; d += step) {
        if (Math.abs(d) > 89) continue;
        line(Array.from({ length: 181 }, (_, i) => radecToVec(ra0 - 90 + i, d)));
      }
      const rs = step * (Math.abs(dec0) > 60 ? 3 : 1);
      for (let r = Math.ceil((ra0 - 90) / rs) * rs; r <= ra0 + 90; r += rs) line(Array.from({ length: 81 }, (_, i) => radecToVec(r, Math.max(-89.5, Math.min(89.5, dec0 - 40 + i)))));
      if (field) {
        g.strokeStyle = "rgba(120,160,230,.22)";
        field.lines.forEach(line);
        for (const s of field.stars) {
          const p = P(s.v);
          if (!p || p[0] < -5 || p[1] < -5 || p[0] > w + 5 || p[1] > h + 5) continue;
          const r = Math.max(0.5, (6.2 - s.m) * 0.55);
          g.fillStyle = s.bv > 1 ? "#ffd9b0" : s.bv < 0.2 ? "#cfe0ff" : "#f4f1ea";
          g.globalAlpha = Math.min(1, 0.35 + (6 - s.m) * 0.2);
          g.beginPath();
          g.arc(p[0], p[1], r, 0, 7);
          g.fill();
        }
        g.globalAlpha = 1;
        g.font = "10px ui-monospace, monospace";
        g.fillStyle = "rgba(170,190,215,.7)";
        for (const [i, name] of field.names) {
          const p = P(field.stars[i].v);
          if (p) g.fillText(name, p[0] + 6, p[1] + 3);
        }
      }
      const t1 = pass.ts[0], t2 = pass.ts[pass.ts.length - 1];
      const pad = Math.max(10, (fov / 2) * DEG / pass.rate);
      for (const o of overlays) {
        const vs: Vec[] = [];
        for (let i = 0; i <= 80; i++) {
          const t = t1 - pad + ((t2 - t1 + 2 * pad) * i) / 80;
          vs.push(unit(sub(position(o.el, t - o.tref), observer(pass.ecef, t).r)));
        }
        g.strokeStyle = o.color;
        g.lineWidth = 1.5;
        g.setLineDash(o.dashed ? [5, 4] : []);
        line(vs);
        g.setLineDash([]);
        const m = P(unit(sub(position(o.el, pass.t0 - o.tref), pass.R)));
        if (m) {
          g.beginPath();
          g.arc(m[0], m[1], 7, 0, 7);
          g.stroke();
        }
      }
      g.fillStyle = "#ffffff";
      for (const v of pass.us) {
        const p = P(v);
        if (p) {
          g.beginPath();
          g.arc(p[0], p[1], 2.6, 0, 7);
          g.fill();
        }
      }
      const a = P(pass.us[pass.us.length - 1]);
      const b = P(unit(add(pass.us[pass.us.length - 1], pass.d.map((x) => x * 0.01) as Vec)));
      if (a && b) {
        const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
        g.save();
        g.translate(a[0], a[1]);
        g.rotate(ang);
        g.strokeStyle = "#fff";
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(6, -5); g.lineTo(12, 0); g.lineTo(6, 5);
        g.stroke();
        g.restore();
      }
      g.font = "10px ui-monospace, monospace";
      g.fillStyle = "rgba(170,190,215,.8)";
      g.fillText(`RA ${(ra0 / 15).toFixed(2)}h  Dec ${dec0 >= 0 ? "+" : ""}${dec0.toFixed(1)}°  ·  ${fov}° field`, 10, h - 10);
      overlays.forEach((o, i) => {
        g.fillStyle = o.color;
        g.fillRect(10, 12 + i * 15, 12, 2);
        g.fillText(o.label, 28, 16 + i * 15);
      });
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(cv);
    return () => ro.disconnect();
  }, [pass, overlays, fov, field]);

  return <canvas ref={ref} className="block w-full rounded-lg border border-border" style={{ height }} role="img" aria-label="Sky chart of the observed pass against the stars" />;
}

export function PolarSky({ points, path, size = 160 }: { points?: [number, number][]; path?: { az: number; el: number; lit: boolean }[]; size?: number }) {
  const r = size / 2 - 14;
  const P = (az: number, el: number) => {
    const d = ((90 - el) / 90) * r;
    return [size / 2 + d * Math.sin(az * DEG), size / 2 - d * Math.cos(az * DEG)];
  };
  return (
    <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} className="shrink-0" role="img" aria-label="All-sky plot">
      {[0, 30, 60].map((e) => <circle key={e} cx={size / 2} cy={size / 2} r={((90 - e) / 90) * r} fill={e === 0 ? "#070b11" : "none"} stroke="#243140" />)}
      {["N", "E", "S", "W"].map((l, i) => {
        const [x, y] = P(i * 90, -12);
        return <text key={l} x={x} y={y + 3} fontSize="9" fill="#93a4b8" textAnchor="middle" fontFamily="monospace">{l}</text>;
      })}
      {points?.map(([az, el], i) => {
        const [x, y] = P(az, el);
        return <circle key={i} cx={x} cy={y} r={1.6} fill="#6fdccf" opacity={0.55} />;
      })}
      {path?.slice(1).map((p, i) => {
        const [x1, y1] = P(path[i].az, path[i].el), [x2, y2] = P(p.az, p.el);
        return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={p.lit ? "#f0b45a" : "#5d6b7d"} strokeWidth={2.5} strokeLinecap="round" />;
      })}
      {path && <circle cx={P(path[0].az, path[0].el)[0]} cy={P(path[0].az, path[0].el)[1]} r={3.5} fill="#fff" />}
    </svg>
  );
}
