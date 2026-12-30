"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { CATALOG, objectById } from "@/lib/catalog";
import { predictPasses } from "@/lib/passes";
import { propagateState } from "@/lib/propagate";
import { screenCatalog, type ScreenResult } from "@/lib/screen";
import type { SimClock } from "@/lib/sim-clock";
import { stationById } from "@/lib/stations";
import type { Approach, Group } from "@/lib/types";
import { HeaderBar } from "@/components/desk/header-bar";
import { Inspector } from "@/components/desk/inspector";
import { ObjectList } from "@/components/desk/object-list";
import { ThreatBoard } from "@/components/desk/threat-board";
import { Timeline } from "@/components/desk/timeline";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const EarthView = dynamic(
  () => import("@/components/globe/earth-view").then((mod) => mod.EarthView),
  {
    ssr: false,
    loading: () => (
      <div className="grid h-full place-items-center text-sm text-muted-foreground">
        Loading globe…
      </div>
    ),
  },
);

// The bundled elements are only reliable near their retrieval date.
const SNAPSHOT_MS = Date.parse(CATALOG.retrievedAt);

export function Desk() {
  const clock = useRef<SimClock>({ simMs: 0, playing: false, speed: 180 });
  const userMoved = useRef(false);
  const [displayMs, setDisplayMs] = useState<number | null>(null);
  const [wallMs, setWallMs] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(180);
  const [hours, setHours] = useState(24);
  const [gateKm, setGateKm] = useState(40);
  const [stationId, setStationId] = useState("shar");
  const [query, setQuery] = useState("");
  const [hidden, setHidden] = useState<Set<Group>>(new Set());
  const [selectedId, setSelectedId] = useState<number>(25544);
  const [approachId, setApproachId] = useState<string | null>(null);
  const [panel, setPanel] = useState("approaches");
  const [screen, setScreen] = useState<ScreenResult | null>(null);
  const [screening, setScreening] = useState(true);
  const [progress, setProgress] = useState(0);
  const [windowStart, setWindowStart] = useState<number | null>(null);
  const [run, setRun] = useState(0);
  const [hoverId, setHoverId] = useState<number | null>(null);
  const [screenError, setScreenError] = useState(false);

  useEffect(() => {
    const kick = window.setTimeout(() => {
      const now = SNAPSHOT_MS;
      clock.current.simMs = now;
      setDisplayMs(now);
      setWallMs(Date.now());
      setWindowStart(now);
    }, 0);
    return () => window.clearTimeout(kick);
  }, []);

  useEffect(() => {
    let frame = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = now - last;
      last = now;
      if (clock.current.playing) clock.current.simMs += dt * clock.current.speed;
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      setDisplayMs(clock.current.simMs);
      setWallMs(Date.now());
    }, 250);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (windowStart == null) return;
    const ctrl = new AbortController();
    screenCatalog(CATALOG.objects, new Date(windowStart), hours, {
      signal: ctrl.signal,
      onProgress: setProgress,
    })
      .then((result) => {
        setScreen(result);
        setScreening(false);
        if (!userMoved.current && result.approaches[0]) {
          const top = result.approaches[0];
          setApproachId(top.id);
          setSelectedId(top.primaryId);
          clock.current.simMs = top.tcaMs;
          setDisplayMs(top.tcaMs);
        }
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setScreening(false);
        setScreenError(true);
      });
    return () => ctrl.abort();
  }, [hours, windowStart, run]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      if (event.code === "Space") {
        event.preventDefault();
        setPlaying((value) => {
          clock.current.playing = !value;
          return !value;
        });
      }
      if (event.key === "l" || event.key === "L") {
        const now = SNAPSHOT_MS;
        userMoved.current = true;
        clock.current.simMs = now;
        clock.current.playing = false;
        setPlaying(false);
        setDisplayMs(now);
        setScreening(true);
        setScreenError(false);
        setProgress(0);
        setWindowStart(now);
        setRun((r) => r + 1);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const approach = screen?.approaches.find((item) => item.id === approachId) ?? null;
  const primary = approach ? objectById(approach.primaryId) : objectById(selectedId);
  const secondary = approach ? objectById(approach.secondaryId) : undefined;
  const focus = primary ?? objectById(selectedId) ?? null;

  const visibleApproaches = useMemo(() => {
    return (screen?.approaches ?? []).filter((item) => {
      const left = objectById(item.primaryId);
      const right = objectById(item.secondaryId);
      if (!left || !right) return false;
      return !hidden.has(left.group) && !hidden.has(right.group);
    });
  }, [hidden, screen]);
  const inside = visibleApproaches.filter((item) => item.missKm <= gateKm);
  const outside = visibleApproaches.filter((item) => item.missKm > gateKm);

  const globeObjects = useMemo(() => {
    return CATALOG.objects.filter((object) => {
      if (object.noradId === selectedId || object.noradId === secondary?.noradId) return true;
      return !hidden.has(object.group);
    });
  }, [hidden, secondary?.noradId, selectedId]);

  const passes = useMemo(() => {
    if (!focus || windowStart == null) return [];
    return predictPasses(focus, stationById(stationId), new Date(windowStart), 18, 10);
  }, [focus, stationId, windowStart]);

  const liveState = focus && displayMs != null ? propagateState(focus, new Date(displayMs)) : null;
  const hovered = hoverId == null ? null : objectById(hoverId);

  function seek(ms: number) {
    userMoved.current = true;
    clock.current.simMs = ms;
    setDisplayMs(ms);
  }

  function openDetailOnPhone() {
    if (window.matchMedia("(max-width: 1023px)").matches) setPanel("detail");
  }

  function selectApproach(next: Approach) {
    userMoved.current = true;
    setApproachId(next.id);
    setSelectedId(next.primaryId);
    openDetailOnPhone();
    seek(next.tcaMs);
  }

  function selectObject(id: number) {
    userMoved.current = true;
    setSelectedId(id);
    setApproachId(null);
    openDetailOnPhone();
  }

  function toggleGroup(group: Group) {
    setHidden((current) => {
      const next = new Set(current);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      return next;
    });
  }

  const inspector = (
    <Inspector
      approach={approach}
      object={focus}
      secondary={secondary ?? null}
      state={liveState}
      passes={passes}
      stationId={stationId}
      nowMs={wallMs}
      onStation={setStationId}
      onSeek={seek}
    />
  );

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-[radial-gradient(1200px_500px_at_70%_-10%,#1a2633_0%,#080b10_55%)]">
      <HeaderBar wallMs={wallMs} simMs={displayMs} screening={screening} progress={progress} />
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <section className="relative h-[42vh] min-h-[240px] shrink-0 lg:h-auto lg:min-h-0 lg:flex-1">
          <EarthView
            clock={clock}
            objects={globeObjects}
            selectedId={focus?.noradId ?? null}
            secondaryId={secondary?.noradId ?? null}
            stationId={stationId}
            onSelectObject={selectObject}
            onSelectStation={(id) => {
              userMoved.current = true;
              setStationId(id);
            }}
            onHover={setHoverId}
          />
          <div className="pointer-events-none absolute top-3 left-3 max-w-[16rem] rounded-md border border-border/70 bg-background/75 px-2.5 py-1.5 backdrop-blur">
            <p className="font-mono text-[10px] tracking-[0.14em] text-muted-foreground uppercase">
              {hovered ? "Object" : "Scale"}
            </p>
            <p className="truncate text-sm text-foreground">
              {hovered ? hovered.name : "LEO stretched 6.5× · MEO and GEO on rings"}
            </p>
          </div>
          {screenError ? (
            <p className="absolute bottom-12 left-3 text-sm text-destructive">
              Screening failed.
            </p>
          ) : null}
        </section>

        <aside className="flex min-h-0 flex-1 flex-col overflow-hidden border-t border-border lg:w-[22.5rem] lg:flex-none lg:border-t-0 lg:border-r">
          <Tabs
            value={panel}
            onValueChange={(value) => {
              if (typeof value === "string") setPanel(value);
            }}
            className="h-full min-h-0 w-full flex-col gap-0"
            style={{ display: "flex", flexDirection: "column", minHeight: 0, height: "100%" }}
          >
            <TabsList
              variant="line"
              className="h-9 w-full shrink-0 justify-start gap-0 px-1"
              style={{ height: 36, flex: "none", width: "100%" }}
            >
              <TabsTrigger value="approaches" className="h-8 flex-none px-3">
                Approaches
              </TabsTrigger>
              <TabsTrigger value="objects" className="h-8 flex-none px-3">
                Objects
              </TabsTrigger>
              <TabsTrigger value="detail" className="h-8 flex-none px-3 lg:hidden">
                Detail
              </TabsTrigger>
            </TabsList>
            <TabsContent value="approaches" className="flex min-h-0 flex-col">
              <ThreatBoard
                inside={inside}
                outside={outside}
                gateKm={gateKm}
                screening={screening}
                hasResult={screen != null && !screenError}
                activeId={approachId}
                onSelect={selectApproach}
              />
            </TabsContent>
            <TabsContent value="objects" className="flex min-h-0 flex-col">
              <ObjectList
                objects={CATALOG.objects}
                query={query}
                hidden={hidden}
                selectedId={selectedId}
                onQuery={setQuery}
                onToggleGroup={toggleGroup}
                onSelect={selectObject}
              />
            </TabsContent>
            <TabsContent value="detail" className="flex min-h-0 flex-col lg:hidden">
              {inspector}
            </TabsContent>
          </Tabs>
        </aside>

        <aside className="hidden min-h-0 w-[24rem] flex-col border-l border-border lg:flex">
          <div className="border-b border-border px-3 py-2">
            <h2 className="text-[10px] tracking-[0.16em] text-muted-foreground uppercase">Inspector</h2>
          </div>
          {inspector}
        </aside>
      </div>
      <Timeline
        clock={clock}
        startMs={windowStart}
        hours={hours}
        approaches={visibleApproaches}
        activeId={approachId}
        playing={playing}
        speed={speed}
        gateKm={gateKm}
        onSeek={seek}
        onToggle={() => {
          setPlaying((value) => {
            clock.current.playing = !value;
            return !value;
          });
        }}
        onSpeed={(value) => {
          clock.current.speed = value;
          setSpeed(value);
        }}
        onGate={setGateKm}
        onHours={(value) => {
          if (value === hours) return;
          userMoved.current = true;
          setScreening(true);
          setScreenError(false);
          setProgress(0);
          setHours(value);
        }}
        onLive={() => {
          const now = SNAPSHOT_MS;
          userMoved.current = true;
          clock.current.playing = false;
          setPlaying(false);
          setScreening(true);
          setScreenError(false);
          setProgress(0);
          seek(now);
          setWindowStart(now);
          setRun((r) => r + 1);
        }}
        onSelect={selectApproach}
      />
    </div>
  );
}
