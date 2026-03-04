/**
 * Aurora Driver Score Engine
 *
 * Converts solar wind data into a 0–100 aurora driver score using:
 *   1. Newell coupling function  dΦMP/dt  (primary)
 *   2. EWMA smoothing (α=0.3) over the KV ring-buffer
 *   3. Trend detection: compare current vs 10/30 min ago
 *   4. Dynamic pressure spike detection for "Rising" override
 */

import { SolarWindSnapshot, newellCoupling } from "./solarwind";
import type { Env } from "./index";

export interface DriverState {
  score_raw: number;     // unsmoothed 0–100
  score: number;         // EWMA-smoothed 0–100
  trend: "Rising" | "Steady" | "Falling";
  history: HistoryPoint[]; // last 3h at ~5min resolution
}

export interface HistoryPoint {
  ts: string;      // ISO
  score: number;
  newell: number;
  bz: number;
  v: number;
  np: number;
  pdyn: number;
}

const RING_KEY   = "sw:ring";
const LATEST_KEY = "sw:latest";
const RING_MAX   = 288; // 24h at 5min = 288 points

/** Newell score 0–100
 *  Quiet:    newell ≤ 100  → 0
 *  Storm:    newell ≥ 5000 → 100
 *  Linear between with soft knee
 */
export function newellScore(newell: number): number {
  if (newell <= 100) return 0;
  if (newell >= 5000) return 100;
  return Math.min(100, Math.round(((newell - 100) / (5000 - 100)) * 100));
}

/** Apply EWMA smoothing over an ordered array of scores */
function ewmaSmooth(scores: number[], alpha = 0.3): number {
  if (!scores.length) return 0;
  let s = scores[0];
  for (let i = 1; i < scores.length; i++) {
    s = alpha * scores[i] + (1 - alpha) * s;
  }
  return Math.round(s);
}

/** Fetch ring-buffer from KV, append new point, re-store */
export async function updateRingBuffer(
  snap: SolarWindSnapshot,
  env: Env
): Promise<HistoryPoint[]> {
  let ring: HistoryPoint[] = [];

  try {
    const raw = await env.AURORA_KV.get(RING_KEY, "json") as HistoryPoint[] | null;
    if (raw && Array.isArray(raw)) ring = raw;
  } catch { /* empty */ }

  const newell = newellCoupling(snap.v, snap.by, snap.bz);
  const point: HistoryPoint = {
    ts:    snap.timestamp,
    score: newellScore(newell),
    newell,
    bz:    snap.bz,
    v:     snap.v,
    np:    snap.np,
    pdyn:  snap.pdyn_proxy,
  };

  ring.push(point);
  if (ring.length > RING_MAX) ring = ring.slice(-RING_MAX);

  await env.AURORA_KV.put(RING_KEY, JSON.stringify(ring), { expirationTtl: 86400 });
  return ring;
}

/** Compute smoothed driver score + trend from ring buffer */
export function computeDriverState(ring: HistoryPoint[]): DriverState {
  if (!ring.length) {
    return { score_raw: 0, score: 0, trend: "Steady", history: [] };
  }

  const latest = ring[ring.length - 1];

  // EWMA over all available points (or last 36 = 3h)
  const window3h = ring.slice(-36);
  const smoothed = ewmaSmooth(window3h.map(p => p.score));

  // Trend: compare last point vs ~20 min ago (4 points @ 5min)
  const i20 = Math.max(0, ring.length - 4);
  const i30 = Math.max(0, ring.length - 6);
  const score20ago = ring[i20].score;
  const score30ago = ring[i30].score;

  const delta20 = latest.score - score20ago;
  const delta30 = latest.score - score30ago;

  // Dynamic pressure spike: pdyn increased > 30% in last 10 min
  const i10 = Math.max(0, ring.length - 2);
  const pdynSpike = latest.pdyn > ring[i10].pdyn * 1.3;

  let trend: DriverState["trend"] = "Steady";
  if (delta20 >= 10 || (pdynSpike && delta30 > 0)) {
    trend = "Rising";
  } else if (delta20 <= -10) {
    trend = "Falling";
  }

  // Return last 36 points (~3h) for the chart
  const history3h = ring.slice(-36);

  return {
    score_raw: latest.score,
    score: smoothed,
    trend,
    history: history3h,
  };
}

/** Thin wrapper used by /api/forecast */
export async function getDriverState(
  snap: SolarWindSnapshot,
  env: Env
): Promise<DriverState> {
  let ring: HistoryPoint[] = [];
  try {
    const raw = await env.AURORA_KV.get(RING_KEY, "json") as HistoryPoint[] | null;
    if (raw && Array.isArray(raw)) ring = raw;
  } catch { /* empty */ }

  // If ring is empty or last point is the same timestamp, don't double-push
  if (!ring.length || ring[ring.length - 1].ts !== snap.timestamp) {
    ring = await updateRingBuffer(snap, env);
  }

  return computeDriverState(ring);
}
