import { clockIst, clockUtc, formatUtc } from "@/lib/format";
import { CATALOG } from "@/lib/catalog";

type HeaderBarProps = {
  wallMs: number | null;
  simMs: number | null;
  screening: boolean;
  progress: number;
};

export function HeaderBar({ wallMs, simMs, screening, progress }: HeaderBarProps) {
  const vintage = formatUtc(Date.parse(CATALOG.newestEpoch)).replace(" UTC", "");
  return (
    <header className="flex shrink-0 items-center justify-between gap-4 border-b border-border px-3 py-2 sm:px-4">
      <div className="min-w-0">
        <div className="flex items-baseline gap-2">
          <h1 className="font-display text-[1.65rem] leading-none font-semibold tracking-[0.18em] text-foreground">
            MERIDIAN
          </h1>
          <span className="hidden text-[11px] tracking-[0.16em] text-muted-foreground uppercase sm:inline">
            Close-approach desk
          </span>
        </div>
        <p className="mt-1 truncate font-mono text-[10px] text-muted-foreground">
          {CATALOG.objects.length} objects · elements through {vintage} UTC
          {screening ? ` · screening ${Math.round(progress * 100)}%` : ""}
        </p>
      </div>
      <div className="flex items-stretch gap-3 font-mono">
        <Clock label="Sim UTC" value={simMs == null ? "——" : clockUtc(simMs)} accent />
        <Clock label="Sim IST" value={simMs == null ? "——" : clockIst(simMs)} accent />
        <Clock
          label="Wall IST"
          value={wallMs == null ? "——" : clockIst(wallMs)}
          className="hidden md:flex"
        />
      </div>
    </header>
  );
}

function Clock({
  label,
  value,
  accent = false,
  className = "",
}: {
  label: string;
  value: string;
  accent?: boolean;
  className?: string;
}) {
  return (
    <div className={`flex flex-col items-end ${className}`}>
      <span className="text-[9px] tracking-[0.16em] text-muted-foreground uppercase">{label}</span>
      <span className={`text-sm tabular-nums ${accent ? "text-primary" : "text-foreground"}`}>
        {value}
      </span>
    </div>
  );
}
