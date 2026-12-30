export type Station = {
  id: string;
  name: string;
  place: string;
  lat: number;
  lon: number;
  altKm: number;
};

/** Approximate station coordinates. */
export const STATIONS: Station[] = [
  { id: "shar", name: "Satish Dhawan", place: "Sriharikota", lat: 13.72, lon: 80.23, altKm: 0.03 },
  { id: "hassan", name: "MCF", place: "Hassan", lat: 13.07, lon: 76.1, altKm: 0.9 },
  { id: "byalalu", name: "IDSN", place: "Byalalu", lat: 12.9, lon: 77.37, altKm: 0.9 },
  { id: "shadnagar", name: "NRSC", place: "Shadnagar", lat: 17.03, lon: 78.19, altKm: 0.6 },
  { id: "lucknow", name: "ISTRAC", place: "Lucknow", lat: 26.85, lon: 80.95, altKm: 0.12 },
  { id: "portblair", name: "ISTRAC", place: "Port Blair", lat: 11.62, lon: 92.73, altKm: 0.05 },
];

export function stationById(id: string): Station {
  return STATIONS.find((station) => station.id === id) ?? STATIONS[0];
}
