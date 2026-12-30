import { objectById } from "@/lib/catalog";
import { formatIst, formatMiss } from "@/lib/format";
import { SEVERITY_COLOR } from "@/lib/palette";
import type { Approach } from "@/lib/types";
import { ScrollArea } from "@/components/ui/scroll-area";

type ThreatBoardProps = {
  inside: Approach[];
  outside: Approach[];
  gateKm: number;
  screening: boolean;
  hasResult: boolean;
  activeId: string | null;
  onSelect: (approach: Approach) => void;
};

export function ThreatBoard({
  inside,
  outside,
  gateKm,
  screening,
  hasResult,
  activeId,
  onSelect,
}: ThreatBoardProps) {
  if (!hasResult) {
    return (
      <div className="grid flex-1 place-items-center px-6 text-center">
        <div>
          <p className="font-display text-lg tracking-wide text-foreground">Propagating the catalog</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {screening
              ? "Computing close approaches for this window."
              : "Screening failed. Try another time window."}
          </p>
        </div>
      </div>
    );
  }

  return (
    <ScrollArea className="min-h-0 flex-1">
      <div className="flex flex-col gap-1 p-2">
        <ListHeading
          title="Inside the gate"
          detail={inside.length === 0 ? `Nothing under ${gateKm} km` : `${inside.length} pairs`}
        />
        {inside.length === 0 ? (
          <p className="px-2 py-3 text-sm text-muted-foreground">
            {outside[0]
              ? `The closest pair is ${formatMiss(outside[0].missKm)} km apart. Increase the gate to include it.`
              : "No close approaches in this window."}
          </p>
        ) : (
          inside.map((approach) => (
            <ApproachRow
              key={approach.id}
              approach={approach}
              active={approach.id === activeId}
              onSelect={onSelect}
            />
          ))
        )}
        {outside.length > 0 && (
          <>
            <ListHeading title="Outside the gate" detail="Next closest" />
            {outside.slice(0, 6).map((approach) => (
              <ApproachRow
                key={approach.id}
                approach={approach}
                active={approach.id === activeId}
                onSelect={onSelect}
                dim
              />
            ))}
          </>
        )}
      </div>
    </ScrollArea>
  );
}

function ListHeading({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="flex items-baseline justify-between px-2 pt-2">
      <h2 className="text-[10px] tracking-[0.16em] text-muted-foreground uppercase">{title}</h2>
      <span className="font-mono text-[10px] text-muted-foreground">{detail}</span>
    </div>
  );
}

function ApproachRow({
  approach,
  active,
  dim,
  onSelect,
}: {
  approach: Approach;
  active: boolean;
  dim?: boolean;
  onSelect: (approach: Approach) => void;
}) {
  const primary = objectById(approach.primaryId);
  const secondary = objectById(approach.secondaryId);
  const color = SEVERITY_COLOR[approach.severity];
  return (
    <button
      type="button"
      onClick={() => onSelect(approach)}
      className={`w-full overflow-hidden rounded-md border px-2.5 py-2 text-left transition-colors ${
        active ? "border-primary/70 bg-primary/10" : "border-transparent hover:bg-muted"
      } ${dim ? "opacity-70" : ""}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm text-foreground">{primary?.name ?? approach.primaryId}</p>
          <p className="truncate text-sm text-muted-foreground">
            {secondary?.name ?? approach.secondaryId}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="font-mono text-sm tabular-nums" style={{ color }}>
            {formatMiss(approach.missKm)} km
          </p>
          <p className="font-mono text-[10px] tracking-wide text-muted-foreground uppercase">
            {approach.severity}
          </p>
        </div>
      </div>
      <p className="mt-1 font-mono text-[10px] text-muted-foreground">{formatIst(approach.tcaMs)}</p>
    </button>
  );
}
