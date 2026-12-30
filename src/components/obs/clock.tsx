"use client";

import dynamic from "next/dynamic";
import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fmtClock, fmtDay } from "./kit";

export const Globe = dynamic(() => import("./orbit-globe"), {
  ssr: false,
  loading: () => <div className="grid h-full place-items-center font-mono text-xs text-muted-foreground">Loading globe…</div>,
});

export class GlobeBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed)
      return <div className="grid h-full place-items-center p-6 text-center text-sm text-muted-foreground">The 3D globe needs WebGL, which this browser could not start. Everything else still works.</div>;
    return this.props.children;
  }
}

export function useClock(start: number, speed0 = 120, range?: [number, number], autoplay = true) {
  const clock = useRef(start);
  const [shown, setShown] = useState(start);
  const [playing, setPlaying] = useState(autoplay);
  const [speed, setSpeed] = useState(speed0);
  const lo = range?.[0], hi = range?.[1];
  useEffect(() => {
    if (!playing) return;
    let raf = 0, last = performance.now(), tick = 0;
    const f = (now: number) => {
      clock.current += (Math.min(100, now - last) / 1000) * speed;
      last = now;
      if (lo !== undefined && hi !== undefined && clock.current > hi) clock.current = lo;
      if (now - tick > 200) {
        tick = now;
        setShown(clock.current);
      }
      raf = requestAnimationFrame(f);
    };
    raf = requestAnimationFrame(f);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, lo, hi]);
  const seek = (t: number) => {
    clock.current = t;
    setShown(t);
  };
  return { clock, shown, playing, setPlaying, speed, setSpeed, seek };
}
export type Clock = ReturnType<typeof useClock>;

export function ClockBar({ c, speeds = [1, 30, 120, 600] }: { c: Clock; speeds?: number[] }) {
  return (
    <div className="pointer-events-auto flex items-center gap-1 rounded-lg border border-border bg-background/80 p-1 backdrop-blur">
      <Button size="icon-sm" variant="ghost" aria-label={c.playing ? "Pause" : "Play"} onClick={() => c.setPlaying(!c.playing)}>
        {c.playing ? <Pause /> : <Play />}
      </Button>
      <span className="px-1 font-mono text-xs whitespace-nowrap tabular-nums">
        {fmtDay(c.shown)} {fmtClock(c.shown)} <span className="text-muted-foreground">UTC</span>
      </span>
      <div className="flex">
        {speeds.map((s) => (
          <button key={s} type="button" aria-pressed={c.speed === s} onClick={() => c.setSpeed(s)}
            className={`rounded px-1.5 py-1 font-mono text-[11px] ${c.speed === s ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}>
            {s}×
          </button>
        ))}
      </div>
    </div>
  );
}
