/** Shared types for Aurora Forecast frontend */

export interface SolarWindData {
  bx: number;
  by: number;
  bz: number;
  bt: number;
  v: number;
  np: number;
  source: "DSCOVR" | "ACE" | "cached" | "error";
  timestamp: string;
  stale: boolean;
}

export interface HistoryPoint {
  ts: string;
  score: number;
  newell: number;
  bz: number;
  v: number;
  np: number;
  pdyn: number;
}

export interface TonightPoint {
  ts: string;
  hour_local: string;
  predicted_score: number;
  confidence: "low";
}

export interface ForecastData {
  lat: number;
  lon: number;
  mlat: number;
  mlat_note: string;

  driver_score: number;
  driver_raw: number;
  newell: number;
  trend: "Rising" | "Steady" | "Falling";

  aurora_score: number;
  status: string;
  vis: { camera: number; phone: number; eye: number };

  solar_altitude: number;
  darkness_factor: number;
  cloud_cover: number;
  cloud_factor: number;

  sw: SolarWindData;

  history: HistoryPoint[];
  tonight: TonightPoint[];

  fetched_at: string;
  data_fresh: boolean;
  confidence: "high" | "medium" | "low";
}

export interface SavedLocation {
  id: string;
  name: string;
  lat: number;
  lon: number;
}

export const NZ_LOCATIONS: SavedLocation[] = [
  { id: "akl",   name: "Auckland",       lat: -36.8509, lon: 174.7645 },
  { id: "wlg",   name: "Wellington",     lat: -41.2924, lon: 174.7787 },
  { id: "chc",   name: "Christchurch",   lat: -43.5321, lon: 172.6362 },
  { id: "dun",   name: "Dunedin",        lat: -45.8788, lon: 170.5028 },
  { id: "qtn",   name: "Queenstown",     lat: -45.0312, lon: 168.6626 },
  { id: "ivg",   name: "Invercargill",   lat: -46.4132, lon: 168.3538 },
  { id: "tko",   name: "Lake Tekapo",    lat: -44.0072, lon: 170.4788 },
  { id: "wst",   name: "Westport",       lat: -41.7526, lon: 171.6027 },
  { id: "grm",   name: "Greymouth",      lat: -42.4504, lon: 171.2109 },
];
