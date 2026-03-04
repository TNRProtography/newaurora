/**
 * Scheduled cron handler
 *
 * Runs every 5 minutes (set in wrangler.toml):
 *  1. Fetch latest solar wind
 *  2. Store in KV (latest snapshot + ring buffer)
 *  3. Check push thresholds for saved subscriptions
 *
 * Threshold escalation logic:
 *  - Alert at score ≥ 35 (Camera), 50 (Eye), 80 (Huge)
 *  - No more than 1 notification per 60 min per subscription
 *    unless score escalates to next level
 */

import { fetchSolarWind } from "./solarwind";
import { updateRingBuffer, computeDriverState } from "./driver";
import { geoToMlat, ovalMlat, baseVisibility, solarAltitude, darknessFactor, statusLabel } from "./visibility";
import { sendWebPush, type PushSubscription } from "./push";
import type { Env } from "./index";

const THRESHOLD_LEVELS = [35, 50, 80] as const;

export async function scheduledFetch(env: Env): Promise<void> {
  console.log("[scheduler] Starting scheduled fetch");

  // 1. Fetch solar wind
  const snap = await fetchSolarWind();
  await env.AURORA_KV.put("sw:latest", JSON.stringify(snap), { expirationTtl: 300 });

  // 2. Update ring buffer
  const ring = await updateRingBuffer(snap, env);
  const driver = computeDriverState(ring);

  console.log(`[scheduler] driver_score=${driver.score} trend=${driver.trend} source=${snap.source}`);

  // 3. Check push subscriptions
  try {
    const subsRaw = await env.AURORA_KV.get("push:subscriptions", "json") as Record<string, StoredSubscription> | null;
    if (!subsRaw) return;

    const now = Date.now();

    for (const [id, stored] of Object.entries(subsRaw)) {
      try {
        await checkAndNotify(id, stored, driver.score, snap.timestamp, env, now, subsRaw);
      } catch (err) {
        console.error(`[scheduler] Push error for ${id}:`, err);
      }
    }

    // Write back updated state
    await env.AURORA_KV.put("push:subscriptions", JSON.stringify(subsRaw), {
      expirationTtl: 86400 * 30
    });
  } catch (err) {
    console.error("[scheduler] Push check error:", err);
  }
}

interface StoredSubscription {
  subscription: PushSubscription;
  lat?: number;
  lon?: number;
  thresholds: number[]; // e.g. [35, 50]
  lastNotified?: number; // ms since epoch
  lastLevel?: number;    // last threshold level triggered
}

async function checkAndNotify(
  id: string,
  stored: StoredSubscription,
  score: number,
  ts: string,
  env: Env,
  now: number,
  allSubs: Record<string, StoredSubscription>
): Promise<void> {
  if (!stored.lat || !stored.lon) return;

  // What's the current threshold level?
  let currentLevel = 0;
  for (const t of THRESHOLD_LEVELS) {
    if (score >= t) currentLevel = t;
  }

  if (currentLevel === 0) return; // below 35, no alert needed

  const lastLevel  = stored.lastLevel ?? 0;
  const lastNotified = stored.lastNotified ?? 0;
  const minutesSince = (now - lastNotified) / 60_000;

  // Fire if: new escalation OR 60+ minutes since last
  const shouldFire = currentLevel > lastLevel || minutesSince >= 60;
  if (!shouldFire) return;

  // Check darkness for their location
  const sunAlt = solarAltitude(stored.lat, stored.lon, new Date());
  const dark   = darknessFactor(sunAlt);
  if (dark < 0.1) return; // daytime, skip

  const status = statusLabel(score);
  const mlat   = geoToMlat(stored.lat, stored.lon);

  const title = `🌌 Aurora Alert — ${status}`;
  const body  = `Score: ${score}/100 · MLAT: ${Math.round(mlat)}°\nLook south!`;

  await sendWebPush(stored.subscription, { title, body, score }, env);

  stored.lastNotified = now;
  stored.lastLevel    = currentLevel;
  allSubs[id] = stored;
}
