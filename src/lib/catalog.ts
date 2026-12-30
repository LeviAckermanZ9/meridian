import raw from "@/data/catalog.json";
import type { CatalogObject, Group, Omm } from "./types";
import { classify } from "./propagate";

type RawObject = {
  noradId: number;
  name: string;
  objectId: string;
  group: Group;
  operator: string;
  note?: string;
  omm: Omm;
};

export type CatalogFile = {
  source: string;
  retrievedAt: string;
  oldestEpoch: string;
  newestEpoch: string;
  objects: CatalogObject[];
};

const file = raw as {
  source: string;
  retrievedAt: string;
  oldestEpoch: string;
  newestEpoch: string;
  objects: RawObject[];
};

export const CATALOG: CatalogFile = {
  source: file.source,
  retrievedAt: file.retrievedAt,
  oldestEpoch: file.oldestEpoch,
  newestEpoch: file.newestEpoch,
  objects: file.objects.map((object) => ({
    ...object,
    regime: classify(object.omm),
  })),
};

export function objectById(id: number): CatalogObject | undefined {
  return CATALOG.objects.find((object) => object.noradId === id);
}
