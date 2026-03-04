/**
 * Solar Wind Data Fetcher
 *
 * Primary source: DSCOVR via NASA CDAWeb HAPI
 *   https://cdaweb.gsfc.nasa.gov/hapi
 *   - DSCOVR_H0_MAG  → Bx, By, Bz, Bt (nT)
 *   - DSCOVR_H1_FC   → proton speed V (km/s), density Np (cm⁻³)
 *
 * Fallback:   ACE_MAG_16 / ACE_SWEPAM_1
 *
 * Units throughout:
 *   Bz, By, Bx, Bt  → nanotesla (nT)
 *   V               → km/s
 *   Np              → cm⁻³
 *   pdyn_proxy      → nPa-equivalent (Np * V² / 1e6, rough)
 */

export interface SolarWindSnapshot {
  bx: number;
  by: number;
  bz: number;
  bt: number;
  v: number;   // km/s
  np: number;  // cm⁻³
  /** Newell coupling function dΦMP/dt in Wb/s (×10³ for display) */
  newell: number;
  /** V * max(0, -Bz) – kept for comparison */
  driver_raw: number;
  /** Dynamic pressure proxy ≈ Np·V²/1e6 (rough nPa) */
  pdyn_proxy: number;
  source: "DSCOVR" | "ACE" | "cached" | "error";
  timestamp: string; // ISO
  stale: boolean;
}

const HAPI_BASE = "https://cdaweb.gsfc.nasa.gov/hapi";
// CDAWeb alternate / NOAA RTSW endpoint (used as tertiary fallback)
const NOAA_RTSW_MAG   = "https://services.swpc.noaa.gov/products/solar-wind/mag-7-day.json";
const NOAA_RTSW_PLASMA= "https://services.swpc.noaa.gov/products/solar-wind/plasma-7-day.json";

/** Fetch the most recent N minutes of HAPI data */
async function fetchHAPI(
  dataset: string,
  parameters: string,
  minutes = 20
): Promise<any[] | null> {
  const stop  = new Date();
  const start = new Date(stop.getTime() - minutes * 60 * 1000);

  const fmt = (d: Date) => d.toISOString().replace(".000Z", "Z");
  const url = `${HAPI_BASE}/data?id=${dataset}&parameters=${parameters}`
    + `&time.min=${fmt(start)}&time.max=${fmt(stop)}&format=json`;

  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const j = await res.json() as any;
    return j?.data ?? null;
  } catch {
    return null;
  }
}

/** Parse the last valid row from a HAPI data array */
function lastValid(rows: any[], colIdx: number): number | null {
  for (let i = rows.length - 1; i >= 0; i--) {
    const v = Number(rows[i][colIdx]);
    if (!isNaN(v) && isFinite(v) && Math.abs(v) < 9990) return v;
  }
  return null;
}

/** Newell coupling function  dΦMP/dt  (Wb/s)
 *  dΦMP/dt = V^(4/3) · Bt^(2/3) · sin(θ/2)^(8/3)
 *  where θ = clock angle = atan2(By, -Bz)  (0 = northward IMF)
 *  Source: Newell et al. 2007 (doi:10.1029/2006JA012015)
 *
 *  We scale so typical SW gives ~1–5 in displayed units.
 *  Raw result is in SI but we normalise for the driver score.
 */
export function newellCoupling(v: number, by: number, bz: number): number {
  const bt = Math.sqrt(by * by + bz * bz);
  if (bt < 0.1) return 0; // purely radial — no reconnection
  // clock angle: θ=0 means Bz>0 (north), θ=π means Bz<0 (south)
  const theta = Math.atan2(by, -bz); // range -π..π
  const sinHalf = Math.abs(Math.sin(theta / 2));
  // raw coupling (arbitrary units consistent with Newell 2007)
  return Math.pow(v, 4 / 3) * Math.pow(bt, 2 / 3) * Math.pow(sinHalf, 8 / 3);
}

/** Map newell coupling value → driver_score 0-100
 *  Empirical: quiet ≈ 0–500, moderate ≈ 1000–3000, storm ≈ >5000
 */
function newellToScore(newell: number): number {
  if (newell <= 100) return 0;
  if (newell >= 5000) return 100;
  return Math.round(((newell - 100) / (5000 - 100)) * 100);
}

/** Fallback: NOAA real-time solar wind (last 7 days JSON) */
async function fetchNOAA(): Promise<SolarWindSnapshot | null> {
  try {
    const [magRes, plasmaRes] = await Promise.all([
      fetch(NOAA_RTSW_MAG,    { signal: AbortSignal.timeout(8000) }),
      fetch(NOAA_RTSW_PLASMA, { signal: AbortSignal.timeout(8000) }),
    ]);
    if (!magRes.ok || !plasmaRes.ok) return null;

    const magData    = await magRes.json()    as any[][];
    const plasmaData = await plasmaRes.json() as any[][];

    // last row (index 0 = header)
    const mag    = magData[magData.length - 1];
    const plasma = plasmaData[plasmaData.length - 1];

    // NOAA mag columns: time_tag, bx_gsm, by_gsm, bz_gsm, lon_gsm, lat_gsm, bt
    // NOAA plasma:      time_tag, density, speed, temperature
    const bx = Number(mag[1]),  by = Number(mag[2]);
    const bz = Number(mag[3]),  bt = Number(mag[6]);
    const np = Number(plasma[1]), v = Number(plasma[2]);

    const newell = newellCoupling(v, by, bz);

    return {
      bx, by, bz, bt, v, np,
      newell,
      driver_raw: v * Math.max(0, -bz),
      pdyn_proxy: (np * v * v) / 1e6,
      source: "DSCOVR",
      timestamp: mag[0],
      stale: false,
    };
  } catch {
    return null;
  }
}

/** Main fetch: DSCOVR → ACE (HAPI) → NOAA RTSW fallback */
export async function fetchSolarWind(): Promise<SolarWindSnapshot> {
  // ── 1. Try DSCOVR via HAPI ──────────────────────────────────────
  const [magRows, plasmaRows] = await Promise.all([
    fetchHAPI("DSCOVR_H0_MAG",  "B1GSE,B2GSE,B3GSE,BF1", 20),
    fetchHAPI("DSCOVR_H1_FC",   "V_GSE,Np",               20),
  ]);

  if (magRows && magRows.length && plasmaRows && plasmaRows.length) {
    // HAPI columns: [time, B1GSE, B2GSE, B3GSE, BF1]
    const bx = lastValid(magRows, 1) ?? 0;
    const by = lastValid(magRows, 2) ?? 0;
    const bz = lastValid(magRows, 3) ?? 0;
    const bt = lastValid(magRows, 4) ?? Math.sqrt(bx*bx+by*by+bz*bz);
    // HAPI columns: [time, V_GSE, Np]
    const v  = lastValid(plasmaRows, 1) ?? 400;
    const np = lastValid(plasmaRows, 2) ?? 5;

    const newell = newellCoupling(v, by, bz);
    return {
      bx, by, bz, bt, v, np,
      newell,
      driver_raw: v * Math.max(0, -bz),
      pdyn_proxy: (np * v * v) / 1e6,
      source: "DSCOVR",
      timestamp: magRows[magRows.length - 1][0],
      stale: false,
    };
  }

  // ── 2. Try ACE via HAPI ─────────────────────────────────────────
  const [aceMag, aceSwepam] = await Promise.all([
    fetchHAPI("AC_H0_MFI",  "BGSEc,Bmag", 20),
    fetchHAPI("AC_H0_SWE",  "V_GSE,Np",  20),
  ]);

  if (aceMag && aceMag.length && aceSwepam && aceSwepam.length) {
    // BGSEc is a vector [Bx,By,Bz] — HAPI returns array columns
    const bx = lastValid(aceMag, 1) ?? 0;
    const by = lastValid(aceMag, 2) ?? 0;
    const bz = lastValid(aceMag, 3) ?? 0;
    const bt = lastValid(aceMag, 4) ?? Math.sqrt(bx*bx+by*by+bz*bz);
    const v  = lastValid(aceSwepam, 1) ?? 400;
    const np = lastValid(aceSwepam, 2) ?? 5;

    const newell = newellCoupling(v, by, bz);
    return {
      bx, by, bz, bt, v, np,
      newell,
      driver_raw: v * Math.max(0, -bz),
      pdyn_proxy: (np * v * v) / 1e6,
      source: "ACE",
      timestamp: aceMag[aceMag.length - 1][0],
      stale: false,
    };
  }

  // ── 3. Try NOAA RTSW ────────────────────────────────────────────
  const noaa = await fetchNOAA();
  if (noaa) return noaa;

  // ── 4. Return error placeholder ─────────────────────────────────
  return {
    bx: 0, by: 0, bz: 0, bt: 0, v: 400, np: 5,
    newell: 0, driver_raw: 0, pdyn_proxy: 0,
    source: "error",
    timestamp: new Date().toISOString(),
    stale: true,
  };
}

export async function handleSolarWindRaw(env: { AURORA_KV: KVNamespace }): Promise<any> {
  const cached = await env.AURORA_KV.get("sw:latest", "json") as SolarWindSnapshot | null;
  if (cached) return { ...cached, fromCache: true };
  return fetchSolarWind();
}
