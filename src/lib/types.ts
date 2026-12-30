export type Group =
  | "station"
  | "isro"
  | "science"
  | "weather"
  | "earth"
  | "gnss"
  | "constellation"
  | "debris";

export type Regime = "LEO" | "MEO" | "GEO" | "HEO";

export type Severity = "critical" | "caution" | "watch";

/** Subset of CelesTrak OMM fields. */
export type Omm = {
  OBJECT_NAME: string;
  OBJECT_ID: string;
  EPOCH: string;
  MEAN_MOTION: number;
  ECCENTRICITY: number;
  INCLINATION: number;
  RA_OF_ASC_NODE: number;
  ARG_OF_PERICENTER: number;
  MEAN_ANOMALY: number;
  EPHEMERIS_TYPE: number;
  CLASSIFICATION_TYPE: string;
  NORAD_CAT_ID: number;
  ELEMENT_SET_NO: number;
  REV_AT_EPOCH: number;
  BSTAR: number;
  MEAN_MOTION_DOT: number;
  MEAN_MOTION_DDOT: number;
};

export type CatalogObject = {
  noradId: number;
  name: string;
  objectId: string;
  group: Group;
  operator: string;
  regime: Regime;
  note?: string;
  omm: Omm;
};

export type Vec3 = { x: number; y: number; z: number };

export type Geodetic = { lat: number; lon: number; altKm: number };

export type State = {
  position: Vec3;
  velocity: Vec3;
  geodetic: Geodetic;
  speedKms: number;
};

export type Approach = {
  id: string;
  primaryId: number;
  secondaryId: number;
  tcaMs: number;
  missKm: number;
  relSpeedKms: number;
  radialKm: number;
  inTrackKm: number;
  crossTrackKm: number;
  pc: number;
  sigmaKm: number;
  severity: Severity;
};

export type Pass = {
  aosMs: number;
  losMs: number;
  maxElMs: number;
  maxElDeg: number;
  aosAzDeg: number;
  durationSec: number;
};
