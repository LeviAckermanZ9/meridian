"use client";

import { useEffect, useRef, useState } from "react";
import type { Bin } from "@/lib/orbit/data";
import { km } from "./kit";

export type Pt = { x: number; y: number; c: string; i?: number };

/** Canvas scatter plot with optional log y axis and nearest-point hover. */
export function Scatter({ pts, x, y, logY, xLabel, yLabel, height = 320, onHover, r = 1.6, alpha = 0.6, bands }: {
  pts: Pt[]; x: [number, number]; y: [number, number]; logY?: boolean; xLabel: string; yLabel: string; height?: number;
  onHover?: (i: number | null) => void; r?: number; alpha?: number; bands?: Bin[];
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const proj = useRef<Float32Array>(new Float32Array());
  const [mark, setMark] = useState<[number, number] | null>(null);
  useEffect(() => {
    const cv = ref.current!;
    const draw = () => {
      const w = cv.clientWidth, h = cv.clientHeight, dpr = window.devicePixelRatio || 1;
      cv.width = w * dpr; cv.height = h * dpr;
      const g = cv.getContext("2d")!;
      g.scale(dpr, dpr);
      const L = 48, B = 34, T = 10, R = 12;
      const f = (v: number) => (logY ? Math.log10(Math.max(v, y[0])) : v);
      const X = (v: number) => L + ((v - x[0]) / (x[1] - x[0])) * (w - L - R);
      const Y = (v: number) => h - B - ((f(v) - f(y[0])) / (f(y[1]) - f(y[0]))) * (h - B - T);
      g.font = "10px ui-monospace, monospace";
      g.lineWidth = 1;
      const ticks = (a: number, b: number, n: number) => {
        const raw = (b - a) / n, mag = 10 ** Math.floor(Math.log10(raw)), st = [1, 2, 5, 10].map((m) => m * mag).find((m) => m >= raw)!;
        const o: number[] = [];
        for (let v = Math.ceil(a / st) * st; v <= b + 1e-9; v += st) o.push(+v.toFixed(6));
        return o;
      };
      const yt = logY ? [0.01, 0.1, 1, 10, 100, 1000, 10000].filter((v) => v >= y[0] && v <= y[1]) : ticks(y[0], y[1], 5);
      g.textAlign = "right";
      for (const v of yt) {
        g.strokeStyle = "rgba(140,170,210,.1)"; g.beginPath(); g.moveTo(L, Y(v)); g.lineTo(w - R, Y(v)); g.stroke();
        g.fillStyle = "#93a4b8"; g.fillText(String(v), L - 6, Y(v) + 3);
      }
      g.textAlign = "center";
      for (const v of ticks(x[0], x[1], Math.max(3, Math.floor(w / 90)))) {
        g.strokeStyle = "rgba(140,170,210,.07)"; g.beginPath(); g.moveTo(X(v), T); g.lineTo(X(v), h - B); g.stroke();
        g.fillText(String(v), X(v), h - B + 14);
      }
      g.fillText(xLabel, (w + L) / 2, h - 4);
      g.save(); g.translate(11, (h - B) / 2); g.rotate(-Math.PI / 2); g.fillText(yLabel, 0, 0); g.restore();
      g.save(); g.beginPath(); g.rect(L, T, w - L - R, h - B - T); g.clip();
      const P = new Float32Array(pts.length * 2);
      g.globalAlpha = alpha;
      pts.forEach((p, i) => {
        const px = X(p.x), py = Y(p.y);
        P[2 * i] = px; P[2 * i + 1] = py;
        g.fillStyle = p.c;
        g.fillRect(px - r, py - r, 2 * r, 2 * r);
      });
      proj.current = P;
      g.globalAlpha = 1;
      if (bands?.length) {
        const mid = (b: Bin) => X((Math.max(b.lo, x[0]) + Math.min(b.hi, x[1])) / 2);
        for (const [k, dash] of [["p50", []], ["p90", [4, 4]]] as const) {
          g.strokeStyle = "#fff"; g.lineWidth = 1.6; g.setLineDash([...dash]); g.beginPath();
          bands.forEach((b, i) => (i ? g.lineTo(mid(b), Y(b[k])) : g.moveTo(mid(b), Y(b[k]))));
          g.stroke();
        }
      }
      g.restore();
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(cv);
    return () => ro.disconnect();
  }, [pts, x, y, logY, xLabel, yLabel, r, alpha, bands]);
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!onHover) return;
    const b = e.currentTarget.getBoundingClientRect(), mx = e.clientX - b.left, my = e.clientY - b.top;
    let best = -1, bd = 144;
    const P = proj.current;
    for (let i = 0; i < P.length / 2; i++) {
      const d = (P[2 * i] - mx) ** 2 + (P[2 * i + 1] - my) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    onHover(best < 0 ? null : pts[best]?.i ?? null);
    setMark(best < 0 ? null : [P[2 * best], P[2 * best + 1]]);
  };
  return (
    <div className="relative">
      <canvas ref={ref} className="block w-full" style={{ height }} onPointerMove={move} onPointerDown={move} onPointerLeave={() => { onHover?.(null); setMark(null); }} role="img" aria-label={`${yLabel} against ${xLabel}`} />
      {mark && <span className="pointer-events-none absolute size-3.5 -translate-1/2 rounded-full border-2 border-white" style={{ left: mark[0], top: mark[1] }} />}
    </div>
  );
}

export function Bars({ rows, max, fmt = km }: { rows: { label: string; v: number; note?: string; c?: string }[]; max?: number; fmt?: (v: number) => string }) {
  const m = max ?? Math.max(...rows.map((r) => r.v), 1e-9);
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[7.5rem_1fr_5rem] items-center gap-2 text-sm">
          <span className="truncate text-muted-foreground">{r.label}</span>
          <span className="h-2 rounded-full bg-muted"><span className="block h-full rounded-full" style={{ width: `${Math.max(1.5, (100 * r.v) / m)}%`, background: r.c ?? "#f0b45a" }} /></span>
          <span className="text-right font-mono text-xs">{fmt(r.v)}{r.note && <span className="block text-[10px] text-muted-foreground">{r.note}</span>}</span>
        </li>
      ))}
    </ul>
  );
}

export function NightBars({ data, height = 120 }: { data: [string, number, number][]; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  if (!data.length) return null;
  const t0 = Date.parse(data[0][0]), days = Math.round((Date.parse(data[data.length - 1][0]) - t0) / 864e5) + 1;
  const max = Math.max(...data.map((d) => d[1] + d[2]));
  const h = hover === null ? null : data[hover];
  return (
    <div>
      <div className="h-5 font-mono text-xs text-muted-foreground">{h ? `${h[0]} · ${h[1]} known · ${h[2]} unidentified` : "Hover a night"}</div>
      <svg viewBox={`0 0 ${days * 6} ${height}`} preserveAspectRatio="none" className="w-full" style={{ height }} onPointerLeave={() => setHover(null)} role="img" aria-label="Passes per night">
        {data.map((d, i) => {
          const x = Math.round((Date.parse(d[0]) - t0) / 864e5) * 6, a = (d[1] / max) * height, b = (d[2] / max) * height;
          return (
            <g key={d[0]} onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)}>
              <rect x={x} y={0} width={6} height={height} fill="transparent" />
              <rect x={x} y={height - a} width={4.5} height={a} fill="#4d6a8a" />
              <rect x={x} y={height - a - b} width={4.5} height={b} fill="#f0b45a" />
            </g>
          );
        })}
      </svg>
    </div>
  );
}
