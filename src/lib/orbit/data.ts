"use client";

import { useEffect, useState } from "react";
import type { Elements, Vec } from "./model";
import { makePass, type Pass } from "./solve";

export type ObjInfo = { norad: number; name: string; kind: "payload" | "rocket body" | "debris"; owner: string | null; year: number | null; fleet: string | null };
export type PackedPass = {
  id: string; track: number; st: number; t0: number; u: Vec; du: Vec; ts: number[]; us: Vec[];
  n: number; dur: number; noise: number; unk: string | null; split: boolean;
  along?: number; cross?: number; rms?: number;
  role: "known" | "recovered" | "linked" | "blind" | "open";
  how?: string; catOffset?: number; advisory?: string; alt?: number; inc?: number; near?: string[];
};
export type OrbitSummary = { alt: number; perigee: number; apogee: number; inc: number; ecc: number; period: number };
export type Hold = { lead: number; along: number; cross: number; km: number; n: number; el: Elements; tref: number };
export type TrackedObject = {
  id: string; status: "recovered" | "linked" | "benchmark"; verdict?: "identified" | "family" | "unexplained"; how?: string;
  title: string; obj: ObjInfo | null; fleet?: string | null; el: Elements; tref: number; rms: number; single: boolean;
  orbit: OrbitSummary; passes: PackedPass[]; hold: Hold | null;
  cmp: { da: number; di: number; dplane: number; age: number } | null;
  cands?: (ObjInfo & { dO: number; da: number; di: number })[]; ncand?: number; catOffset?: number | null;
};
export type Bin = { lo: number; hi: number; n: number; p50: number; p90: number };
export type Station = {
  id: number; name: string; country: string; lat: number; lon: number; h: number; passes: number; unknown: number; nights: number;
  first: string; last: string; noise: number; dur: number; clock: number | null; jitter: number | null; sky: [number, number][];
};
export type Summary = {
  generated: number; catEpoch: number; start: number; end: number;
  raw: { measurements: number; tracks: number; stellar: number; known: number; unknown: number; short: number; nights: number };
  passes: { total: number; known: number; unknown: number; objects: number; split: number };
  fate: Record<"recovered" | "linked" | "attributed" | "open" | "withheld", number>;
  withheldChains: number; refOrbits: number; catalogueSize: number;
  nights: [string, number, number][]; usable: [string, number, number][];
  stations: Station[]; classes: string[];
  bench: {
    windows: { start: string; end: string; passes: number; chains: number; pure: number; linked: number; correct: number; recall: number; linkable: number }[];
    chains: number; pure: number; linked: number; correct: number; chains4: number; pure4: number; recall: number; passes: number;
    mixed: number; mixedSameFleet: number; hold: Bin[]; holdAll: Bin[]; forward: (Bin & { raw: number })[]; holdN: number; holdMedian: number; holdMedianSec: number;
    holdPts: [number, number][];
    attach: { hidden: number; possible: number; assigned: number; correct: number };
    catalogue: { n: number; assigned: number; correct: number };
    single: { n: number; da: number; di: number; da90: number };
  };
  audit: {
    n: number; curve: Bin[]; pts: [number, number, number][]; fleets: { name: string; n: number; p50: number }[]; alts: Bin[];
    worst: (ObjInfo & { km: number; dt: number; age: number; alt: number; t: number })[]; freshMedian: number; freshN: number;
  };
};
export type CatRow = [number, string, number, string, number, number, number, number, number, number, number, number, number, number, number];
export type ReplayNight = { night: string; rows: { st: number; t0: number; el: Elements; dur: number; name: string | null; c: number }[] };
export type Spliced = { track: number; ref: string; name: string; st: number; t: number; pts: [number, number, number, number][]; pred: [number, number][] };
export type LedgerEntry = { norad: number | null; name: string; ref?: string; tref: number; last: number; n: number; el: Elements };
export type Ledger = { issued: number; after: number; entries: LedgerEntry[]; rehearsal: { after: number; nights: string[]; entries: LedgerEntry[] } };
export type Sky = { stars: number[]; names: [number, string][]; lines: number[][] };

type Files = {
  summary: Summary; objects: TrackedObject[]; census: number[]; catalogue: CatRow[]; replay: ReplayNight[];
  spliced: Spliced[]; open: PackedPass[]; ledger: Ledger; sky: Sky;
};

const cache = new Map<string, Promise<unknown>>();
function load<K extends keyof Files>(k: K): Promise<Files[K]> {
  let p = cache.get(k);
  if (!p) {
    p = fetch(`/data/${k}.json`).then((r) => {
      if (!r.ok) throw new Error(`${k}: ${r.status}`);
      return r.json();
    });
    p.catch(() => cache.delete(k));
    cache.set(k, p);
  }
  return p as Promise<Files[K]>;
}

export function useData<K extends keyof Files>(k: K) {
  const [state, setState] = useState<{ data?: Files[K]; error?: boolean }>({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    load(k).then(
      (data) => live && setState({ data }),
      () => live && setState({ error: true }),
    );
    return () => {
      live = false;
    };
  }, [k, attempt]);
  return {
    ...state,
    retry: () => {
      setState({});
      setAttempt((a) => a + 1);
    },
  };
}

export function unpack(p: PackedPass, stations: Station[]): Pass {
  const s = stations.find((x) => x.id === p.st)!;
  return makePass(p.id, s, p.t0, p.u, p.du, p.ts.map((t) => p.t0 + t), p.us);
}

export const catElements = (r: CatRow) => r.slice(9, 15) as Elements;
