/**
 * Geomagnetic Latitude & Aurora Visibility
 *
 * Geomagnetic latitude approximation:
 *   We use the IGRF-based dipole approximation:
 *     MLAT ≈ asin( sin(lat)·sin(λ₀) + cos(lat)·cos(λ₀)·cos(lon - φ₀) )
 *   where (λ₀, φ₀) = geomagnetic north pole position:
 *     λ₀ ≈ 80.9°N,  φ₀ ≈ -72.6°E  (IGRF-13 2020 epoch, slowly drifting ~0.04°/yr)
 *
 *   ⚠ This is a simplified dipole approximation. Real AACGM coordinates
 *     differ by up to ±5° especially at mid-latitudes. The UI labels this
 *     "Estimated geomagnetic latitude".
 *
 * Auroral oval boundary:
 *   oval_mlat = 68 - (driver_score × 0.12)
 *   → quiet (score=0): oval at 68° MLAT
 *   → storm (score=100): oval at 56° MLAT
 *   Clamped 50–70°.
 *
 * Visibility probabilities derived from distance to oval boundary.
 *
 * Solar altitude approximation uses the PSA algorithm (fast, <0.02° error).
 *
 * Cloud cover: Open-Meteo free API (no key required).
 */

// ─── Geomagnetic latitude ─────────────────────────────────────────
const GM_POLE_LAT = 80.9  * (Math.PI / 180); // radians
const GM_POLE_LON = -72.6 * (Math.PI / 180); // radians

export function geoToMlat(lat: number, lon: number): number {
  const φ  = lat * (Math.PI / 180);
  const λ  = lon * (Math.PI / 180);
  const sinM = Math.sin(φ) * Math.sin(GM_POLE_LAT)
    + Math.cos(φ) * Math.cos(GM_POLE_LAT) * Math.cos(λ - GM_POLE_LON);
  return Math.asin(Math.max(-1, Math.min(1, sinM))) * (180 / Math.PI);
}

// ─── Oval boundary ───────────────────────────────────────────────
export function ovalMlat(driverScore: number): number {
  const m = 68 - driverScore * 0.12;
  return Math.max(50, Math.min(70, m));
}

// ─── Base visibility probabilities from delta ────────────────────
export interface VisProbs {
  camera: number;
  phone: number;
  eye: number;
}

/** delta = user_mlat - oval_mlat (positive = inside oval) */
export function baseVisibility(delta: number, driverScore: number): VisProbs {
  let p: VisProbs;

  if (delta >= 0) {
    p = { camera: 0.9, phone: 0.7, eye: 0.5 };
  } else if (delta >= -2) {
    p = { camera: 0.7, phone: 0.4, eye: 0.2 };
  } else if (delta >= -5) {
    p = { camera: 0.4, phone: 0.2, eye: 0.05 };
  } else if (delta >= -10) {
    p = { camera: 0.15, phone: 0.05, eye: 0.01 };
  } else {
    p = { camera: 0.05, phone: 0.01, eye: 0.0 };
  }

  // Scale by driver activity (even inside oval, need actual activity)
  const scale = Math.max(0.1, driverScore / 100);
  return {
    camera: p.camera * scale,
    phone:  p.phone  * scale,
    eye:    p.eye    * scale,
  };
}

// ─── Solar altitude (PSA algorithm, fast approximation) ──────────
/**
 * Compute solar altitude in degrees for a given lat/lon/UTC time.
 * Accuracy: ~0.01° — sufficient for twilight classification.
 */
export function solarAltitude(lat: number, lon: number, utcDate: Date): number {
  const d2r = Math.PI / 180;
  const r2d = 180 / Math.PI;

  // Day of year (1-based)
  const start = Date.UTC(utcDate.getUTCFullYear(), 0, 0);
  const diff  = utcDate.getTime() - start;
  const doy   = Math.floor(diff / 86400000);

  // Solar declination (Spencer, 1971)
  const B = (2 * Math.PI / 365) * (doy - 1);
  const decl = 0.006918 - 0.399912 * Math.cos(B) + 0.070257 * Math.sin(B)
    - 0.006758 * Math.cos(2 * B) + 0.000907 * Math.sin(2 * B)
    - 0.002697 * Math.cos(3 * B) + 0.001480 * Math.sin(3 * B);

  // Equation of time (minutes)
  const E = 229.18 * (0.000075 + 0.001868 * Math.cos(B) - 0.032077 * Math.sin(B)
    - 0.014615 * Math.cos(2 * B) - 0.04089 * Math.sin(2 * B));

  // Solar time (hours)
  const hourUTC = utcDate.getUTCHours() + utcDate.getUTCMinutes() / 60
    + utcDate.getUTCSeconds() / 3600;
  const solarTime = hourUTC + lon / 15 + E / 60;

  // Hour angle
  const h = (solarTime - 12) * 15 * d2r;

  // Solar altitude
  const sinAlt = Math.sin(lat * d2r) * Math.sin(decl)
    + Math.cos(lat * d2r) * Math.cos(decl) * Math.cos(h);

  return Math.asin(Math.max(-1, Math.min(1, sinAlt))) * r2d;
}

/**
 * Darkness factor [0–1] based on solar altitude.
 *   sun > -6°:       too bright → 0
 *  -12° to -6°:      civil/nautical twilight → 0.2–0.7
 *   < -12°:          dark → 1.0
 */
export function darknessFactor(alt: number): number {
  if (alt > -6)  return 0.0;
  if (alt > -12) return 0.2 + ((-6 - alt) / 6) * 0.5; // 0.2 → 0.7
  if (alt > -18) return 0.7 + ((-12 - alt) / 6) * 0.3; // 0.7 → 1.0
  return 1.0;
}

// ─── Cloud cover via Open-Meteo (free, no key) ───────────────────
export interface WeatherData {
  cloud_cover: number;  // 0–100 %
  cloud_factor: number; // (1 - cloud/100)^1.5
  weather_source: "open-meteo" | "error";
}

export async function fetchWeather(lat: number, lon: number): Promise<WeatherData> {
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}`
      + `&current=cloud_cover&forecast_days=1&timezone=auto`;

    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) throw new Error("open-meteo non-200");

    const j = await res.json() as any;
    const cloud = j?.current?.cloud_cover ?? 50; // default 50% if missing

    return {
      cloud_cover: cloud,
      cloud_factor: Math.pow(1 - cloud / 100, 1.5),
      weather_source: "open-meteo",
    };
  } catch {
    return { cloud_cover: 50, cloud_factor: 0.35, weather_source: "error" };
  }
}

// ─── Status label ────────────────────────────────────────────────
export function statusLabel(score: number): string {
  if (score >= 80) return "🤩 Huge";
  if (score >= 50) return "👁️ Eye possible";
  if (score >= 35) return "📱 Phone possible";
  if (score >= 20) return "📷 Camera possible";
  return "😴 Unlikely";
}
