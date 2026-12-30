"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Download, FlaskConical, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { unpack, useData, type Station, type Summary, type TrackedObject } from "@/lib/orbit/data";
import { toTle } from "@/lib/orbit/tle";
import { observer, siteEcef, type Vec } from "@/lib/orbit/model";
import { compass, predictPasses, type Site } from "@/lib/orbit/predict";
import { ClockBar, Globe, GlobeBoundary, useClock } from "./clock";
import type { GlobeOrbit } from "./orbit-globe";
import { C, Chip, Dot, Field, Gate, Label, NativeSelect, ROLE_COLOR, STATUS, download, fmtDay, fmtTime, km, num, span } from "./kit";
import { PolarSky, SkyChart, type Overlay } from "./sky-chart";

type Filter = "all" | TrackedObject["status"];
const HOW: Record<string, string> = {
  optical: "Matched to an orbit fitted from this object's other sightings",
  catalogue: "Matched to the public catalogue after sliding it along its track",
  plane: "Only one public object shares this orbital plane",
};

export function Explorer({ s, selected, onSelect, onLab }: { s: Summary; selected: string | null; onSelect: (id: string | null) => void; onLab: (id: string) => void }) {
  const q = useData("objects");
  return <Gate q={q}>{(objects) => <Inner s={s} objects={objects} selected={selected} onSelect={onSelect} onLab={onLab} />}</Gate>;
}

function Inner({ s, objects, selected, onSelect, onLab }: { s: Summary; objects: TrackedObject[]; selected: string | null; onSelect: (id: string | null) => void; onLab: (id: string) => void }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [passIdx, setPassIdx] = useState(0);
  const obj = objects.find((o) => o.id === selected) ?? null;
  const c = useClock(obj ? obj.passes[0].t0 : s.end - 3600, 120, undefined, !obj);
  const counts = useMemo(() => {
    const m: Record<string, number> = { all: objects.length };
    for (const o of objects) m[o.status] = (m[o.status] ?? 0) + 1;
    return m;
  }, [objects]);
  const list = useMemo(() => {
    const t = query.trim().toLowerCase();
    return objects.filter((o) => (filter === "all" || o.status === filter) && (!t || `${o.title} ${o.obj?.norad ?? ""} ${o.obj?.kind ?? ""} ${o.fleet ?? ""}`.toLowerCase().includes(t)));
  }, [objects, filter, query]);

  const select = (id: string | null) => {
    const o = objects.find((x) => x.id === id);
    if (o) {
      const i = Math.max(0, o.passes.findIndex((p) => p.role !== "known"));
      setPassIdx(i);
      c.seek(o.passes[i].t0);
      c.setPlaying(false);
    } else c.setPlaying(true);
    onSelect(id);
    window.scrollTo(0, 0);
  };

  const orbits = useMemo<GlobeOrbit[]>(() => (obj ? [] : list.slice(0, 160).map((o) => ({ id: o.id, el: o.el, tref: o.tref, color: STATUS[o.status].color }))), [list, obj]);
  const focus = useMemo<GlobeOrbit | null>(() => (obj ? { id: obj.id, el: obj.el, tref: obj.tref, color: STATUS[obj.status].color } : null), [obj]);
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const ul = listRef.current;
    const row = ul?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!ul || !row) return;
    const top = row.getBoundingClientRect().top - ul.getBoundingClientRect().top + ul.scrollTop;
    if (top < ul.scrollTop || top + row.offsetHeight > ul.scrollTop + ul.clientHeight) ul.scrollTop = top - ul.clientHeight / 3;
  }, [selected]);
  const st = (id: number) => s.stations.find((x) => x.id === id)!;
  const idx = obj ? Math.min(passIdx, obj.passes.length - 1) : 0;
  const sightings = useMemo(
    () => obj?.passes.map((p, i) => {
      const x = s.stations.find((y) => y.id === p.st)!;
      return { id: p.id, t: p.t0, lat: x.lat, lon: x.lon, el: obj.el, tref: obj.tref, color: ROLE_COLOR[p.role], active: i === idx };
    }),
    [obj, idx, s.stations],
  );
  const sites = useMemo(() => s.stations.map((x) => ({ id: x.id, lat: x.lat, lon: x.lon, active: !!obj && obj.passes.some((p) => p.st === x.id) })), [s.stations, obj]);
  const look = useMemo<Vec | null>(() => {
    if (!obj) return null;
    const p = obj.passes[0];
    const x = s.stations.find((y) => y.id === p.st)!;
    return observer(siteEcef(x.lat, x.lon), p.t0).r;
  }, [obj, s.stations]);

  return (
    <div className="flex flex-col lg:grid lg:h-[calc(100dvh-3.5rem)] lg:grid-cols-[320px_1fr_400px]">
      <aside className={`order-2 flex min-h-0 flex-col border-border lg:order-1 lg:border-r ${obj ? "max-lg:hidden" : ""}`}>
        <div className="space-y-3 border-b border-border p-3">
          <div className="relative">
            <Search className="absolute top-2 left-2.5 size-4 text-muted-foreground" />
            <Input aria-label="Search objects" placeholder="Search name, number or type" className="pl-8" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Chip active={filter === "all"} onClick={() => setFilter("all")}>All {counts.all}</Chip>
            {(Object.keys(STATUS) as TrackedObject["status"][]).map((k) => (
              <Chip key={k} active={filter === k} color={STATUS[k].color} onClick={() => setFilter(k)}>{STATUS[k].label} {counts[k] ?? 0}</Chip>
            ))}
          </div>
        </div>
        <ul ref={listRef} className="min-h-0 flex-1 overflow-y-auto">
          {list.length === 0 && <li className="p-6 text-center text-sm text-muted-foreground">No object matches “{query}”.</li>}
          {list.map((o) => (
            <li key={o.id}>
              <button type="button" onClick={() => select(o.id)} aria-current={o.id === selected}
                className={`flex w-full items-center gap-3 border-b border-border/60 px-3 py-2.5 text-left transition-colors hover:bg-secondary/60 ${o.id === selected ? "bg-secondary" : ""}`}>
                <Dot color={STATUS[o.status].color} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{o.title}</div>
                  <div className="truncate font-mono text-[11px] text-muted-foreground">
                    {Math.round(o.orbit.alt)} km · {o.orbit.inc.toFixed(1)}° · {fmtDay(o.passes[0].t0)}
                  </div>
                </div>
                <div className="text-right font-mono text-[11px] text-muted-foreground">
                  <div className="text-foreground">{o.passes.length}</div>
                  {o.passes.length === 1 ? "pass" : "passes"}
                </div>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      <div className="relative order-1 h-[46dvh] min-h-80 bg-[radial-gradient(ellipse_at_center,#0d1624_0%,#05070b_70%)] lg:order-2 lg:h-auto">
        <GlobeBoundary>
          <Globe clock={c.clock} orbits={orbits} focus={focus} sightings={sightings} sites={sites} look={look} onPick={select} />
        </GlobeBoundary>
        <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-start justify-between gap-2">
          <div className="max-w-xs rounded-lg bg-background/70 px-3 py-2 backdrop-blur-sm">
            <Label>{obj ? STATUS[obj.status].label : "Independent orbits"}</Label>
            <div className="font-display text-2xl leading-tight font-semibold">{obj ? obj.title : `${num(Math.min(160, list.length))} orbits on screen`}</div>
            <div className="text-xs text-muted-foreground">{obj ? "Each spoke joins a camera to where it saw the object." : "Pick a point or a row. Altitude is stretched 2.2×."}</div>
          </div>
        </div>
        <div className="pointer-events-none absolute inset-x-3 bottom-3 flex justify-center"><ClockBar c={c} /></div>
      </div>

      <aside className="order-3 min-h-0 overflow-y-auto border-border lg:order-3 lg:border-l">
        {obj ? (
          <Detail key={obj.id} o={obj} stations={s.stations} idx={idx} st={st}
            onPass={(i) => { setPassIdx(i); c.seek(obj.passes[i].t0); }}
            onClose={() => select(null)} onLab={() => onLab(obj.id)} />
        ) : (
          <Intro s={s} objects={objects} onSelect={select} />
        )}
      </aside>
    </div>
  );
}

function Intro({ s, objects, onSelect }: { s: Summary; objects: TrackedObject[]; onSelect: (id: string) => void }) {
  const picks = [
    objects.find((o) => o.status === "linked"),
    objects.find((o) => o.status === "linked" && o.verdict === "identified" && !o.obj?.fleet) ?? objects.find((o) => o.verdict === "identified"),
    objects.find((o) => o.status === "recovered" && o.obj?.kind === "rocket body"),
    objects.find((o) => o.status === "benchmark"),
  ].filter((o): o is TrackedObject => !!o);
  const rows: [string, string, string][] = [
    [STATUS.linked.color, STATUS.linked.label, "Unidentified passes from different nights linked into one orbit."],
    [STATUS.recovered.color, STATUS.recovered.label, "Unidentified passes matched to a known object."],
    [STATUS.benchmark.color, STATUS.benchmark.label, "Known satellites recovered with their identities hidden, used for validation."],
  ];
  return (
    <div className="space-y-6 p-5">
      <div>
        <h2 className="font-display text-2xl font-semibold">Object categories</h2>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
          {num(s.passes.unknown)} usable passes were unidentified in the source data.
        </p>
      </div>
      <ul className="space-y-3">
        {rows.map(([col, t, d]) => (
          <li key={t} className="flex gap-3 text-sm">
            <span className="mt-1.5"><Dot color={col} /></span>
            <div><div className="font-medium">{t}</div><div className="text-muted-foreground">{d}</div></div>
          </li>
        ))}
      </ul>
      <div>
        <Label className="mb-2">Examples</Label>
        <div className="space-y-1.5">
          {picks.map((o) => (
            <button key={o.id} type="button" onClick={() => onSelect(o.id)} className="flex w-full items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-left text-sm hover:bg-secondary">
              <span className="flex min-w-0 items-center gap-2"><Dot color={STATUS[o.status].color} /><span className="truncate">{o.title}</span></span>
              <span className="font-mono text-xs text-muted-foreground">{o.passes.length} passes</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

const EXTRA_SITES: Site[] = [
  { id: "blr", name: "Bengaluru", lat: 12.97, lon: 77.59, h: 900 },
  { id: "del", name: "New Delhi", lat: 28.61, lon: 77.21, h: 220 },
  { id: "lon", name: "London", lat: 51.51, lon: -0.13 },
  { id: "nyc", name: "New York", lat: 40.71, lon: -74.0 },
];

function Detail({ o, stations, idx, st, onPass, onClose, onLab }: { o: TrackedObject; stations: Station[]; idx: number; st: (id: number) => Station; onPass: (i: number) => void; onClose: () => void; onLab: () => void }) {
  const [zoom, setZoom] = useState(false);
  const [test, setTest] = useState(false);
  const p = o.passes[idx];
  const pass = useMemo(() => unpack(p, stations), [p, stations]);
  const color = STATUS[o.status].color;
  const testing = test && !!o.hold && idx === o.passes.length - 1;
  const overlays = useMemo<Overlay[]>(() => (testing && o.hold
    ? [{ el: o.hold.el, tref: o.hold.tref, color: C.coral, label: `Predicted ${span(o.hold.lead * 3600)} earlier`, dashed: true }]
    : [{ el: o.el, tref: o.tref, color, label: "Fitted orbit" }]), [o, testing, color]);
  const arc = (p.dur * pass.rate * 180) / Math.PI;
  const fov = zoom ? 3 : Math.max(8, Math.min(40, Math.round(arc * 1.6)));
  const t1 = o.passes[0].t0, t2 = o.passes[o.passes.length - 1].t0;
  const recovered = o.passes.filter((x) => x.role === "recovered").length;
  const why = o.status === "linked"
    ? o.verdict === "identified" ? HOW[o.how ?? "plane"] : o.verdict === "family" ? `${o.ncand} public objects share this plane, so only the group can be named.` : "Nothing in the public catalogue shares this plane."
    : o.status === "recovered" ? `${recovered} unidentified ${recovered === 1 ? "pass" : "passes"} joined to this object. ${HOW[o.passes.find((x) => x.how)?.how ?? "optical"]}.`
    : "These passes were linked with the identity hidden. All of them belong to this object.";

  return (
    <div className="space-y-5 p-4">
      <div>
        <div className="flex items-center justify-between">
          <Button variant="ghost" size="sm" className="-ml-2" onClick={onClose}><ArrowLeft /> All objects</Button>
          <span className="font-mono text-[11px] tracking-wider uppercase" style={{ color }}>{STATUS[o.status].label}</span>
        </div>
        <h2 className="mt-2 font-display text-3xl leading-tight font-semibold">{o.title}</h2>
        {o.obj && <div className="font-mono text-xs text-muted-foreground">NORAD {o.obj.norad} · {o.obj.kind}{o.obj.owner ? ` · ${o.obj.owner}` : ""}{o.obj.year ? ` · launched ${o.obj.year}` : ""}</div>}
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{why}</p>
      </div>

      <div className="grid grid-cols-3 gap-3 rounded-lg border border-border bg-card p-3">
        <Field label="Altitude" value={`${Math.round(o.orbit.alt)} km`} />
        <Field label="Inclination" value={`${o.orbit.inc.toFixed(2)}°`} />
        <Field label="Period" value={`${o.orbit.period.toFixed(2)} min`} />
        <Field label="Range (km)" value={`${o.orbit.perigee}–${o.orbit.apogee}`} />
        <Field label="Fit error" value={`${Math.round(o.rms)}″`} />
        <Field label="Span" value={t2 > t1 ? span(t2 - t1) : "one pass"} />
      </div>
      {o.single && <p className="text-xs text-muted-foreground">Only one pass is available, so this orbit is the catalogue orbit shifted along its track.</p>}

      <div>
        <div className="mb-2 flex items-center justify-between">
          <Label>Seen from {st(p.st).name}</Label>
          <div className="flex gap-1">
            <Chip active={!zoom} onClick={() => setZoom(false)}>Wide</Chip>
            <Chip active={zoom} onClick={() => setZoom(true)}>Zoom</Chip>
          </div>
        </div>
        <SkyChart pass={pass} overlays={overlays} fov={fov} />
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-muted-foreground">
          <span>{fmtTime(p.t0)}</span><span>{p.n} points</span><span>{p.dur.toFixed(0)} s</span>
          {p.along !== undefined && <span>Δt {p.along >= 0 ? "+" : ""}{p.along.toFixed(2)} s</span>}
          {p.cross !== undefined && <span>cross {Math.round(p.cross)}″</span>}
        </div>
        {(p.split || p.catOffset !== undefined || p.advisory || p.unk) && (
          <div className="mt-2 space-y-1 text-xs text-muted-foreground">
            {p.unk && <div><a className="font-mono underline decoration-border underline-offset-2 hover:text-foreground" href={`https://optical.satnogs.org/tracks/${p.track}`} target="_blank" rel="noreferrer">{p.unk}</a></div>}
            {p.split && <div>This pass was split out of a track containing more than one object.</div>}
            {p.catOffset !== undefined && <div>Today&apos;s catalogue puts it {Math.abs(p.catOffset).toFixed(1)} s {p.catOffset > 0 ? "early" : "late"}.</div>}
            {p.advisory && <div>Station Suggested by station: {p.advisory}.</div>}
          </div>
        )}
      </div>

      {o.hold && (
        <div className="rounded-lg border border-border p-3">
          <Label>Prediction test</Label>
          <p className="mt-1.5 text-sm leading-relaxed">
            Fitted to the first {o.hold.n} passes only, the orbit predicted the last one <b>{span(o.hold.lead * 3600)}</b> ahead and missed by <b style={{ color: C.coral }}>{km(o.hold.km)}</b> ({Math.abs(o.hold.along).toFixed(2)} s).
          </p>
          <Button size="sm" variant="outline" className="mt-2" onClick={() => { if (testing) setTest(false); else { setTest(true); setZoom(true); onPass(o.passes.length - 1); } }}>
            {testing ? "Show fitted orbit" : "Show prediction on the sky"}
          </Button>
        </div>
      )}

      <div>
        <Label className="mb-2">Passes</Label>
        {t2 > t1 && (
          <div className="relative mb-3 h-6">
            <div className="absolute inset-x-0 top-3 h-px bg-border" />
            {o.passes.map((x, i) => (
              <button key={x.id} type="button" aria-label={`Pass ${i + 1}`} onClick={() => onPass(i)}
                className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-background"
                style={{ left: `${3 + (94 * (x.t0 - t1)) / (t2 - t1)}%`, width: i === idx ? 14 : 9, height: i === idx ? 14 : 9, background: ROLE_COLOR[x.role] }} />
            ))}
          </div>
        )}
        <ol className="max-h-56 overflow-y-auto rounded-lg border border-border">
          {o.passes.map((x, i) => (
            <li key={x.id}>
              <button type="button" onClick={() => onPass(i)} className={`flex w-full items-center gap-2 px-2.5 py-1.5 text-left font-mono text-[11.5px] hover:bg-secondary/60 ${i === idx ? "bg-secondary" : ""}`}>
                <Dot color={ROLE_COLOR[x.role]} />
                <span className="flex-1 truncate">{fmtTime(x.t0).replace(" UTC", "")}</span>
                <span className="truncate text-muted-foreground">{st(x.st).name}</span>
                <span className="w-10 text-right text-muted-foreground">{Math.round(x.rms ?? 0)}″</span>
              </button>
            </li>
          ))}
        </ol>
        {o.status === "recovered" && <div className="mt-1.5 flex gap-4 text-xs text-muted-foreground"><span className="flex items-center gap-1.5"><Dot color={C.grey} />Already known</span><span className="flex items-center gap-1.5"><Dot color={C.teal} />Identified here</span></div>}
      </div>

      {o.cmp && !o.single && (
        <div>
          <Label className="mb-2">Against today&apos;s public catalogue</Label>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Plane offset" value={`${o.cmp.dplane.toFixed(2)}°`} />
            <Field label="Altitude diff" value={`${o.cmp.da > 0 ? "+" : ""}${o.cmp.da.toFixed(1)} km`} />
            <Field label="Catalogue age" value={`${Math.round(o.cmp.age)} d later`} />
          </div>
        </div>
      )}

      {o.cands && o.cands.length > 1 && (
        <div>
          <Label className="mb-2">Candidates in this plane</Label>
          <table className="w-full font-mono text-[11.5px]">
            <thead className="text-muted-foreground"><tr><th className="text-left font-normal">Object</th><th className="text-right font-normal">Δ node</th><th className="text-right font-normal">Δ alt</th></tr></thead>
            <tbody>{o.cands.map((x) => <tr key={x.norad} className="border-t border-border/60"><td className="max-w-44 truncate py-1">{x.name}</td><td className="text-right">{x.dO.toFixed(2)}°</td><td className="text-right">{x.da.toFixed(1)} km</td></tr>)}</tbody>
          </table>
        </div>
      )}

      {!o.single && <NextPasses o={o} stations={stations} />}

      <div className="flex flex-wrap gap-2 pb-2">
        <Button onClick={onLab}><FlaskConical /> Open in solver</Button>
        <Button variant="outline" onClick={() => download(`${o.id}.tle`, toTle(o.el, o.tref, o.title, o.obj?.norad))}><Download /> TLE</Button>
      </div>
    </div>
  );
}

function NextPasses({ o, stations }: { o: TrackedObject; stations: Station[] }) {
  const sites: Site[] = useMemo(() => [...stations.filter((x) => x.passes > 500 || x.id === o.passes[0].st).map((x) => ({ id: String(x.id), name: x.name, lat: x.lat, lon: x.lon, h: x.h })), ...EXTRA_SITES], [stations, o]);
  const [site, setSite] = useState(String(o.passes[o.passes.length - 1].st));
  const [sel, setSel] = useState(0);
  const from = o.passes[o.passes.length - 1].t0 + 1800;
  const passes = useMemo(() => predictPasses(o.el, o.tref, sites.find((x) => x.id === site) ?? sites[0], from, 36, 20).slice(0, 6), [o, sites, site, from]);
  const cur = passes[Math.min(sel, passes.length - 1)];
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <Label>Next passes after last sighting</Label>
        <NativeSelect label="Observer site" value={site} onChange={(v) => { setSite(v); setSel(0); }}>
          {sites.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </NativeSelect>
      </div>
      {cur ? (
        <div className="flex items-center gap-2">
          <PolarSky path={cur.path} size={130} />
          <ul className="min-w-0 flex-1">
            {passes.map((x, i) => (
              <li key={x.start}>
                <button type="button" onClick={() => setSel(i)} className={`flex w-full justify-between gap-1 rounded px-1.5 py-1 font-mono text-[11px] ${x === cur ? "bg-secondary" : "hover:bg-secondary/50"}`}>
                  <span className="truncate">{fmtTime(x.peak).replace(" UTC", "")}</span>
                  <span style={{ color: x.visible ? C.amber : undefined }} className={x.visible ? "" : "text-muted-foreground"}>{Math.round(x.maxEl)}° {compass(x.azStart)}→{compass(x.azEnd)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : <p className="text-sm text-muted-foreground">No pass above 20° in the following 36 hours.</p>}
      <p className="mt-1 text-[11px] text-muted-foreground">Times in UTC. Amber marks passes visible to the eye: sunlit object, dark sky.</p>
    </div>
  );
}
