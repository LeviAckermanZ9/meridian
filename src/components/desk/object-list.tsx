import { useMemo } from "react";
import { GROUP_COLOR, GROUP_LABEL } from "@/lib/palette";
import type { CatalogObject, Group } from "@/lib/types";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";

const ORDER: Group[] = [
  "station",
  "isro",
  "science",
  "earth",
  "weather",
  "gnss",
  "constellation",
  "debris",
];

type ObjectListProps = {
  objects: CatalogObject[];
  query: string;
  hidden: Set<Group>;
  selectedId: number | null;
  onQuery: (value: string) => void;
  onToggleGroup: (group: Group) => void;
  onSelect: (id: number) => void;
};

export function ObjectList({
  objects,
  query,
  hidden,
  selectedId,
  onQuery,
  onToggleGroup,
  onSelect,
}: ObjectListProps) {
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return objects
      .filter((object) => !hidden.has(object.group))
      .filter((object) => {
        if (!needle) return true;
        return (
          object.name.toLowerCase().includes(needle) ||
          String(object.noradId).includes(needle) ||
          object.operator.toLowerCase().includes(needle)
        );
      })
      .sort((a, b) => ORDER.indexOf(a.group) - ORDER.indexOf(b.group) || a.name.localeCompare(b.name));
  }, [hidden, objects, query]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-2 px-2 pt-2">
        <Input
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          placeholder="Name, operator, or NORAD"
          aria-label="Search the catalog"
          className="h-8 bg-background/60 font-mono text-xs"
        />
        <div className="flex flex-wrap gap-1">
          {ORDER.map((group) => {
            const off = hidden.has(group);
            return (
              <button
                key={group}
                type="button"
                aria-pressed={!off}
                onClick={() => onToggleGroup(group)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] tracking-wide uppercase ${
                  off ? "border-border text-muted-foreground/50" : "border-border text-foreground"
                }`}
              >
                <span
                  className="size-1.5 rounded-full"
                  style={{ background: off ? "#3a4654" : GROUP_COLOR[group] }}
                />
                {GROUP_LABEL[group]}
              </button>
            );
          })}
        </div>
      </div>
      <ScrollArea className="mt-2 min-h-0 flex-1">
        <ul className="flex flex-col px-2 pb-3">
          {filtered.length === 0 ? (
            <li className="px-2 py-6 text-sm text-muted-foreground">
              No matching objects.
            </li>
          ) : (
            filtered.map((object) => (
              <li key={object.noradId}>
                <button
                  type="button"
                  onClick={() => onSelect(object.noradId)}
                  className={`flex w-full items-baseline justify-between gap-3 rounded-md px-2 py-1.5 text-left ${
                    object.noradId === selectedId ? "bg-primary/10" : "hover:bg-muted"
                  }`}
                >
                  <span className="min-w-0">
                    <span className="flex items-center gap-2">
                      <span
                        className="size-1.5 shrink-0 rounded-full"
                        style={{ background: GROUP_COLOR[object.group] }}
                      />
                      <span className="truncate text-sm">{object.name}</span>
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                    {object.regime} · {object.noradId}
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>
      </ScrollArea>
    </div>
  );
}
