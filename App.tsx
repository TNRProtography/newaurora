import React from "react";
import type { ForecastData } from "../types";

interface Props {
  data: ForecastData;
}

const TREND_SYMBOL = {
  Rising:  "↑",
  Steady:  "→",
  Falling: "↓",
};

const TREND_COLOR = {
  Rising:  "#4ade80",
  Steady:  "#facc15",
  Falling: "#f87171",
};

function scoreColor(score: number): string {
  if (score >= 80) return "#a78bfa";
  if (score >= 50) return "#60a5fa";
  if (score >= 35) return "#34d399";
  if (score >= 20) return "#fbbf24";
  return "#6b7280";
}

function scoreGlow(score: number): string {
  const c = scoreColor(score);
  return `0 0 40px ${c}44, 0 0 80px ${c}22`;
}

export function ScoreCard({ data }: Props) {
  const score  = data.aurora_score;
  const driver = data.driver_score;
  const trend  = data.trend;
  const conf   = data.confidence;

  // SVG ring: 2πr ≈ 283 for r=45
  const R = 45;
  const circ = 2 * Math.PI * R;
  const dash = (score / 100) * circ;

  return (
    <div className="score-card" style={{ "--score-color": scoreColor(score) } as any}>
      {/* Confidence badge */}
      {conf !== "high" && (
        <div className="confidence-badge" data-level={conf}>
          {conf === "low" ? "⚠ Low confidence" : "ℹ Medium confidence"}
        </div>
      )}

      {!data.data_fresh && (
        <div className="stale-badge">⏱ Data delayed ({data.sw.source})</div>
      )}

      {/* Ring gauge */}
      <div className="ring-wrap">
        <svg viewBox="0 0 100 100" className="ring-svg">
          {/* Background track */}
          <circle
            cx="50" cy="50" r={R}
            fill="none"
            stroke="rgba(255,255,255,0.08)"
            strokeWidth="7"
          />
          {/* Score arc */}
          <circle
            cx="50" cy="50" r={R}
            fill="none"
            stroke={scoreColor(score)}
            strokeWidth="7"
            strokeLinecap="round"
            strokeDasharray={`${dash} ${circ}`}
            strokeDashoffset={circ / 4}
            style={{ filter: `drop-shadow(0 0 8px ${scoreColor(score)})`, transition: "stroke-dasharray 1s ease" }}
          />
          {/* Score number */}
          <text x="50" y="44" textAnchor="middle" className="ring-score">
            {score}
          </text>
          <text x="50" y="58" textAnchor="middle" className="ring-label">
            /100
          </text>
        </svg>
      </div>

      {/* Status */}
      <div className="status-label">{data.status}</div>

      {/* Trend */}
      <div className="trend-row">
        <span className="trend-chip" style={{ color: TREND_COLOR[trend] }}>
          {TREND_SYMBOL[trend]} {trend}
        </span>
        <span className="driver-chip">
          Driver {driver}
        </span>
      </div>

      {/* Visibility chances */}
      <div className="vis-row">
        <VisChip label="👁️ Eye"    pct={data.vis.eye}    />
        <VisChip label="📱 Phone"  pct={data.vis.phone}  />
        <VisChip label="📷 Camera" pct={data.vis.camera} />
      </div>

      {/* Geomagnetic latitude note */}
      <div className="mlat-note">
        Est. geomagnetic lat: <strong>{data.mlat}°</strong>
        <span className="mlat-tip" title={data.mlat_note}>ⓘ</span>
      </div>
    </div>
  );
}

function VisChip({ label, pct }: { label: string; pct: number }) {
  const color = pct >= 60 ? "#4ade80" : pct >= 30 ? "#facc15" : "#6b7280";
  return (
    <div className="vis-chip">
      <div className="vis-bar-wrap">
        <div className="vis-bar" style={{ width: `${pct}%`, background: color }} />
      </div>
      <span>{label}</span>
      <strong style={{ color }}>{pct}%</strong>
    </div>
  );
}
