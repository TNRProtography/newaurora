# wrangler.toml — Aurora Forecast Cloudflare Worker
#
# Setup:
#   1. Replace "your-account-id" with your CF account ID
#   2. Create KV namespace: wrangler kv:namespace create AURORA_KV
#      Then paste the binding id below
#   3. Set VAPID secrets:
#      wrangler secret put VAPID_PUBLIC_KEY
#      wrangler secret put VAPID_PRIVATE_KEY
#      wrangler secret put VAPID_SUBJECT
#   4. Deploy: wrangler deploy

name       = "aurora-forecast"
main       = "src/index.ts"
account_id = "your-account-id"

compatibility_date = "2024-07-01"
compatibility_flags = ["nodejs_compat"]

# ── KV Namespace ───────────────────────────────────────────────────
[[kv_namespaces]]
binding  = "AURORA_KV"
id       = "REPLACE_WITH_KV_NAMESPACE_ID"          # wrangler kv:namespace create AURORA_KV
preview_id = "REPLACE_WITH_PREVIEW_KV_NAMESPACE_ID"

# ── Cron Triggers ─────────────────────────────────────────────────
[triggers]
crons = ["*/5 * * * *"]   # every 5 minutes

# ── Dev server ────────────────────────────────────────────────────
[dev]
port = 8787
local_protocol = "http"

# ── Environment variables (non-secret) ────────────────────────────
[vars]
# VAPID_SUBJECT is set as a secret (not here) for security
# Add any non-secret env vars here if needed

# ── Routes (if deploying under a custom domain) ───────────────────
# [[routes]]
# pattern = "aurora.yourdomain.com/*"
# zone_name = "yourdomain.com"
