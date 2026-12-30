import type { Group } from "./types";

export const GROUP_COLOR: Record<Group, string> = {
  station: "#f4f7fb",
  isro: "#f0b45a",
  science: "#7ee0d6",
  weather: "#8eb6ff",
  earth: "#b7d98a",
  gnss: "#e6c36a",
  constellation: "#9aa4c7",
  debris: "#ff7a66",
};

export const GROUP_LABEL: Record<Group, string> = {
  station: "Stations",
  isro: "ISRO",
  science: "Science",
  weather: "Weather",
  earth: "Earth imaging",
  gnss: "Navigation",
  constellation: "Constellations",
  debris: "Rocket bodies",
};

export const SEVERITY_COLOR = {
  critical: "#ff6b57",
  caution: "#f0b45a",
  watch: "#7ee0d6",
} as const;
