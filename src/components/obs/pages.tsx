"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Download, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { catElements, useData, type Ledger, type ReplayNight, type Spliced, type Summary } from "@/lib/orbit/data";
import { toTle } from "@/lib/orbit/tle";
import { describe, observer, shift, siteEcef } from "@/lib/orbit/model";
import type { Scored } from "@/lib/orbit/score";
import { Bars, NightBars, Scatter, type Pt } from "./charts";
import { ClockBar, Globe, GlobeBoundary, useClock } from "./clock";
import { C, CLASS_COLORS, Chip, Dot, Field, Gate, Label, NativeSelect, Page, Panel, Stat, download, fmtDay, fmtTime, km, num, pct, span } from "./kit";
import type { GlobeOrbit } from "./orbit-globe";
import { PolarSky } from "./sky-chart";

const FATES = [
  ["recovered", "Identified", C.teal, "Joined to a specific known object"],
  ["linked", "Rebuilt blind", C.amber, "Grouped into a new orbit from scratch"],
  ["attributed", "Fleet known", C.blue, "Single pass inside one constellation's plane"],
  ["open", "Still open", "#46566a", "Seen once, with no confident match"],
  ["withheld", "Withheld", "#2a3442", "Matches an object left out of the public catalogue"],
] as const;

/* ---------------- Overview ---------------- */
export function Overview({ s, go }: { s: Summary; go: (v: string, id?: string) => void }) {
  const b = s.bench;
  const solved = s.fate.recovered + s.fate.linked;
  return (
    <div>
      <Hero s={s} go={go} />
      <div className="mx-auto max-w-7xl space-y-5 px-4 py-10 sm:px-6">
        <div className="grid grid-cols-2 gap-6 lg:grid-cols-4">
          <Stat label="Measurements read" value={`${(s.raw.measurements / 1e6).toFixed(2)} M`} hint={`${s.raw.nights} nights, ${fmtDay(s.start)} to ${fmtDay(s.end)}`} />
          <Stat label="Unidentified passes solved" value={num(solved)} color={C.amber} hint={`of ${num(s.passes.unknown)} long enough to analyse`} />
          <Stat label="Blind-test accuracy" value={pct(b.correct, b.linked)} color={C.teal} hint={`${num(b.linked)} passes grouped with names hidden`} />
          <Stat label="Typical miss, next day" value={km(b.forward[0].p50)} color={C.violet} hint={`median of ${b.forward[0].n} forward predictions`} />
        </div>

        <Panel title="What happened to every unidentified pass" aside={`${num(s.raw.unknown)} raw tracks → ${num(s.passes.unknown)} usable passes`}>
          <div className="flex h-9 overflow-hidden rounded-md">
            {FATES.map(([k, l, c]) => <div key={k} title={l} style={{ width: `${(100 * s.fate[k]) / s.passes.unknown}%`, background: c }} />)}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-5">
            {FATES.map(([k, l, c, d]) => (
              <div key={k}>
                <div className="flex items-center gap-2 text-sm"><Dot color={c} />{l}</div>
                <div className="font-display text-2xl font-semibold">{num(s.fate[k])}</div>
                <div className="text-xs text-muted-foreground">{d}</div>
              </div>
            ))}
          </div>
        </Panel>

        <div className="grid gap-5 lg:grid-cols-3">
          {[
            ["1", "Clean the tracks", `${num(s.passes.split)} unidentified passes came from tracks that mixed more than one object. Meridian splits these apart before fitting.`],
            ["2", "Estimate an orbit", `A single pass of about 20 seconds gives altitude to within ${b.single.da} km and inclination to within ${b.single.di}° in the median case.`],
            ["3", "Link across nights", "Pairs of passes in the same orbital plane are fitted together. An orbit is accepted once a third pass agrees with it."],
          ].map(([n, t, d]) => (
            <Panel key={n}>
              <div className="font-mono text-xs text-primary">{n}</div>
              <h3 className="mt-1 font-display text-2xl font-semibold">{t}</h3>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{d}</p>
            </Panel>
          ))}
        </div>

        <SplicedPanel go={go} s={s} />

        <Panel title="Usable passes per night" aside={<span className="flex gap-3"><span className="flex items-center gap-1.5"><Dot color="#4d6a8a" />known</span><span className="flex items-center gap-1.5"><Dot color={C.amber} />unidentified</span></span>}>
          <NightBars data={s.usable} />
          <div className="mt-1 flex justify-between font-mono text-[10px] text-muted-foreground"><span>{fmtDay(s.start)}</span><span>{fmtDay(s.end)}</span></div>
        </Panel>
      </div>
    </div>
  );
}

function Hero({ s, go }: { s: Summary; go: (v: string) => void }) {
  const { data } = useData("catalogue");
  const c = useClock(s.end, 240);
  const swarm = useMemo(() => data?.map((r) => ({ el: catElements(r), tref: r[6], color: [C.blue, C.amber, C.coral][r[2]] })), [data]);
  const rings = useMemo<GlobeOrbit[] | undefined>(() => data?.filter((_, i) => i % 9 === 0).map((r) => ({ id: String(r[0]), el: shift(catElements(r), s.end - r[6]), tref: s.end, color: [C.blue, C.amber, C.coral][r[2]] })), [data, s.end]);
  const sites = useMemo(() => s.stations.map((x) => ({ id: x.id, lat: x.lat, lon: x.lon })), [s]);
  return (
    <section className="relative overflow-hidden border-b border-border bg-[radial-gradient(ellipse_at_70%_50%,#10203a_0%,#05070b_65%)]">
      <div className="relative h-[42dvh] lg:absolute lg:inset-y-0 lg:right-0 lg:left-[38%] lg:h-auto">
        <GlobeBoundary>{swarm && <Globe clock={c.clock} swarm={swarm} orbits={rings} sites={sites} />}</GlobeBoundary>
        <div className="pointer-events-none absolute right-4 bottom-3 font-mono text-[10.5px] text-muted-foreground">{num(s.catalogueSize)} orbits fitted from camera observations</div>
      </div>
      <div className="pointer-events-none relative mx-auto flex max-w-7xl items-center px-4 py-10 sm:px-6 lg:min-h-[620px]">
        <div className="pointer-events-auto max-w-xl">
          <Label className="text-primary">Independent orbit catalogue</Label>
          <h1 className="mt-3 font-display text-5xl leading-[0.98] font-semibold sm:text-7xl">Finding orbits for unidentified satellites</h1>
          <p className="mt-5 max-w-md text-base leading-relaxed text-muted-foreground">
            Volunteer cameras across Europe record thousands of satellite passes that do not match the catalogue. Meridian fits orbits to those passes, identifies the objects and predicts their next appearance.
          </p>
          <div className="mt-7 flex flex-wrap gap-2">
            <Button size="lg" onClick={() => go("explore")}>Explore the objects <ArrowRight /></Button>
            <Button size="lg" variant="outline" onClick={() => go("solve")}>Solve one yourself</Button>
          </div>
        </div>
      </div>
    </section>
  );
}

function SplicedPanel({ go, s }: { go: (v: string, id?: string) => void; s: Summary }) {
  const { data } = useData("spliced");
  const [i, setI] = useState(0);
  if (!data?.length) return null;
  const d = data[i];
  return (
    <Panel title="Splitting a mixed track" aside="Raw measurements from the archive">
      <div className="grid items-center gap-5 md:grid-cols-[1fr_1.2fr]">
        <div>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Track {d.track} was logged as a single unidentified object, but it contains points from more than one. After splitting, the teal points matched <span className="text-foreground">{d.name}</span>.
          </p>
          <p className="mt-2 font-mono text-xs text-muted-foreground">{s.stations.find((x) => x.id === d.st)?.name} · {fmtTime(d.t)}</p>
          <div className="mt-4 flex flex-wrap gap-1.5">{data.map((x, k) => <Chip key={x.track} active={k === i} onClick={() => setI(k)}>{x.name}</Chip>)}</div>
          <Button className="mt-4" variant="outline" size="sm" onClick={() => go("explore", d.ref)}>Open this object <ArrowRight /></Button>
        </div>
        <SplicedPlot d={d} />
      </div>
    </Panel>
  );
}

function SplicedPlot({ d }: { d: Spliced }) {
  const xs = d.pts.map((p) => p[1]), ys = d.pts.map((p) => p[2]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const k = Math.min(440 / (Math.max(...xs) - Math.min(...xs) || 1), 220 / (Math.max(...ys) - Math.min(...ys) || 1));
  const X = (v: number) => 240 - (v - cx) * k, Y = (v: number) => 130 - (v - cy) * k;
  return (
    <svg viewBox="0 0 480 260" className="w-full rounded-lg border border-border bg-[#05080d]" role="img" aria-label="Spliced track plot">
      <line x1={X(d.pred[0][0])} y1={Y(d.pred[0][1])} x2={X(d.pred[1][0])} y2={Y(d.pred[1][1])} stroke={C.teal} strokeOpacity={0.35} strokeWidth={6} strokeLinecap="round" />
      {d.pts.map((p, j) => <circle key={j} cx={X(p[1])} cy={Y(p[2])} r={2.2} fill={p[3] ? C.teal : C.coral} />)}
      <text x="12" y="248" fontSize="11" fill={C.teal} fontFamily="monospace">● {d.name}</text>
      <text x="468" y="248" fontSize="11" fill={C.coral} fontFamily="monospace" textAnchor="end">● other object or noise</text>
    </svg>
  );
}

/* ---------------- Census ---------------- */
const FATE_NAMES = ["Known", "Identified", "Rebuilt blind", "Fleet known", "Still open"];
const FATE_COLS = ["#3f5873", C.teal, C.amber, C.blue, C.coral];

export function Census({ s }: { s: Summary }) {
  const q = useData("census");
  return (
    <Page kicker="Census" title="Altitude and inclination of every pass"
      lede="Each dot is one pass, positioned using the orbit estimated from that pass alone. Constellations appear as tight clusters. Most unidentified passes are below 600 km, where satellites manoeuvre frequently.">
      <Gate q={q}>{(d) => <CensusInner d={d} s={s} />}</Gate>
    </Page>
  );
}

function CensusInner({ d, s }: { d: number[]; s: Summary }) {
  const [mode, setMode] = useState<"class" | "fate">("class");
  const [off, setOff] = useState<Set<number>>(new Set());
  const [onlyUnknown, setOnlyUnknown] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const n = d.length / 5;
  const names = mode === "class" ? s.classes : FATE_NAMES;
  const cols = mode === "class" ? CLASS_COLORS : FATE_COLS;
  const col = mode === "class" ? 3 : 4;
  const counts = useMemo(() => {
    const m = new Array(names.length).fill(0);
    for (let i = 0; i < n; i++) if (!onlyUnknown || d[i * 5 + 4]) m[d[i * 5 + col]]++;
    return m as number[];
  }, [d, n, col, names.length, onlyUnknown]);
  const pts = useMemo(() => {
    const o: Pt[] = [];
    for (let i = 0; i < n; i++) {
      const k = d[i * 5 + col];
      if (off.has(k) || (onlyUnknown && !d[i * 5 + 4])) continue;
      o.push({ x: d[i * 5 + 2], y: d[i * 5 + 1], c: cols[k], i });
    }
    return o;
  }, [d, n, col, cols, off, onlyUnknown]);
  const hist = useMemo(() => {
    const h = Array.from({ length: 14 }, (_, i) => ({ lo: 200 + i * 100, k: 0, u: 0 }));
    for (let i = 0; i < n; i++) {
      const b = Math.floor((d[i * 5 + 1] - 200) / 100);
      if (b >= 0 && b < 14) h[b][d[i * 5 + 4] ? "u" : "k"]++;
    }
    return h.filter((b) => b.k + b.u > 20);
  }, [d, n]);
  const toggle = (k: number) => setOff((p) => { const x = new Set(p); if (x.has(k)) x.delete(k); else x.add(k); return x; });
  return (
    <>
      <Panel>
        <div className="mb-3 flex flex-wrap items-center gap-1.5">
          <Chip active={mode === "class"} onClick={() => { setMode("class"); setOff(new Set()); setHover(null); }}>By fleet</Chip>
          <Chip active={mode === "fate"} onClick={() => { setMode("fate"); setOff(new Set()); }}>By outcome</Chip>
          <span className="mx-1 h-4 w-px bg-border" />
          <Chip active={onlyUnknown} onClick={() => setOnlyUnknown(!onlyUnknown)}>Unidentified only</Chip>
        </div>
        <div className="mb-2 flex flex-wrap gap-1.5">
          {names.map((nm, k) => counts[k] > 0 && <Chip key={nm} active={!off.has(k)} color={cols[k]} onClick={() => toggle(k)}>{nm} <span className="font-mono text-[10px] text-muted-foreground">{num(counts[k])}</span></Chip>)}
        </div>
        <div className="h-5 font-mono text-xs text-muted-foreground">
          {hover !== null ? `${d[hover * 5 + 1]} km · ${d[hover * 5 + 2].toFixed(2)}° · ${s.classes[d[hover * 5 + 3]]} · ${FATE_NAMES[d[hover * 5 + 4]]} · ${fmtDay(d[hover * 5] * 60)}` : `${num(pts.length)} passes shown`}
        </div>
        {pts.length ? <Scatter pts={pts} x={XR} y={YR} xLabel="Inclination (degrees)" yLabel="Altitude (km)" height={460} onHover={setHover} r={1.2} alpha={0.55} /> : <p className="py-20 text-center text-sm text-muted-foreground">Turn a group back on to see passes.</p>}
      </Panel>
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Share of passes left unidentified" aside="by altitude">
          <Bars max={1} fmt={(v) => `${Math.round(v * 100)}%`} rows={hist.map((b) => ({ label: `${b.lo}–${b.lo + 100} km`, v: b.u / (b.k + b.u), note: `${num(b.u)} passes` }))} />
        </Panel>
        <Panel title="Notes">
          <div className="space-y-3 text-sm leading-relaxed text-muted-foreground">
            <p>The dense bands below 600 km are mostly Starlink. Higher up, Qianfan sits near 89° and 1,060 km, Guowang near 86.5° and 1,160 km, and OneWeb near 88° and 1,200 km.</p>
            <p>Vertical smears inside one band are usually satellites climbing to or descending from their working altitude. Their published orbits go stale within days, which is why the network fails to match them.</p>
            <p>Clusters above 700 km are mostly older satellites, spent rocket stages and debris. They drift predictably and are rarely left unidentified.</p>
          </div>
        </Panel>
      </div>
    </>
  );
}
const XR: [number, number] = [38, 125];
const YR: [number, number] = [200, 1700];

/* ---------------- Replay ---------------- */
export function Replay({ s }: { s: Summary }) {
  const q = useData("replay");
  return <Gate q={q}>{(d) => <ReplayPicker d={d} s={s} />}</Gate>;
}
function ReplayPicker({ d, s }: { d: ReplayNight[]; s: Summary }) {
  const [i, setI] = useState(() => d.reduce((b, x, k) => (x.rows.length > d[b].rows.length ? k : b), 0));
  return <ReplayInner key={i} night={d[i]} s={s} picker={<NativeSelect label="Night" value={String(i)} onChange={(v) => setI(+v)}>{d.map((x, k) => <option key={x.night} value={k}>Night of {fmtDay(x.night)} · {x.rows.length} passes</option>)}</NativeSelect>} />;
}
function ReplayInner({ night, s, picker }: { night: ReplayNight; s: Summary; picker: React.ReactNode }) {
  const rows = useMemo(() => [...night.rows].sort((a, b) => a.t0 - b.t0), [night]);
  const lo = rows[0].t0 - 300, hi = rows[rows.length - 1].t0 + 600;
  const c = useClock(lo + 600, 600, [lo, hi]);
  const swarm = useMemo(() => rows.map((r) => ({ el: r.el, tref: r.t0, from: r.t0 - 30, color: r.name ? CLASS_COLORS[r.c] : C.coral })), [rows]);
  const sites = useMemo(() => s.stations.filter((x) => rows.some((r) => r.st === x.id)).map((x) => ({ id: x.id, lat: x.lat, lon: x.lon, active: true })), [rows, s]);
  const look = useMemo(() => observer(siteEcef(sites[0].lat, sites[0].lon), lo + (hi - lo) / 3).r, [sites, lo, hi]);
  const seen = rows.filter((r) => r.t0 <= c.shown);
  const upto = seen.length;
  const ghosts = useMemo<GlobeOrbit[]>(() => rows.slice(Math.max(0, upto - 20), upto).map((r, k) => ({ id: String(k), el: r.el, tref: r.t0, color: r.name ? CLASS_COLORS[r.c] : C.coral })), [rows, upto]);
  const unk = seen.filter((r) => !r.name).length;
  return (
    <div className="flex flex-col lg:grid lg:h-[calc(100dvh-3.5rem)] lg:grid-cols-[1fr_340px]">
      <div className="relative h-[60dvh] bg-[radial-gradient(ellipse_at_center,#0d1624_0%,#05070b_70%)] lg:h-auto">
        <GlobeBoundary><Globe clock={c.clock} swarm={swarm} ghosts={ghosts} sites={sites} look={look} /></GlobeBoundary>
        <div className="absolute top-3 left-3 space-y-2">
          <Label>Night replay</Label>
          {picker}
          <p className="pointer-events-none max-w-xs text-xs text-muted-foreground">Objects appear when first observed. Red marks unidentified passes.</p>
        </div>
        <div className="absolute inset-x-3 bottom-3 flex flex-col items-center gap-2">
          <input type="range" aria-label="Replay time" min={lo} max={hi} step={30} value={c.shown} onChange={(e) => c.seek(+e.target.value)} className="w-full max-w-xl accent-[#f0b45a]" />
          <ClockBar c={c} speeds={[120, 600, 1800, 3600]} />
        </div>
      </div>
      <aside className="flex min-h-0 flex-col border-border lg:border-l">
        <div className="grid grid-cols-2 gap-4 border-b border-border p-4">
          <Stat label="Observed" value={seen.length} hint={`of ${rows.length} this night`} />
          <Stat label="Unidentified" value={unk} color={C.coral} hint={seen.length ? pct(unk, seen.length, 0) : "—"} />
        </div>
        <ul className="max-h-96 min-h-0 flex-1 overflow-y-auto lg:max-h-none">
          {seen.length === 0 && <li className="p-4 text-sm text-muted-foreground">No passes yet.</li>}
          {seen.slice(-40).reverse().map((r, k) => {
            const o = describe(r.el);
            return (
              <li key={`${r.t0}-${k}`} className="flex items-center gap-2 border-b border-border/50 px-4 py-1.5 text-sm">
                <Dot color={r.name ? CLASS_COLORS[r.c] : C.coral} />
                <span className="min-w-0 flex-1 truncate">{r.name ?? "Unidentified"}</span>
                <span className="font-mono text-[11px] text-muted-foreground">{Math.round(o.alt)} km {o.inc.toFixed(0)}°</span>
              </li>
            );
          })}
        </ul>
      </aside>
    </div>
  );
}

/* ---------------- Proof ---------------- */
const HX: [number, number] = [0, 6.5], HY: [number, number] = [0.01, 100];
const AX: [number, number] = [0, 46], AY: [number, number] = [0.02, 10000];

export function Proof({ s, go }: { s: Summary; go: (v: string) => void }) {
  const b = s.bench, a = s.audit;
  const hp = useMemo(() => b.holdPts.map(([x, y]) => ({ x, y: Math.max(y, 0.012), c: C.violet })), [b]);
  const ap = useMemo(() => a.pts.map(([x, y, f]) => ({ x, y, c: f ? C.blue : C.amber })), [a]);
  return (
    <Page kicker="Proof" title="Validation"
      lede={`${num(b.passes)} passes of known satellites were linked with their identities removed, using the same settings applied to the unidentified passes.`}>
      <div className="grid grid-cols-2 gap-6 lg:grid-cols-4">
        <Stat label="Passes grouped correctly" value={pct(b.correct, b.linked)} color={C.teal} hint={`${num(b.correct)} of ${num(b.linked)}`} />
        <Stat label="Orbits with no wrong pass" value={pct(b.pure, b.chains)} hint={`${num(b.pure)} of ${num(b.chains)} · ${pct(b.pure4, b.chains4)} with 4+ passes`} />
        <Stat label="Linkable passes found" value={pct(b.recall, 1, 0)} hint="of passes seen 3+ times in a fortnight" />
        <Stat label="Identity checks correct" value={pct(b.attach.correct + b.catalogue.correct, b.attach.assigned + b.catalogue.assigned)} color={C.teal} hint={`${num(b.attach.correct + b.catalogue.correct)} of ${num(b.attach.assigned + b.catalogue.assigned)}`} />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Predicting the next pass" aside="solid: median · dashed: 90th percentile">
          <p className="mb-2 text-sm text-muted-foreground">Each orbit is refitted without its last pass and compared with where that pass was observed.</p>
          <Scatter pts={hp} x={HX} y={HY} logY xLabel="Days ahead" yLabel="Miss distance (km)" bands={b.hold} r={1.8} />
        </Panel>
        <Panel title="Results by fortnight">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left font-mono text-[10.5px] text-muted-foreground uppercase"><th className="py-1 font-normal">From</th><th className="text-right font-normal">Passes</th><th className="text-right font-normal">Orbits</th><th className="text-right font-normal">Correct</th><th className="text-right font-normal">Found</th></tr></thead>
              <tbody className="font-mono text-xs">
                {b.windows.filter((w) => w.chains >= 5).map((w) => (
                  <tr key={w.start} className="border-t border-border/60"><td className="py-1.5">{fmtDay(w.start)}</td><td className="text-right">{num(w.passes)}</td><td className="text-right">{w.chains}</td><td className="text-right">{pct(w.correct, w.linked)}</td><td className="text-right">{pct(w.recall, 1, 0)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            {b.mixedSameFleet} of the {b.mixed} mixed-up orbits stayed inside a single constellation, where satellites are evenly spaced. Ambiguous matches like these are reported at group level.
          </p>
          <Button className="mt-3" size="sm" variant="outline" onClick={() => go("solve")}>Try a blind case <ArrowRight /></Button>
        </Panel>
      </div>

      <Panel title="Forward prediction on all later sightings" aside="scored on the later half of the archive">
        <p className="mb-4 max-w-3xl text-sm leading-relaxed text-muted-foreground">
          The previous test only includes passes the linker accepted. This one includes every later sighting, even for manoeuvring satellites. The drag coefficient was fitted on the earlier half of the data.
        </p>
        <div className="grid gap-6 md:grid-cols-2">
          <div><Label className="mb-3">Median miss with drag correction</Label><Bars max={Math.max(...b.forward.map((f) => f.raw))} rows={b.forward.map((f) => ({ label: `${f.lo}–${f.hi} days`, v: f.p50, note: `${f.n} passes`, c: C.teal }))} /></div>
          <div><Label className="mb-3">Median miss without it</Label><Bars max={Math.max(...b.forward.map((f) => f.raw))} rows={b.forward.map((f) => ({ label: `${f.lo}–${f.hi} days`, v: f.raw, note: `${f.n} passes`, c: C.grey }))} /></div>
        </div>
      </Panel>

      <div className="pt-6">
        <Label className="text-primary">Catalogue audit</Label>
        <h2 className="mt-2 font-display text-3xl font-semibold">Catalogue error over time</h2>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          Elements published on {fmtDay(s.catEpoch)} were propagated back to {num(a.n)} observed passes. The median error is {km(a.freshMedian)} within two days and grows fastest for manoeuvring satellites.
        </p>
      </div>
      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <Panel title="Catalogue error against age" aside={<span className="flex gap-3"><span className="flex items-center gap-1.5"><Dot color={C.blue} />broadband fleets</span><span className="flex items-center gap-1.5"><Dot color={C.amber} />everything else</span></span>}>
          <Scatter pts={ap} x={AX} y={AY} logY xLabel="Days between pass and catalogue" yLabel="Along-track error (km)" bands={a.curve} r={1.4} alpha={0.5} />
        </Panel>
        <Panel title="Median error after 10+ days">
          <Bars rows={[...a.fleets].sort((x, y) => y.p50 - x.p50).map((f) => ({ label: f.name, v: f.p50, note: `${f.n} passes`, c: C.blue }))} />
        </Panel>
      </div>
      <Panel title="Furthest off within a week" aside="Large errors this soon often mean a manoeuvre or heavy drag">
        <div className="overflow-x-auto">
          <table className="w-full text-sm whitespace-nowrap">
            <thead><tr className="text-left font-mono text-[10.5px] text-muted-foreground uppercase"><th className="py-1 font-normal">Object</th><th className="text-right font-normal">Altitude</th><th className="text-right font-normal">Age</th><th className="text-right font-normal">Timing</th><th className="text-right font-normal">Error</th></tr></thead>
            <tbody className="font-mono text-xs">
              {a.worst.slice(0, 8).map((w) => <tr key={w.norad} className="border-t border-border/60"><td className="py-1.5 pr-4 font-sans text-sm">{w.name}</td><td className="pl-4 text-right">{w.alt} km</td><td className="pl-4 text-right">{w.age} d</td><td className="pl-4 text-right">{Math.abs(w.dt).toFixed(1)} s</td><td className="pl-4 text-right text-primary">{km(w.km)}</td></tr>)}
            </tbody>
          </table>
        </div>
      </Panel>
    </Page>
  );
}

/* ---------------- Forecast ---------------- */
type ScoreRes = { mode: string; checked: number; nights: string[]; latest: string | null; scored: Scored[] };

export function Forecast() {
  const q = useData("ledger");
  return (
    <Page kicker="Forecast" title="Prediction scoreboard"
      lede="The latest fitted orbits are stored with the app. Each new night published by SatNOGS Optical is downloaded and used to score them.">
      <Gate q={q}>{(l) => <><Scoreboard l={l} mode="live" /><Scoreboard l={l} mode="rehearsal" /></>}</Gate>
    </Page>
  );
}

function Scoreboard({ l, mode }: { l: Ledger; mode: "live" | "rehearsal" }) {
  const [res, setRes] = useState<ScoreRes | null>(null);
  const [err, setErr] = useState(false);
  const [busy, setBusy] = useState(false);
  const [n, setN] = useState(0);
  const set = mode === "live" ? l : l.rehearsal;
  useEffect(() => {
    let on = true;
    fetch(`/api/score?mode=${mode}`).then((r) => (r.ok ? r.json() : Promise.reject())).then(
      (d) => { if (on) { setRes(d); setErr(false); setBusy(false); } },
      () => { if (on) { setErr(true); setBusy(false); } },
    );
    return () => { on = false; };
  }, [mode, n]);
  const retry = () => { setBusy(true); setErr(false); setN(n + 1); };
  const ks = res?.scored.map((x) => x.km).sort((a, b) => a - b) ?? [];
  const pts = useMemo(() => res?.scored.map((x) => ({ x: x.lead / 86400, y: Math.max(0.012, x.km), c: C.teal })) ?? [], [res]);
  const xr = useMemo<[number, number]>(() => [0, Math.ceil(Math.max(3, ...pts.map((p) => p.x)))], [pts]);
  return (
    <Panel title={mode === "live" ? `Live: ${set.entries.length} orbits frozen on ${fmtDay(l.issued)}` : `Rehearsal: ${set.entries.length} orbits frozen on ${fmtDay(set.after)}`}
      aside={<Button size="xs" variant="ghost" onClick={retry} disabled={busy}><RefreshCw className={busy ? "animate-spin" : ""} /> Check again</Button>}>
      {mode === "rehearsal" && <p className="mb-4 text-sm text-muted-foreground">The same scoring code, run on orbits fitted before {fmtDay(set.after)} and checked against the three nights that followed.</p>}
      {err ? (
        <p role="alert" className="text-sm text-destructive">The SatNOGS Optical archive did not respond. Try again in a moment.</p>
      ) : !res ? (
        <p role="status" className="animate-pulse font-mono text-xs text-muted-foreground">Downloading sightings from SatNOGS Optical…</p>
      ) : ks.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-5 text-sm text-muted-foreground">
          <p className="font-medium text-foreground">No new observations yet.</p>
          <p className="mt-1">The newest published night is {res.latest ? fmtDay(res.latest) : "unknown"}. Scores will appear once one of these objects is observed again.</p>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-5 sm:grid-cols-4">
            <Stat label="Predictions scored" value={ks.length} />
            <Stat label="Median miss" value={km(ks[Math.floor(ks.length / 2)])} color={C.teal} />
            <Stat label="Within 5 km" value={pct(ks.filter((k) => k < 5).length, ks.length, 0)} />
            <Stat label="Nights" value={res.nights.length} />
          </div>
          <div className="grid gap-5 lg:grid-cols-2">
            <Scatter pts={pts} x={xr} y={HY} logY xLabel="Days since last sighting" yLabel="Miss distance (km)" height={280} r={2.2} alpha={0.8} />
            <div className="max-h-72 overflow-auto">
              <table className="w-full text-sm whitespace-nowrap">
                <thead className="sticky top-0 bg-card"><tr className="text-left font-mono text-[10.5px] text-muted-foreground uppercase"><th className="py-1 font-normal">Object</th><th className="text-right font-normal">Ahead</th><th className="text-right font-normal">Miss</th></tr></thead>
                <tbody className="font-mono text-xs">{res.scored.map((x) => <tr key={x.track} className="border-t border-border/60"><td className="max-w-48 truncate py-1.5 font-sans text-sm">{x.name}</td><td className="pl-3 text-right">{span(x.lead)}</td><td className="pl-3 text-right">{km(x.km)}</td></tr>)}</tbody>
              </table>
            </div>
          </div>
        </div>
      )}
      {mode === "live" && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button size="sm" variant="outline" onClick={() => download("meridian-forecast.tle", l.entries.map((e) => toTle(e.el, e.tref, e.name, e.norad)).join("\n"))}><Download /> Download frozen orbits</Button>
          <span className="text-xs text-muted-foreground">Includes {l.entries.slice(0, 4).map((e) => e.name).join(", ")} and others.</span>
        </div>
      )}
    </Panel>
  );
}

/* ---------------- Catalogue ---------------- */
const KINDS = ["Payload", "Rocket body", "Debris"];
const KCOL = [C.blue, C.amber, C.coral];
export function Catalogue({ s }: { s: Summary }) {
  const q = useData("catalogue");
  return (
    <Page kicker="Catalogue" title={`${num(s.catalogueSize)} independently fitted orbits`}
      lede="These orbits were fitted using only camera observations. Names and metadata come from the public catalogue.">
      <Gate q={q}>{(rows) => <CatInner rows={rows} />}</Gate>
    </Page>
  );
}
function CatInner({ rows }: { rows: import("@/lib/orbit/data").CatRow[] }) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState(-1);
  const [sort, setSort] = useState("passes");
  const [limit, setLimit] = useState(50);
  const all = useMemo(() => rows.map((r) => ({ r, d: describe(catElements(r)) })), [rows]);
  const list = useMemo(() => {
    const t = query.trim().toLowerCase();
    const f = all.filter(({ r }) => (kind < 0 || r[2] === kind) && (!t || `${r[1]} ${r[0]} ${r[3]}`.toLowerCase().includes(t)));
    const key: Record<string, (x: (typeof all)[0]) => number> = { passes: (x) => -x.r[5], alt: (x) => x.d.alt, recent: (x) => -x.r[7], old: (x) => x.r[4] || 9999 };
    return f.sort((a, b) => key[sort](a) - key[sort](b));
  }, [all, query, kind, sort]);
  return (
    <Panel>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Input aria-label="Search catalogue" placeholder="Search name, NORAD number or country code" value={query} onChange={(e) => { setQuery(e.target.value); setLimit(50); }} className="sm:max-w-xs" />
        <Chip active={kind < 0} onClick={() => setKind(-1)}>All</Chip>
        {KINDS.map((k, i) => <Chip key={k} active={kind === i} color={KCOL[i]} onClick={() => setKind(i)}>{k} {rows.filter((r) => r[2] === i).length}</Chip>)}
        <NativeSelect label="Sort" value={sort} onChange={setSort}>
          <option value="passes">Most passes</option><option value="recent">Most recent</option><option value="alt">Lowest altitude</option><option value="old">Oldest launch</option>
        </NativeSelect>
        <Button size="sm" variant="outline" className="sm:ml-auto" disabled={!list.length} onClick={() => download("meridian-catalogue.tle", list.map(({ r }) => toTle(catElements(r), r[6], r[1], r[0])).join("\n"))}><Download /> {num(list.length)} TLEs</Button>
      </div>
      {list.length === 0 ? <p className="py-10 text-center text-sm text-muted-foreground">No orbit matches that search.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm whitespace-nowrap">
            <thead><tr className="text-right font-mono text-[10.5px] text-muted-foreground uppercase">{["Object", "NORAD", "Owner", "Launched", "Altitude", "Incl.", "Passes", "Fit", "Last seen"].map((h, i) => <th key={h} className={`px-2 py-1.5 font-normal ${i === 0 ? "text-left" : ""}`}>{h}</th>)}</tr></thead>
            <tbody className="text-right font-mono text-xs">
              {list.slice(0, limit).map(({ r, d }) => (
                <tr key={r[0]} className="border-t border-border/60 hover:bg-secondary/40">
                  <td className="px-2 py-1.5 text-left font-sans text-sm"><span className="flex items-center gap-2"><Dot color={KCOL[r[2]]} />{r[1]}</span></td>
                  <td className="px-2">{r[0]}</td><td className="px-2">{r[3] || "—"}</td><td className="px-2">{r[4] || "—"}</td><td className="px-2">{Math.round(d.alt)} km</td><td className="px-2">{d.inc.toFixed(2)}°</td><td className="px-2">{r[5]}</td><td className="px-2">{r[8]}″</td><td className="px-2">{fmtDay(r[7])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.length > limit && <div className="mt-4 text-center"><Button variant="outline" onClick={() => setLimit(limit + 100)}>Show more ({num(list.length - limit)} left)</Button></div>}
    </Panel>
  );
}

/* ---------------- Network ---------------- */
export function Network({ s }: { s: Summary }) {
  const st = [...s.stations].sort((a, b) => b.passes - a.passes);
  return (
    <Page kicker="Network & method" title="Observing stations"
      lede="Observations come from SatNOGS Optical, a volunteer network run by the Libre Space Foundation. A station is a fixed camera with a small computer, costing roughly €300–500.">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {st.map((x) => (
          <Panel key={x.id}>
            <div className="flex items-baseline justify-between"><h3 className="font-display text-xl font-semibold">{x.name}</h3><span className="text-xs text-muted-foreground">{x.country}</span></div>
            <div className="my-2 flex justify-center"><PolarSky points={x.sky} size={150} /></div>
            <div className="grid grid-cols-2 gap-2.5">
              <Field label="Passes" value={num(x.passes)} /><Field label="Nights" value={x.nights} />
              <Field label="Unidentified" value={pct(x.unknown, x.passes, 0)} /><Field label="Noise" value={`${x.noise}″`} />
              <Field label="Clock offset" value={x.clock === null ? "—" : `${x.clock > 0 ? "+" : ""}${x.clock} ms`} /><Field label="Last active" value={fmtDay(x.last)} />
            </div>
          </Panel>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">Sky plots show where each camera caught satellites. Clock offsets are measured from orbits seen by more than one station.</p>
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Method">
          <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed text-muted-foreground">
            <li>Tracks with at least 20 points over 6 seconds are cleaned with RANSAC and split where two objects were joined.</li>
            <li>Each pass gets a circular starting orbit from its direction and angular speed.</li>
            <li>Orbits use a mean-element model with Earth&apos;s equatorial bulge (J2). It stays within about 0.4 km of SGP4 over two days.</li>
            <li>Passes in the same plane are paired across every plausible number of revolutions. A pair is kept only if a third pass confirms it.</li>
            <li>Unidentified passes are matched to orbits fitted from known objects&apos; own sightings, or to the public catalogue for the last 45 days.</li>
            <li>Older orbits are compared with today&apos;s catalogue by orbital plane, which drifts slowly and predictably.</li>
          </ol>
        </Panel>
        <Panel title="Limits">
          <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-muted-foreground">
            <li>No new, previously untracked object was confirmed. Every orbit rebuilt blind matched a known object or group.</li>
            <li>The model covers near-circular orbits below about 2,600 km. Eccentric and high orbits are skipped.</li>
            <li>A satellite that manoeuvres between passes usually breaks the chain.</li>
            <li>{s.withheldChains} rebuilt orbits and {num(s.fate.withheld)} passes matched objects absent from the public catalogue. Only their count is shown.</li>
            <li>Coverage is limited to a few sites in the Netherlands and Greece, and to clear nights.</li>
            <li>Exported TLEs are fitted to the first day of each orbit and include no drag term.</li>
          </ul>
        </Panel>
      </div>
      <Panel title="Sources">
        <ul className="space-y-1.5 text-sm text-muted-foreground">
          <li>Observations: <a className="underline" href="https://optical.satnogs.org" target="_blank" rel="noreferrer">SatNOGS Optical contributors</a>, CC BY-SA 4.0.</li>
          <li>Reference orbits: Space-Track.org, 18th Space Defense Squadron, via SatNOGS Optical. Registry: CelesTrak SATCAT.</li>
          <li>Stars and constellations: <a className="underline" href="https://github.com/ofrohn/d3-celestial" target="_blank" rel="noreferrer">d3-celestial</a> by Olaf Frohn (BSD 3-Clause), using XHIP and IAU data (CC BY 4.0).</li>
          <li>Earth textures: example images from <a className="underline" href="https://github.com/vasturiano/three-globe" target="_blank" rel="noreferrer">three-globe</a>.</li>
          <li>The earlier <a className="underline" href="/desk">close-approach desk</a> is still available.</li>
        </ul>
      </Panel>
    </Page>
  );
}
