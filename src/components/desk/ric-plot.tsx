import type { TrackPoint } from "@/lib/screen";

export function RicPlot({ points, missKm }: { points: TrackPoint[]; missKm: number }) {
  if (points.length < 2) {
    return <p className="text-sm text-muted-foreground">Not enough samples for the encounter plot.</p>;
  }
  const limit = Math.max(25, missKm * 2.4);
  const pad = 16;
  const size = 220;
  const span = size - pad * 2;
  const map = (value: number) => pad + ((value + limit) / (2 * limit)) * span;
  const d = points
    .map((point, index) => {
      const x = map(point.crossTrackKm);
      const y = map(-point.inTrackKm);
      return `${index === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");
  const tca = points.reduce((best, point) =>
    Math.abs(point.offsetSec) < Math.abs(best.offsetSec) ? point : best,
  );

  return (
    <figure>
      <svg viewBox={`0 0 ${size} ${size}`} className="w-full" role="img" aria-label="Relative motion in the encounter plane">
        <rect x="0" y="0" width={size} height={size} fill="#0c1218" rx="8" />
        <line x1={map(0)} y1={pad} x2={map(0)} y2={size - pad} stroke="#243140" />
        <line x1={pad} y1={map(0)} x2={size - pad} y2={map(0)} stroke="#243140" />
        <circle cx={map(0)} cy={map(0)} r={Math.max(2, (0.02 / (2 * limit)) * span)} fill="none" stroke="#ff6b57" />
        <path d={d} fill="none" stroke="#7ee0d6" strokeWidth="1.4" />
        <circle cx={map(tca.crossTrackKm)} cy={map(-tca.inTrackKm)} r="3.5" fill="#f0b45a" />
        <text x={size - pad} y={pad + 4} textAnchor="end" fill="#93a4b8" fontSize="9" fontFamily="IBM Plex Mono, monospace">
          + in-track
        </text>
        <text x={size - pad} y={size - 6} textAnchor="end" fill="#93a4b8" fontSize="9" fontFamily="IBM Plex Mono, monospace">
          + cross-track · ±{limit.toFixed(0)} km
        </text>
      </svg>
      <figcaption className="mt-1 text-[11px] text-muted-foreground">
        Secondary relative to primary. The amber dot marks closest approach.
      </figcaption>
    </figure>
  );
}
