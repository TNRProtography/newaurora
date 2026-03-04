/**
 * Aurora Forecast Cloudflare Worker
 *
 * Endpoints:
 *   GET /api/forecast?lat=&lon=   → full forecast JSON
 *   GET /api/solarwind/raw        → latest raw solar wind values
 *   GET /api/health               → health check
 *   POST /api/push/subscribe      → store push subscription
 *   DELETE /api/push/unsubscribe  → remove push subscription
 *
 * Scheduled cron (every 5 min):
 *   - Fetch DSCOVR/ACE solar wind
 *   - Store latest snapshot + 24h ring-buffer in KV
 *   - Check thresholds & fire push notifications
 */

import { handleForecast } from "./forecast";
import { handleSolarWindRaw } from "./solarwind";
import { scheduledFetch } from "./scheduler";
import { handlePushSubscribe, handlePushUnsubscribe, firePushNotifications } from "./push";

export interface Env {
  // KV namespaces
  AURORA_KV: KVNamespace;

  // Secrets (set via wrangler secret put)
  VAPID_PUBLIC_KEY: string;
  VAPID_PRIVATE_KEY: string;
  VAPID_SUBJECT: string; // e.g. "mailto:admin@example.com"
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export default {
  // ─── HTTP handler ──────────────────────────────────────────────
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    try {
      if (path === "/api/health") {
        return json({ status: "ok", ts: new Date().toISOString() });
      }

      if (path === "/api/forecast") {
        const lat = parseFloat(url.searchParams.get("lat") ?? "");
        const lon = parseFloat(url.searchParams.get("lon") ?? "");
        if (isNaN(lat) || isNaN(lon)) {
          return json({ error: "lat and lon required" }, 400);
        }
        return json(await handleForecast(lat, lon, env, ctx));
      }

      if (path === "/api/solarwind/raw") {
        return json(await handleSolarWindRaw(env));
      }

      if (path === "/api/push/subscribe" && request.method === "POST") {
        const body = await request.json() as any;
        return json(await handlePushSubscribe(body, env));
      }

      if (path === "/api/push/unsubscribe" && request.method === "DELETE") {
        const body = await request.json() as any;
        return json(await handlePushUnsubscribe(body, env));
      }

      return json({ error: "Not found" }, 404);
    } catch (err: any) {
      console.error("Worker error:", err);
      return json({ error: err.message ?? "Internal error" }, 500);
    }
  },

  // ─── Cron scheduler ────────────────────────────────────────────
  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(scheduledFetch(env));
  },
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
