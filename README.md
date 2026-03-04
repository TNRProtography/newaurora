{
  "name": "aurora-forecast-worker",
  "version": "1.0.0",
  "private": true,
  "scripts": {
    "dev":    "wrangler dev --local",
    "deploy": "wrangler deploy",
    "type-check": "tsc --noEmit"
  },
  "devDependencies": {
    "@cloudflare/workers-types": "^4.20240717.0",
    "typescript": "^5.4.5",
    "wrangler": "^3.65.1"
  }
}
