import { useEffect, useRef } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import { formatMiss } from "@/lib/format";
import { SEVERITY_COLOR } from "@/lib/palette";
import type { SimClock } from "@/lib/sim-clock";
import type { Approach } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";

const SPEEDS = [1, 30, 180, 600, 1800];
const WINDOWS = [12, 24, 48];

type TimelineProps = {
  clock: React.RefObject<SimClock | null>;
  startMs: number | null;
  hours: number;
  approaches: Approach[];
  activeId: string | null;
  playing: boolean;
  speed: number;
  gateKm: number;
  onSeek: (ms: number) => void;
  onToggle: () => void;
  onSpeed: (speed: number) => void;
  onGate: (km: number) => void;
  onHours: (hours: number) => void;
  onLive: () => void;
  onSelect: (approach: Approach) => void;
};

export function Timeline({
  clock,
  startMs,
  hours,
  approaches,
  activeId,
  playing,
  speed,
  gateKm,
  onSeek,
  onToggle,
  onSpeed,
  onGate,
  onHours,
  onLive,
  onSelect,
}: TimelineProps) {
  const head = useRef<HTMLDivElement>(null);
  const endMs = startMs == null ? null : startMs + hours * 3_600_000;

  useEffect(() => {
    if (startMs == null || endMs == null) return;
    let frame = 0;
    const loop = () => {
      const node = head.current;
      const sim = clock.current?.simMs ?? startMs;
      if (node) {
        const fraction = (sim - startMs) / (endMs - startMs);
        node.style.left = `${Math.min(100, Math.max(0, fraction * 100))}%`;
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [clock, endMs, startMs]);

  function seekFromPointer(event: React.PointerEvent<HTMLDivElement>) {
    if (startMs == null || endMs == null) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const fraction = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    onSeek(startMs + fraction * (endMs - startMs));
  }

  return (
    <footer className="shrink-0 border-t border-border bg-background/95 px-3 py-2 sm:px-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="icon-sm"
          variant="outline"
          aria-label={playing ? "Pause the clock" : "Play the clock"}
          onClick={onToggle}
        >
          {playing ? <Pause /> : <Play />}
        </Button>
        <div className="flex gap-1">
          {SPEEDS.map((value) => (
            <Button
              key={value}
              type="button"
              size="xs"
              variant={value === speed ? "default" : "ghost"}
              onClick={() => onSpeed(value)}
            >
              {value}×
            </Button>
          ))}
        </div>
        <Button type="button" size="sm" variant="outline" onClick={onLive}>
          <RotateCcw />
          Reset
        </Button>
        <div className="ml-auto flex gap-1">
          {WINDOWS.map((value) => (
            <Button
              key={value}
              type="button"
              size="xs"
              variant={value === hours ? "secondary" : "ghost"}
              onClick={() => onHours(value)}
            >
              {value}h
            </Button>
          ))}
        </div>
      </div>

      <div
        className="relative mt-2 h-8 cursor-pointer"
        onPointerDown={seekFromPointer}
        role="slider"
        aria-label="Simulation time"
        aria-valuemin={startMs ?? 0}
        aria-valuemax={endMs ?? 0}
        aria-valuenow={clock.current?.simMs ?? startMs ?? 0}
        tabIndex={0}
        onKeyDown={(event) => {
          if (startMs == null || endMs == null) return;
          const step = ((endMs - startMs) / 40) * (event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0);
          if (step === 0) return;
          event.preventDefault();
          const sim = clock.current?.simMs ?? startMs;
          onSeek(Math.min(endMs, Math.max(startMs, sim + step)));
        }}
      >
        <div className="absolute top-1/2 right-0 left-0 h-px -translate-y-1/2 bg-border" />
        {startMs != null &&
          endMs != null &&
          approaches.map((approach) => {
            const fraction = (approach.tcaMs - startMs) / (endMs - startMs);
            if (fraction < 0 || fraction > 1) return null;
            return (
              <button
                key={approach.id}
                type="button"
                aria-label={`Approach at ${formatMiss(approach.missKm)} kilometres`}
                className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full"
                style={{
                  left: `${fraction * 100}%`,
                  background: approach.id === activeId ? "#f4f7fb" : SEVERITY_COLOR[approach.severity],
                }}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={() => onSelect(approach)}
              />
            );
          })}
        <div
          ref={head}
          className="pointer-events-none absolute top-1 h-6 w-px bg-primary"
          style={{ left: "0%" }}
        />
      </div>

      <div className="mt-1 flex items-center gap-3">
        <label className="flex min-w-0 flex-1 items-center gap-3" htmlFor="gate">
          <span className="shrink-0 font-mono text-[10px] tracking-wide text-muted-foreground uppercase">
            Gate {gateKm} km
          </span>
          <Slider
            id="gate"
            min={5}
            max={80}
            step={1}
            value={[gateKm]}
            onValueChange={(value) => {
              const next = Array.isArray(value) ? value[0] : value;
              onGate(next);
            }}
            aria-label="Screening gate in kilometres"
          />
        </label>
        <p className="hidden max-w-sm text-right text-[10px] leading-snug text-muted-foreground lg:block">
          Collision probability is an estimate for demonstration only.
        </p>
      </div>
    </footer>
  );
}
