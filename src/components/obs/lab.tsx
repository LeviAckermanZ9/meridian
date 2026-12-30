"use client";

import { useDeferredValue, useMemo, useState } from "react";
import { Check, Download, Plus, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { catElements, unpack, useData, type CatRow, type PackedPass, type Summary, type TrackedObject } from "@/lib/orbit/data";
import { groupPasses, parseObservations } from "@/lib/orbit/formats";
import { toTle } from "@/lib/orbit/tle";
import { angleDeg, applyT, describe, observer, planeNormal, precession, shift, siteEcef, vecToRadec, type Vec } from "@/lib/orbit/model";
import { hypotheses, makePass, passRms, planeGap, predictError, solveSet, summarize, type Pass } from "@/lib/orbit/solve";
import { ClockBar, Globe, GlobeBoundary, useClock } from "./clock";
import type { GlobeOrbit } from "./orbit-globe";
import { C, Chip, Field, Gate, Label, NativeSelect, download, fmtTime, km, span } from "./kit";
import { SkyChart } from "./sky-chart";

type Item = { pass: Pass; label: string; truth?: string; site: string; lat: number; lon: number };

export function Lab({ s, preset }: { s: Summary; preset: string | null }) {
  const q = useData("objects");
  const open = useData("open");
  const cat = useData("catalogue");
  return <Gate q={q}>{(objects) => <Gate q={open}>{(o) => <Inner s={s} objects={objects} open={o} cat={cat.data ?? []} preset={preset} />}</Gate>}</Gate>;
}

function toItem(p: PackedPass, s: Summary, truth?: string): Item {
  const st = s.stations.find((x) => x.id === p.st)!;
  return { pass: unpack(p, s.stations), label: p.unk ?? `Track ${p.track}`, truth, site: st.name, lat: st.lat, lon: st.lon };
}

function buildPool(s: Summary, objects: TrackedObject[], open: PackedPass[], seed: TrackedObject | null): Item[] {
  if (!seed) return open.slice(0, 60).map((p) => toItem(p, s)).sort((a, b) => a.pass.t0 - b.pass.t0);
  const t1 = seed.passes[0].t0 - 86400, t2 = seed.passes[seed.passes.length - 1].t0 + 86400;
  const mine = seed.passes.slice(0, 8).map((p) => toItem(p, s, seed.id));
  const decoys: Item[] = [];
  for (const o of objects) {
    if (o.id === seed.id || (o.obj && o.obj.norad === seed.obj?.norad)) continue;
    if (Math.abs(o.orbit.alt - seed.orbit.alt) < 30 && Math.abs(o.orbit.inc - seed.orbit.inc) < 0.5) continue;
    const near = Math.abs(o.orbit.inc - seed.orbit.inc) < 6;
    for (const p of o.passes) if (p.t0 > t1 && p.t0 < t2 && (near || decoys.length < 4)) decoys.push(toItem(p, s, o.id));
  }
  for (const p of open) if (p.t0 > t1 && p.t0 < t2) decoys.push(toItem(p, s, "open"));
  const step = Math.max(1, Math.floor(decoys.length / 14));
  return [...mine, ...decoys.filter((_, i) => i % step === 0).slice(0, 14)].sort((a, b) => a.pass.t0 - b.pass.t0);
}

function Inner({ s, objects, open, cat, preset }: { s: Summary; objects: TrackedObject[]; open: PackedPass[]; cat: CatRow[]; preset: string | null }) {
  const cases = useMemo(() => {
    const good = objects.filter((o) => o.passes.length >= 4 && o.status !== "recovered");
    const pre = objects.find((o) => o.id === preset);
    return pre && !good.includes(pre) ? [pre, ...good] : good;
  }, [objects, preset]);
  const [caseId, setCaseId] = useState(preset && objects.some((o) => o.id === preset) ? preset : (cases.find((o) => o.status === "benchmark") ?? cases[0]).id);
  const [custom, setCustom] = useState<Item[] | null>(null);
  const [form, setForm] = useState<Form>({ text: "", lat: "52.83", lon: "6.38" });
  const [mode, setMode] = useState<"cases" | "paste">("cases");
  const seed = caseId === "open" ? null : objects.find((o) => o.id === caseId) ?? null;
  const pool = useMemo(() => (mode === "paste" ? custom ?? [] : buildPool(s, objects, open, seed)), [mode, custom, s, objects, open, seed]);
  return (
    <Workspace key={mode === "paste" ? `p${custom?.[0]?.pass.t0}${custom?.length}` : caseId} pool={pool} cat={cat} seed={mode === "cases" ? seed : null} s={s}
      header={
        <div className="space-y-3 border-b border-border p-3">
          <div className="flex gap-1.5">
            <Chip active={mode === "cases"} onClick={() => setMode("cases")}>Archive cases</Chip>
            <Chip active={mode === "paste"} onClick={() => setMode("paste")}>Your observations</Chip>
          </div>
          {mode === "cases" ? (
            <>
              <NativeSelect label="Case" value={caseId} onChange={setCaseId}>
                <optgroup label="Blind test (answer hidden)">
                  {cases.filter((o) => o.status === "benchmark").map((o, i) => <option key={o.id} value={o.id}>Case {i + 1} · {Math.round(o.orbit.alt)} km, {o.orbit.inc.toFixed(0)}°</option>)}
                </optgroup>
                <optgroup label="Unidentified objects">
                  {cases.filter((o) => o.status !== "benchmark").map((o) => <option key={o.id} value={o.id}>{o.title} · {o.passes.length} passes</option>)}
                </optgroup>
                <option value="open">Unsolved single passes</option>
              </NativeSelect>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {seed ? "Select passes that belong to the same object as the first one. Some entries are decoys." : "Unsolved passes. Select one to find others in the same orbital plane."}
              </p>
            </>
          ) : <PasteBox s={s} sample={cases.find((o) => o.status === "benchmark") ?? cases[0]} onLoad={setCustom} form={form} setForm={setForm} />}
        </div>
      } />
  );
}

function Workspace({ pool, cat, seed, s, header }: { pool: Item[]; cat: CatRow[]; seed: TrackedObject | null; s: Summary; header: React.ReactNode }) {
  const first = pool.find((i) => (seed ? i.truth === seed.id : !!i.pass.el)) ?? pool[0];
  const [chosen, setChosen] = useState<string[]>(first ? [first.pass.id] : []);
  const [solIdx, setSolIdx] = useState(0);
  const [reveal, setReveal] = useState(false);
  const c = useClock(first?.pass.t0 ?? s.end, 120);
  const deferred = useDeferredValue(chosen);
  const sel = useMemo(() => pool.filter((i) => deferred.includes(i.pass.id)), [pool, deferred]);
  const sols = useMemo(() => solveSet(sel.map((i) => i.pass)), [sel]);
  const sol = sols[Math.min(solIdx, sols.length - 1)];
  const anchor = sel[0];

  const ghosts = useMemo<GlobeOrbit[]>(() => {
    if (!anchor || sel.length !== 1) return [];
    const h = hypotheses(anchor.pass, 0.06, 2);
    const step = Math.max(1, Math.floor(h.length / 70));
    return h.filter((_, i) => i % step === 0).map((x, i) => ({ id: String(i), el: x.el, tref: anchor.pass.t0, color: C.blue }));
  }, [anchor, sel.length]);
  const focus = useMemo<GlobeOrbit | null>(() => (sol ? { id: "f", el: sol.el, tref: sol.tref, color: sel.length > 1 ? C.amber : C.teal } : null), [sol, sel.length]);
  const sightings = useMemo(() => (sol ? sel.map((i) => ({ id: i.pass.id, t: i.pass.t0, lat: i.lat, lon: i.lon, el: sol.el, tref: sol.tref, color: C.amber, active: true })) : []), [sel, sol]);
  const look = useMemo(() => (first ? observer(siteEcef(first.lat, first.lon), first.pass.t0).r : null), [first]);

  const rows = useMemo(() => pool.map((i) => {
    if (!anchor || i === anchor) return { i, gap: 0, hint: null as string | null, good: false };
    const gap = planeGap(anchor.pass, i.pass);
    if (sol && sel.length >= 2) {
      const e = predictError(sol.el, sol.tref, i.pass);
      if (e.front && Math.abs(e.along) < 60 && Math.abs(e.cross) < 1.5) return { i, gap, hint: `${e.along >= 0 ? "+" : ""}${e.along.toFixed(1)} s`, good: Math.abs(e.along) < 15 && Math.abs(e.cross) < 0.6 };
    }
    return { i, gap, hint: Number.isFinite(gap) ? `${gap.toFixed(1)}° off plane` : "no fit", good: gap < 1 };
  }), [pool, anchor, sol, sel.length]);

  const matches = useMemo(() => {
    if (!sol || sel.length < 2) return [];
    return cat.map((r) => {
      const el = shift(catElements(r), sol.tref - r[6]);
      return { r, gap: angleDeg(planeNormal(el), planeNormal(sol.el)), da: el[0] - sol.el[0] };
    }).filter((m) => m.gap < 1.5 && Math.abs(m.da) < 40).sort((a, b) => a.gap + Math.abs(a.da) / 20 - b.gap - Math.abs(b.da) / 20).slice(0, 4);
  }, [sol, sel.length, cat]);

  const toggle = (id: string) => {
    setSolIdx(0);
    setChosen((ch) => (ch.includes(id) ? ch.filter((x) => x !== id) : [...ch, id]));
  };
  const auto = () => {
    const cost = (r: (typeof rows)[0]) => r.gap + Math.abs((r.i.pass.el?.[0] ?? 0) - (anchor?.pass.el?.[0] ?? 0)) / 50;
    const next = rows.filter((r) => r.good && !chosen.includes(r.i.pass.id)).sort((a, b) => cost(a) - cost(b))[0];
    if (next) toggle(next.i.pass.id);
  };
  const d = sol ? describe(sol.el) : null;
  const verdict = !sol ? "No orbit fits" : sel.length === 1 ? "Single-pass estimate" : sol.rms > 0.06 ? "Inconsistent passes" : sel.length === 2 ? "Candidate orbit" : "Confirmed orbit";
  const vcol = !sol ? C.coral : sel.length === 1 ? C.blue : sol.rms > 0.06 ? C.coral : sel.length === 2 ? C.teal : C.amber;
  const wrong = seed ? sel.filter((i) => i.truth !== seed.id).length : 0;
  const overlays = useMemo(() => (sol ? [{ el: sol.el, tref: sol.tref, color: vcol, label: "Your orbit" }] : []), [sol, vcol]);

  return (
    <div className="flex flex-col lg:grid lg:h-[calc(100dvh-3.5rem)] lg:grid-cols-[340px_1fr_360px]">
      <aside className="flex min-h-0 flex-col border-border lg:border-r">
        {header}
        {pool.length > 0 && (
          <div className="flex items-center justify-between px-3 py-2">
            <Label>{chosen.length} of {pool.length} selected</Label>
            <Button size="xs" variant="outline" onClick={auto} disabled={!rows.some((r) => r.good && !chosen.includes(r.i.pass.id))}><Sparkles /> Add best match</Button>
          </div>
        )}
        <ul className="max-h-80 min-h-0 flex-1 overflow-y-auto lg:max-h-none">
          {rows.map(({ i, hint, good }) => {
            const on = chosen.includes(i.pass.id);
            const dd = i.pass.el ? describe(i.pass.el) : null;
            return (
              <li key={i.pass.id}>
                <button type="button" aria-pressed={on} onClick={() => { toggle(i.pass.id); c.seek(i.pass.t0); }}
                  className={`flex w-full items-center gap-2.5 border-t border-border/60 px-3 py-2 text-left hover:bg-secondary/60 ${on ? "bg-secondary" : ""}`}>
                  <span className={`grid size-5 shrink-0 place-items-center rounded border ${on ? "border-primary bg-primary text-primary-foreground" : "border-input text-muted-foreground"}`}>{on ? <Check className="size-3.5" /> : <Plus className="size-3" />}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-mono text-xs">{fmtTime(i.pass.t0).replace(" UTC", "")} · {i.site}</span>
                    <span className="block truncate font-mono text-[11px] text-muted-foreground">{dd ? `${Math.round(dd.alt)} km · ${dd.inc.toFixed(2)}°` : "no circular orbit"}{reveal && seed ? (i.truth === seed.id ? " · same object" : " · decoy") : ""}</span>
                  </span>
                  {!on && hint && <span className="font-mono text-[11px] whitespace-nowrap" style={{ color: good ? C.teal : C.grey }}>{hint}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      </aside>
      <div className="relative h-[46dvh] min-h-80 bg-[radial-gradient(ellipse_at_center,#0d1624_0%,#05070b_70%)] max-lg:order-first lg:h-auto">
        <GlobeBoundary><Globe clock={c.clock} focus={focus} ghosts={ghosts} sightings={sightings} look={look} /></GlobeBoundary>
        <div className="pointer-events-none absolute top-3 left-3 max-w-sm">
          <Label>Orbit solver</Label>
          <div className="font-display text-2xl font-semibold" style={{ color: vcol }}>{pool.length ? verdict : "Waiting for observations"}</div>
          <div className="text-xs text-muted-foreground">
            {sel.length === 1 ? `Blue lines show ${ghosts.length} orbits consistent with this pass. Add another pass to narrow them down.` : sel.length === 2 ? "Add a third pass to confirm this solution." : sel.length > 2 ? `Fitted in your browser to ${sel.length} passes.` : "Select a pass to begin."}
          </div>
        </div>
        <div className="pointer-events-none absolute inset-x-3 bottom-3 flex justify-center"><ClockBar c={c} /></div>
      </div>
      <aside className="min-h-0 space-y-5 overflow-y-auto border-border p-4 lg:border-l">
        {!sol || !d ? (
          <p className="text-sm text-muted-foreground">{sel.length > 1 ? "No low orbit connects these passes. They are probably different objects. Remove one and try again." : "Choose a pass from the list to compute its orbit."}</p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-card p-3">
              <Field label="Altitude" value={`${d.alt.toFixed(1)} km`} />
              <Field label="Inclination" value={`${d.inc.toFixed(3)}°`} />
              <Field label="Period" value={`${d.periodMin.toFixed(3)} min`} />
              <Field label="Eccentricity" value={d.ecc.toFixed(4)} />
              <Field label="Ascending node" value={`${d.node.toFixed(2)}°`} />
              <Field label="Fit error" value={sel.length > 1 ? `${(sol.rms * 3600).toFixed(0)}″` : "needs 2 passes"} />
            </div>
            {sols.length > 1 && (
              <div>
                <Label className="mb-2">Revolution counts tried</Label>
                <div className="flex flex-wrap gap-1.5">
                  {sols.map((x, i) => <Chip key={x.revs} active={x === sol} onClick={() => setSolIdx(i)}>{x.revs} revs · {(x.rms * 3600).toFixed(0)}″</Chip>)}
                </div>
              </div>
            )}
            {sel.length > 1 && (
              <div>
                <Label className="mb-2">Residuals per pass</Label>
                <ul className="space-y-1">
                  {sel.map((i) => {
                    const r = passRms(sol.el, sol.tref, i.pass) * 3600;
                    return (
                      <li key={i.pass.id} className="flex items-center gap-2 font-mono text-[11px]">
                        <span className="w-24 shrink-0 text-muted-foreground">+{span(i.pass.t0 - sel[0].pass.t0)}</span>
                        <span className="h-1.5 flex-1 rounded bg-muted"><span className="block h-full rounded" style={{ width: `${Math.min(100, r / 3)}%`, background: r < 120 ? C.teal : C.coral }} /></span>
                        <span className="w-12 text-right">{r.toFixed(0)}″</span>
                        <button type="button" aria-label="Remove pass" onClick={() => toggle(i.pass.id)} className="text-muted-foreground hover:text-foreground"><X className="size-3.5" /></button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            {sel.length === 1 && anchor && <Admissible pass={anchor.pass} />}
            {anchor && <SkyChart pass={sel[sel.length - 1].pass} overlays={overlays} fov={16} height={200} />}
            {sel.length >= 2 && (
              <div>
                <Label className="mb-2">Known objects in this plane</Label>
                {matches.length ? (
                  <ul className="space-y-1 font-mono text-xs">{matches.map((m) => <li key={m.r[0]} className="flex justify-between gap-2"><span className="truncate">{m.r[1]}</span><span className="shrink-0 text-muted-foreground">{m.gap.toFixed(2)}° · {m.da > 0 ? "+" : ""}{m.da.toFixed(0)} km</span></li>)}</ul>
                ) : <p className="text-sm text-muted-foreground">None of the {cat.length} orbits in the optical catalogue share this plane.</p>}
              </div>
            )}
            {seed && (
              <div className="rounded-lg border border-border p-3 text-sm">
                {reveal ? (
                  <p>{wrong === 0 ? `All ${sel.length} selected passes belong to ${seed.title}.` : `${wrong} of the ${sel.length} selected passes are decoys. The target was ${seed.title}.`}
                    {sel.length > 1 && ` Your altitude is ${km(Math.abs(d.alt - seed.orbit.alt))} from the full solution.`}</p>
                ) : <Button size="sm" variant="outline" onClick={() => setReveal(true)}>Check my answer</Button>}
              </div>
            )}
            <Button variant="outline" onClick={() => download("meridian-solution.tle", toTle(sol.el, sol.tref, "MERIDIAN SOLUTION"))}><Download /> Download TLE</Button>
          </>
        )}
      </aside>
    </div>
  );
}

function Admissible({ pass }: { pass: Pass }) {
  const h = useMemo(() => hypotheses(pass, 0.08, 1), [pass]);
  if (!h.length) return null;
  const xs = h.map((x) => x.rho), ys = h.map((x) => x.rd);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const X = (v: number) => 36 + ((v - x0) / (x1 - x0 || 1)) * 270, Y = (v: number) => 140 - ((v - y0) / (y1 - y0 || 1)) * 128;
  return (
    <div>
      <Label className="mb-1">Admissible region</Label>
      <p className="mb-2 text-xs text-muted-foreground">Each dot is a range and range rate that gives a bound orbit for this pass.</p>
      <svg viewBox="0 0 320 165" className="w-full" role="img" aria-label="Admissible region chart">
        {h.map((x, i) => { const e = Math.hypot(x.el[4], x.el[5]); return <circle key={i} cx={X(x.rho)} cy={Y(x.rd)} r={2.2} fill={e < 0.01 ? C.amber : e < 0.04 ? C.teal : C.blue} opacity={0.8} />; })}
        <text x="170" y="160" textAnchor="middle" fontSize="10" fill="#93a4b8">distance {Math.round(x0)}–{Math.round(x1)} km</text>
        <text x="12" y="76" textAnchor="middle" fontSize="10" fill="#93a4b8" transform="rotate(-90 12 76)">range rate km/s</text>
        <text x="32" y="16" textAnchor="end" fontSize="9" fill="#93a4b8">{y1.toFixed(1)}</text>
        <text x="32" y="140" textAnchor="end" fontSize="9" fill="#93a4b8">{y0.toFixed(1)}</text>
      </svg>
    </div>
  );
}

function sampleText(o: TrackedObject) {
  const M = precession(o.tref);
  return "# time (UTC), right ascension (deg), declination (deg)\n" + o.passes.filter((p) => p.st === o.passes[0].st).slice(0, 4)
    .flatMap((p) => p.ts.map((t, i) => { const [ra, dec] = vecToRadec(applyT(M, p.us[i])); return `${new Date((p.t0 + t) * 1000).toISOString()}, ${ra.toFixed(5)}, ${dec.toFixed(5)}`; })).join("\n");
}

type Form = { text: string; lat: string; lon: string };
function PasteBox({ s, sample, onLoad, form, setForm }: { s: Summary; sample: TrackedObject; onLoad: (i: Item[]) => void; form: Form; setForm: (f: Form) => void }) {
  const { text, lat, lon } = form;
  const setText = (v: string) => setForm({ ...form, text: v });
  const setLat = (v: string) => setForm({ ...form, lat: v });
  const setLon = (v: string) => setForm({ ...form, lon: v });
  const [err, setErr] = useState("");
  const run = (src = text, la = lat, lo = lon) => {
    const a = Number(la), b = Number(lo);
    if (!la.trim() || !lo.trim() || !(Math.abs(a) <= 90) || !(Math.abs(b) <= 180)) return setErr("Enter a latitude between −90 and 90 and a longitude between −180 and 180.");
    const { obs, skipped } = parseObservations(src);
    if (!obs.length) return setErr(skipped ? `None of the ${skipped} lines could be read. Use IOD lines or "time, RA, Dec" rows.` : "Paste some observations first.");
    const groups = groupPasses(obs).filter((g) => g.length >= 3 && g[g.length - 1].t - g[0].t >= 2);
    if (!groups.length) return setErr("Each pass needs at least three observations spread over two seconds or more.");
    setErr("");
    onLoad(groups.slice(0, 30).map((g, k) => {
      const f = summarize(g.map((o) => o.t), g.map((o) => o.u));
      const pick = Array.from({ length: Math.min(10, g.length) }, (_, i) => g[Math.round((i * (g.length - 1)) / (Math.min(10, g.length) - 1))]);
      return { pass: makePass(`u${k}`, { lat: a, lon: b }, f.t0, f.u, f.du, pick.map((o) => o.t), pick.map((o) => o.u as Vec)), label: `Pass ${k + 1}`, site: "Your site", lat: a, lon: b };
    }));
  };
  const fill = () => {
    const st = s.stations.find((x) => x.id === sample.passes[0].st)!;
    const t = sampleText(sample);
    setForm({ text: t, lat: String(st.lat), lon: String(st.lon) });
    run(t, String(st.lat), String(st.lon));
  };
  const inp = "h-8 w-full rounded-lg border border-input bg-input/30 px-2 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/50";
  return (
    <div className="space-y-2">
      <textarea aria-label="Observations" value={text} onChange={(e) => setText(e.target.value)} rows={5} spellCheck={false}
        placeholder={"2026-11-20T18:02:11Z, 148.94, 75.62\nor IOD lines"} className={`${inp} h-auto py-1.5`} />
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-muted-foreground">Latitude<input className={inp} value={lat} onChange={(e) => setLat(e.target.value)} inputMode="decimal" /></label>
        <label className="text-xs text-muted-foreground">Longitude<input className={inp} value={lon} onChange={(e) => setLon(e.target.value)} inputMode="decimal" /></label>
      </div>
      {err && <p role="alert" className="text-xs text-destructive">{err}</p>}
      <div className="flex gap-2">
        <Button size="sm" onClick={() => run()}>Solve</Button>
        <Button size="sm" variant="outline" onClick={fill}>Load an example</Button>
      </div>
    </div>
  );
}
