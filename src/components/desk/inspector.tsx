import { objectById } from "@/lib/catalog";
import { formatDuration, formatIst, formatMiss, formatPc, formatSignedKm, formatUtc } from "@/lib/format";
import { HARD_BODY_KM } from "@/lib/pc";
import { periodMinutes } from "@/lib/propagate";
import { encounterTrack } from "@/lib/screen";
import { STATIONS, stationById } from "@/lib/stations";
import type { Approach, CatalogObject, Pass, State } from "@/lib/types";
import { RicPlot } from "@/components/desk/ric-plot";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type InspectorProps = {
  approach: Approach | null;
  object: CatalogObject | null;
  secondary: CatalogObject | null;
  state: State | null;
  passes: Pass[];
  stationId: string;
  nowMs: number | null;
  onStation: (id: string) => void;
  onSeek: (ms: number) => void;
};

export function Inspector({
  approach,
  object,
  secondary,
  state,
  passes,
  stationId,
  nowMs,
  onStation,
  onSeek,
}: InspectorProps) {
  const station = stationById(stationId);
  return (
    <ScrollArea className="min-h-0 flex-1">
      <div className="flex flex-col gap-4 p-3">
        {approach && object && secondary ? (
          <ApproachDetail approach={approach} primary={object} secondary={secondary} />
        ) : object ? (
          <ObjectDetail object={object} state={state} nowMs={nowMs} />
        ) : (
          <p className="text-sm text-muted-foreground">Select an object or an approach.</p>
        )}

        <section>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="text-[10px] tracking-[0.16em] text-muted-foreground uppercase">
              Passes · {station.name}
            </h2>
            <Select
              value={stationId}
              onValueChange={(value) => {
                if (typeof value === "string") onStation(value);
              }}
            >
              <SelectTrigger size="sm" className="max-w-[11rem]" aria-label="Ground station">
                <SelectValue>{station.place}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {STATIONS.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.place}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {object == null ? null : passes.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No pass above 10° at {station.place} in the next 18 hours.
            </p>
          ) : (
            <ul className="flex flex-col gap-1">
              {passes.slice(0, 5).map((pass) => (
                <li key={pass.aosMs}>
                  <button
                    type="button"
                    onClick={() => onSeek(pass.maxElMs)}
                    className="flex w-full items-baseline justify-between gap-3 rounded-md px-2 py-1.5 text-left hover:bg-muted"
                  >
                    <span className="font-mono text-xs text-foreground">{formatIst(pass.aosMs)}</span>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      max {pass.maxElDeg.toFixed(0)}° · {formatDuration(pass.durationSec)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
            Minimum elevation 10°. Click a pass to jump to its highest point. Station coordinates are approximate.
          </p>
        </section>
      </div>
    </ScrollArea>
  );
}

function ApproachDetail({
  approach,
  primary,
  secondary,
}: {
  approach: Approach;
  primary: CatalogObject;
  secondary: CatalogObject;
}) {
  const track = encounterTrack(primary, secondary, approach.tcaMs, 1.5, 5);
  return (
    <section>
      <p className="text-[10px] tracking-[0.16em] text-primary uppercase">Held at closest approach</p>
      <h2 className="mt-1 font-display text-2xl leading-none tracking-wide text-foreground">
        {formatMiss(approach.missKm)} km
      </h2>
      <p className="mt-2 text-sm text-foreground">{secondary.name}</p>
      <p className="text-sm text-muted-foreground">against {primary.name}</p>
      <p className="mt-2 font-mono text-[11px] text-muted-foreground">{formatUtc(approach.tcaMs)}</p>
      <p className="font-mono text-[11px] text-muted-foreground">{formatIst(approach.tcaMs)}</p>
      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2">
        <Stat label="Radial" value={`${formatSignedKm(approach.radialKm)} km`} />
        <Stat label="In-track" value={`${formatSignedKm(approach.inTrackKm)} km`} />
        <Stat label="Cross-track" value={`${formatSignedKm(approach.crossTrackKm)} km`} />
        <Stat label="Relative speed" value={formatRate(approach.relSpeedKms)} />
        <Stat label="Screening Pc" value={formatPc(approach.pc)} />
        <Stat label="1σ combined" value={`${approach.sigmaKm.toFixed(2)} km`} />
      </dl>
      <div className="mt-3">
        <RicPlot points={track} missKm={approach.missKm} />
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
        Pc is a rough estimate from Chan&apos;s series, using a {Math.round(HARD_BODY_KM * 1000)} m hard body and an assumed uncertainty that grows with element age.
      </p>
    </section>
  );
}

function ObjectDetail({
  object,
  state,
  nowMs,
}: {
  object: CatalogObject;
  state: State | null;
  nowMs: number | null;
}) {
  const ageHours = nowMs == null ? null : (nowMs - Date.parse(object.omm.EPOCH)) / 3_600_000;
  return (
    <section>
      <p className="text-[10px] tracking-[0.16em] text-muted-foreground uppercase">
        {object.operator} · {object.regime} · NORAD {object.noradId}
      </p>
      <h2 className="mt-1 font-display text-2xl leading-tight tracking-wide">{object.name}</h2>
      {object.note ? <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{object.note}</p> : null}
      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2">
        <Stat label="Latitude" value={state ? `${state.geodetic.lat.toFixed(2)}°` : "—"} />
        <Stat label="Longitude" value={state ? `${state.geodetic.lon.toFixed(2)}°` : "—"} />
        <Stat label="Altitude" value={state ? `${state.geodetic.altKm.toFixed(0)} km` : "—"} />
        <Stat label="Speed" value={state ? `${state.speedKms.toFixed(2)} km/s` : "—"} />
        <Stat label="Inclination" value={`${object.omm.INCLINATION.toFixed(2)}°`} />
        <Stat label="Period" value={`${periodMinutes(object.omm.MEAN_MOTION).toFixed(1)} min`} />
        <Stat label="Eccentricity" value={object.omm.ECCENTRICITY.toFixed(6)} />
        <Stat
          label="Epoch age"
          value={ageHours == null ? "—" : `${ageHours.toFixed(1)} h`}
        />
      </dl>
    </section>
  );
}

function formatRate(kms: number): string {
  if (kms < 0.05) return `${(kms * 1000).toFixed(1)} m/s`;
  return `${kms.toFixed(2)} km/s`;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[10px] tracking-[0.14em] text-muted-foreground uppercase">{label}</dt>
      <dd className="font-mono text-sm text-foreground tabular-nums">{value}</dd>
    </div>
  );
}

export function objectPair(approach: Approach | null) {
  if (!approach) return { primary: null, secondary: null };
  return {
    primary: objectById(approach.primaryId) ?? null,
    secondary: objectById(approach.secondaryId) ?? null,
  };
}
