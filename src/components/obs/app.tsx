"use client";

import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { useData } from "@/lib/orbit/data";
import { Explorer } from "./explorer";
import { Gate } from "./kit";
import { Lab } from "./lab";
import { Catalogue, Census, Forecast, Network, Overview, Proof, Replay } from "./pages";

const VIEWS = [
  ["overview", "Overview"], ["explore", "Objects"], ["solve", "Solver"], ["forecast", "Forecast"],
  ["replay", "Replay"], ["census", "Census"], ["catalogue", "Catalogue"], ["proof", "Proof"], ["network", "Network"],
] as const;

const subscribe = (f: () => void) => {
  window.addEventListener("hashchange", f);
  return () => window.removeEventListener("hashchange", f);
};

export function App() {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash.slice(1), () => "");
  const [v, arg] = hash.split("/");
  const view = VIEWS.some(([k]) => k === v) ? v : "overview";
  const go = useCallback((to: string, id?: string | null) => {
    const next = `#${to}${id ? `/${id}` : ""}`;
    if (window.location.hash !== next) window.location.hash = next;
    if (to !== view) window.scrollTo(0, 0);
  }, [view]);
  const q = useData("summary");
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    nav.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [view]);
  const full = view === "explore" || view === "solve" || view === "replay";
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 flex h-14 items-center gap-4 border-b border-border bg-background/90 px-4 backdrop-blur">
        <a href="#overview" className="flex shrink-0 items-center gap-2 font-display text-xl font-semibold tracking-[0.2em]">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden><circle cx="12" cy="12" r="5" fill="#f0b45a" /><ellipse cx="12" cy="12" rx="11" ry="4.5" transform="rotate(-30 12 12)" stroke="#e7eef6" strokeWidth="1.3" /></svg>
          <span className="max-sm:hidden">MERIDIAN</span>
        </a>
        <nav ref={nav} className="flex min-w-0 flex-1 gap-0.5 overflow-x-auto [scrollbar-width:none]" aria-label="Main">
          {VIEWS.map(([k, l]) => (
            <a key={k} href={`#${k}`} aria-current={view === k ? "page" : undefined}
              className={`rounded-md px-2.5 py-1.5 text-sm whitespace-nowrap transition-colors ${view === k ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground"}`}>{l}</a>
          ))}
        </nav>
      </header>
      <main>
        <Gate q={q}>
          {(s) => {
            switch (view) {
              case "explore": return <Explorer s={s} selected={arg ?? null} onSelect={(id) => go("explore", id)} onLab={(id) => go("solve", id)} />;
              case "solve": return <Lab key={arg ?? ""} s={s} preset={arg ?? null} />;
              case "forecast": return <Forecast />;
              case "replay": return <Replay s={s} />;
              case "census": return <Census s={s} />;
              case "catalogue": return <Catalogue s={s} />;
              case "proof": return <Proof s={s} go={go} />;
              case "network": return <Network s={s} />;
              default: return <Overview s={s} go={go} />;
            }
          }}
        </Gate>
      </main>
      {!full && (
        <footer className="border-t border-border">
          <div className="mx-auto flex max-w-7xl flex-wrap justify-between gap-2 px-4 py-5 text-xs text-muted-foreground sm:px-6">
            <span>© 2026 Archie Bakshi</span>
            <span>Observations: <a className="hover:text-foreground hover:underline" href="https://optical.satnogs.org" target="_blank" rel="noreferrer">SatNOGS Optical contributors</a>, CC BY-SA 4.0</span>
          </div>
        </footer>
      )}
    </div>
  );
}
