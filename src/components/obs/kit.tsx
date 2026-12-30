"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";

export const C = {
  amber: "#f0b45a",
  teal: "#6fdccf",
  coral: "#ff7a66",
  blue: "#8fb4ff",
  violet: "#c3a6ff",
  grey: "#7d8ca0",
  ink: "#e7eef6",
};
export const CLASS_COLORS = ["#8fb4ff", "#f2c879", "#e58cf0", "#b9a3ff", "#f5d76e", "#7fe0a8", "#5fd0e8", "#c9d4e0", "#d0d98a", "#a58b78", "#5d6b7d"];
export const STATUS = {
  linked: { label: "Rebuilt blind", color: C.amber },
  recovered: { label: "Identified", color: C.teal },
  benchmark: { label: "Blind test", color: C.violet },
} as const;
export const ROLE_COLOR: Record<string, string> = { known: C.grey, recovered: C.teal, linked: C.amber, blind: C.violet, open: C.coral };

const dtf = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" });
const df = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const tf = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZone: "UTC" });
export const fmtTime = (t: number) => `${dtf.format(t * 1000)} UTC`;
export const fmtDay = (t: number | string) => df.format(typeof t === "string" ? Date.parse(t) : t * 1000);
export const fmtClock = (t: number) => tf.format(t * 1000);
export const num = (n: number) => n.toLocaleString("en-US");
export const pct = (a: number, b: number, d = 1) => `${((100 * a) / Math.max(1, b)).toFixed(d)}%`;
export const km = (x: number) => (x < 1 ? `${Math.round(x * 1000)} m` : x < 100 ? `${x.toFixed(1)} km` : `${num(Math.round(x))} km`);
export const span = (s: number) => (s < 90 ? `${Math.round(s)} s` : s < 5400 ? `${Math.round(s / 60)} min` : s < 172800 ? `${(s / 3600).toFixed(s < 36000 ? 1 : 0)} h` : `${(s / 86400).toFixed(1)} days`);

export function Label({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`font-mono text-[10.5px] tracking-[0.14em] text-muted-foreground uppercase ${className}`}>{children}</div>;
}

export function Stat({ label, value, hint, color }: { label: string; value: ReactNode; hint?: ReactNode; color?: string }) {
  return (
    <div className="min-w-0">
      <Label>{label}</Label>
      <div className="mt-1 font-display text-3xl leading-none font-semibold tabular-nums" style={{ color }}>
        {value}
      </div>
      {hint && <div className="mt-1.5 text-xs leading-snug text-muted-foreground">{hint}</div>}
    </div>
  );
}

export function Field({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <Label className="text-[9.5px]">{label}</Label>
      <div className="mt-0.5 truncate font-mono text-[13px] tabular-nums">{value}</div>
    </div>
  );
}

export function Panel({ title, aside, children, className = "" }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 rounded-xl border border-border bg-card/70 p-4 sm:p-5 ${className}`}>
      {(title || aside) && (
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          {title && <h3 className="font-display text-xl font-semibold tracking-wide">{title}</h3>}
          {aside && <div className="text-xs text-muted-foreground">{aside}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function Chip({ active, onClick, children, color }: { active: boolean; onClick: () => void; children: ReactNode; color?: string }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs whitespace-nowrap transition-colors ${active ? "border-foreground/40 bg-secondary text-foreground" : "border-border text-muted-foreground hover:text-foreground"}`}
    >
      {color && <span className="size-2 rounded-full" style={{ background: color, opacity: active ? 1 : 0.4 }} />}
      {children}
    </button>
  );
}

export function Dot({ color }: { color: string }) {
  return <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: color }} />;
}

export function Page({ kicker, title, lede, children }: { kicker: string; title: string; lede: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:py-10">
      <Label className="text-primary">{kicker}</Label>
      <h1 className="mt-2 max-w-3xl font-display text-4xl leading-[1.05] font-semibold sm:text-5xl">{title}</h1>
      <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">{lede}</p>
      <div className="mt-8 space-y-5">{children}</div>
    </div>
  );
}

export function Loading({ what = "Loading observations" }: { what?: string }) {
  return (
    <div className="grid min-h-60 place-items-center p-8" role="status">
      <div className="flex items-center gap-3 font-mono text-xs text-muted-foreground">
        <span className="size-2 animate-pulse rounded-full bg-primary" />
        {what}…
      </div>
    </div>
  );
}

export function Failed({ retry, what = "The observation data could not be loaded." }: { retry: () => void; what?: string }) {
  return (
    <div className="grid min-h-60 place-items-center p-8" role="alert">
      <div className="text-center">
        <p className="text-sm text-muted-foreground">{what}</p>
        <Button className="mt-3" variant="outline" onClick={retry}>
          Try again
        </Button>
      </div>
    </div>
  );
}

export function Gate<T>({ q, children, what }: { q: { data?: T; error?: boolean; retry: () => void }; children: (d: T) => ReactNode; what?: string }) {
  if (q.error) return <Failed retry={q.retry} />;
  if (q.data === undefined) return <Loading what={what} />;
  return <>{children(q.data)}</>;
}

export function NativeSelect({ value, onChange, label, children }: { value: string; onChange: (v: string) => void; label: string; children: ReactNode }) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-8 max-w-full rounded-lg border border-input bg-secondary px-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      {children}
    </select>
  );
}

export function download(name: string, text: string) {
  const a = document.createElement("a");
  const url = URL.createObjectURL(new Blob([text.endsWith("\n") ? text : text + "\n"], { type: "text/plain" }));
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
