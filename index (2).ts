# 🌌 Aurora Forecast

Real-time aurora borealis/australis visibility forecast powered by NASA solar wind data.
Optimised for New Zealand (southern hemisphere), works globally.

## Architecture

```
aurora-forecast/
├── worker/          Cloudflare Worker (TypeScript)
│   └── src/
│       ├── index.ts        HTTP router + cron entry
│       ├── solarwind.ts    DSCOVR/ACE HAPI fetcher
│       ├── driver.ts       Newell coupling + EWMA score
│       ├── visibility.ts   MLAT, oval, solar alt, clouds
│       ├── forecast.ts     Full forecast assembler
│       ├── scheduler.ts    Cron: fetch + push fire
│       └── push.ts         Web Push (VAPID)
├── web/             React + Vite frontend
│   └── src/
│       ├── App.tsx
│       ├── components/     ScoreCard, SolarWindPanel, etc.
│       ├── hooks/          useForecast, useLocations, useCitySearch
│       └── types/          Shared TypeScript interfaces
├── wrangler.toml    Cloudflare Worker config
└── README.md
```

## Science

### Solar wind driver (Newell coupling function)
```
dΦMP/dt = V^(4/3) · Bt^(2/3) · |sin(θ/2)|^(8/3)
```
- V   = solar wind speed (km/s) from DSCOVR/ACE
- Bt  = total transverse IMF (nT): √(By² + Bz²)
- θ   = clock angle = atan2(By, -Bz)  [0 = northward]
- Source: Newell et al. 2007 (doi:10.1029/2006JA012015)

**Score mapping**: quiet ≈ 0–100, active ≈ 500–2000, storm ≈ >3000 → 0–100 scale

### Geomagnetic latitude approximation
Simplified IGRF-13 dipole:
```
MLAT ≈ asin( sin(lat)·sin(80.9°) + cos(lat)·cos(80.9°)·cos(lon - (-72.6°)) )
```
⚠️ Accuracy ±3–5° vs AACGM, worse at sub-auroral latitudes. Labelled in UI.

### Auroral oval boundary
```
oval_mlat = 68 - (driver_score × 0.12)
```
→ quiet (score=0): oval edge at 68° MLAT  
→ storm (score=100): oval edge at 56° MLAT  

### Darkness factor
Based on solar altitude approximation (PSA algorithm):
- sun > −6°:   daylight → factor = 0
- −12° to −6°: twilight → factor 0.2–0.7
- −18° to −12°: nautical → factor 0.7–1.0
- < −18°:       astronomical dark → factor = 1.0

### Cloud factor
From Open-Meteo (free, no API key):
```
cloud_factor = (1 - cloud_cover/100)^1.5
```

### Final aurora score
```
aurora_score = round( driver_score × darkness_factor × cloud_factor )
```

## Setup

### Prerequisites
- Node.js 18+
- Wrangler CLI: `npm install -g wrangler`
- Cloudflare account (free tier works)

### 1. Clone and install

```bash
git clone <this-repo>
cd aurora-forecast

# Install worker deps
cd worker && npm install

# Install frontend deps
cd ../web && npm install
```

### 2. Create Cloudflare KV namespace

```bash
cd worker
wrangler kv:namespace create AURORA_KV
# → Copy the id and preview_id into wrangler.toml
```

### 3. Generate and set VAPID keys

```bash
npx web-push generate-vapid-keys
# Outputs: Public Key and Private Key

cd worker
wrangler secret put VAPID_PUBLIC_KEY    # paste public key
wrangler secret put VAPID_PRIVATE_KEY   # paste private key
wrangler secret put VAPID_SUBJECT       # e.g. mailto:you@example.com
```

### 4. Configure wrangler.toml

Edit `wrangler.toml`:
- Replace `your-account-id` with your Cloudflare account ID
- Replace `REPLACE_WITH_KV_NAMESPACE_ID` with the ID from step 2

### 5. Configure frontend

```bash
cd web
cp .env.example .env.local
# Set VITE_VAPID_PUBLIC_KEY to the public key from step 3
# Set VITE_API_BASE for production (leave blank for local dev)
```

### 6. Development

```bash
# Terminal 1: start worker locally
cd worker
npm run dev
# → Runs on http://localhost:8787

# Terminal 2: start frontend
cd web
npm run dev
# → Runs on http://localhost:5173 (proxies /api to :8787)
```

### 7. Deploy

```bash
# Deploy worker
cd worker
npm run deploy

# Build and deploy frontend (e.g. Cloudflare Pages)
cd web
npm run build
# Upload dist/ to Cloudflare Pages / Netlify / Vercel
# Set VITE_API_BASE=https://aurora-forecast.<your-account>.workers.dev
```

## API Reference

### GET /api/forecast?lat=&lon=
Returns full forecast JSON for a location.

```json
{
  "aurora_score": 42,
  "status": "📱 Phone possible",
  "trend": "Rising",
  "driver_score": 65,
  "newell": 1843,
  "vis": { "camera": 55, "phone": 32, "eye": 12 },
  "sw": { "bz": -8.2, "v": 520, "np": 6.1, "source": "DSCOVR" },
  "history": [...],
  "tonight": [...],
  "confidence": "high"
}
```

### GET /api/solarwind/raw
Latest raw solar wind values.

### GET /api/health
Worker health check.

### POST /api/push/subscribe
```json
{ "subscription": {...}, "lat": -45.88, "lon": 170.50, "thresholds": [35, 50] }
```

### DELETE /api/push/unsubscribe
```json
{ "id": "subscription-uuid" }
```

## Default NZ Locations

| City         | Lat     | Lon     | MLAT (approx) |
|--------------|---------|---------|---------------|
| Auckland     | -36.85  | 174.76  | −47°          |
| Wellington   | -41.29  | 174.78  | −51°          |
| Christchurch | -43.53  | 172.64  | −53°          |
| Dunedin      | -45.88  | 170.50  | −55°          |
| Queenstown   | -45.03  | 168.66  | −54°          |
| Invercargill | -46.41  | 168.35  | −56°          |
| Lake Tekapo  | -44.01  | 170.48  | −54°          |
| Westport     | -41.75  | 171.60  | −52°          |
| Greymouth    | -42.45  | 171.21  | −52°          |

## Data Sources

| Data              | Source                          | Key required |
|-------------------|---------------------------------|--------------|
| IMF (Bx/By/Bz)    | DSCOVR H0 MAG via NASA CDAWeb   | No           |
| Solar wind V/Np   | DSCOVR H1 FC via NASA CDAWeb    | No           |
| Fallback MAG      | ACE H0 MFI via NASA CDAWeb      | No           |
| Fallback plasma   | ACE H0 SWE via NASA CDAWeb      | No           |
| Fallback fallback | NOAA RTSW JSON                  | No           |
| Cloud cover       | Open-Meteo current weather      | No           |
| City search       | Nominatim / OpenStreetMap       | No           |

## Known Limitations

1. **Geomagnetic latitude**: ±3–5° error vs AACGM (labelled in UI)
2. **Tonight forecast**: persistence extrapolation only, not a real forecast
3. **Push encryption**: MVP uses unencrypted push payload (low-sensitivity data)
4. **Propagation delay**: DSCOVR → Earth ~15–60 min (not accounted for)
5. **Ionospheric conditions**: Not modelled (affects visibility)

## License
MIT
