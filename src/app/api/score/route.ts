import { connection } from "next/server";
import ledger from "../../../../public/data/ledger.json";
import { parseTdm, scoreSegments, type Entry, type Scored } from "@/lib/orbit/score";

const BUCKET = "https://pub-ace0a918977843e5a065d3239b3ae105.r2.dev/";
type Result = { mode: string; checked: number; nights: string[]; latest: string | null; scored: Scored[] };
export const maxDuration = 60;
const memo = new Map<string, { at: number; body: Result }>();
const pending = new Map<string, Promise<Result>>();
const headers = { "Cache-Control": "public, s-maxage=1800, stale-while-revalidate=600" };

async function get(path: string) {
  if (!/^products\/[\w=.\/-]+$/.test(path) || path.includes("..")) throw new Error("bad path");
  const r = await fetch(BUCKET + path, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`upstream ${r.status}`);
  return r;
}

async function run(mode: "live" | "rehearsal"): Promise<Result> {
  const set = mode === "live" ? { after: ledger.after, entries: ledger.entries as unknown as Entry[] } : { after: ledger.rehearsal.after, entries: ledger.rehearsal.entries as unknown as Entry[] };
  const index = (await (await get("products/index.json")).json()) as { sessions: { session: string; manifest: string }[] };
  const sessions = [...index.sessions].sort((a, b) => a.session.localeCompare(b.session));
  const from = new Date(set.after * 1000).toISOString().slice(0, 10);
  const until = new Date((set.after + 14 * 86400) * 1000).toISOString().slice(0, 10);
  const pick = mode === "live" ? sessions.filter((s) => s.session >= from && s.session <= until).slice(-7) : sessions.filter((s) => ledger.rehearsal.nights.includes(s.session));
  const want = new Set(set.entries.map((e) => e.norad).filter((n): n is number => !!n));
  const scored: Scored[] = [];
  for (const s of pick) {
    const man = (await (await get(s.manifest)).json()) as { products: { kind: string; path: string; bytes: number }[] };
    const files = man.products.filter((p) => p.kind === "tdm-station-night" && p.bytes < 40e6);
    const parts = await Promise.all(files.map(async (f) => scoreSegments(parseTdm(await (await get("products/" + f.path)).text(), want), set.entries, set.after, ledger.drag)));
    scored.push(...parts.flat());
  }
  scored.sort((a, b) => a.t - b.t);
  return { mode, checked: Date.now() / 1000, nights: pick.map((s) => s.session), latest: sessions.at(-1)?.session ?? null, scored };
}

export async function GET(req: Request) {
  await connection();
  const mode = new URL(req.url).searchParams.get("mode") === "rehearsal" ? "rehearsal" : "live";
  const hit = memo.get(mode);
  if (hit && Date.now() - hit.at < 30 * 60 * 1000) return Response.json(hit.body, { headers });
  try {
    let job = pending.get(mode);
    if (!job) {
      job = run(mode).finally(() => pending.delete(mode));
      pending.set(mode, job);
    }
    const body = await job;
    memo.set(mode, { at: Date.now(), body });
    return Response.json(body, { headers });
  } catch {
    return Response.json({ error: "The SatNOGS Optical archive did not respond." }, { status: 502 });
  }
}
