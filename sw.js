import React from "react";
import type { HistoryPoint } from "../types";

interface Props {
  history: HistoryPoint[];
  currentScore: number;
}

const W = 480;
const H = 120;
const PAD_L = 32;
const PAD_R = 12;
const PAD_T = 12;
const PAD_B = 24;
const CW = W - PAD_L - PAD_R;
const CH = H - PAD_T - PAD_B;

function scoreToColor(score: number): string {
  if (score >= 80) return "#a78bfa";
  if (score >= 50) return "#60a5fa";
  if (score >= 35) return "#34d399";
  if (score >= 20) return "#fbbf24";
  return "#6b7280";
}

export function HistoryChart({ history, currentScore }: Props) {
  if (!history || history.length < 2) {
    return (
      <div className="panel">
        <div className="panel-header"><span>📈 Last 3 hours</span></div>
        <div className="chart-empty">No history yet — data will appear as it accumulates.</div>
      </div>
    );
  }

  const pts = history;
  const n   = pts.length;

  // X: distribute evenly
  const xOf = (i: number) => PAD_L + (i / (n - 1)) * CW;
  // Y: invert (0 = bottom)
  const yOf = (s: number) => PAD_T + CH - (s / 100) * CH;

  // Build polyline points
  const polyPts = pts.map((p, i) => `${xOf(i)},${yOf(p.score)}`).join(" ");

  // Filled area
  const areaD = [
    `M ${xOf(0)},${yOf(pts[0].score)}`,
    ...pts.slice(1).map((p, i) => `L ${xOf(i + 1)},${yOf(p.score)}`),
    `L ${xOf(n - 1)},${PAD_T + CH}`,
    `L ${xOf(0)},${PAD_T + CH}`,
    "Z",
  ].join(" ");

  // Time labels: first and last
  const labelFirst = formatTime(pts[0].ts);
  const labelLast  = formatTime(pts[n - 1].ts);

  // Threshold lines
  const thresholds = [
    { y: 35, label: "35", color: "#34d39966" },
    { y: 50, label: "50", color: "#60a5fa66" },
    { y: 80, label: "80", color: "#a78bfa66" },
  ];

  return (
    <div className="panel">
      <div className="panel-header">
        <span>📈 Last 3 hours — driver score</span>
        <span className="panel-badge" style={{ color: scoreToColor(currentScore) }}>
          Now: {currentScore}
        </span>
      </div>

      <div className="chart-wrap">
        <svg viewBox={`0 0 ${W} ${H}`} className="history-svg">
          <defs>
            <linearGradient id="chartGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={scoreToColor(currentScore)} stopOpacity="0.4" />
              <stop offset="100%" stopColor={scoreToColor(currentScore)} stopOpacity="0" />
            </linearGradient>
          </defs>

          {/* Grid lines at thresholds */}
          {thresholds.map(t => (
            <g key={t.y}>
              <line
                x1={PAD_L} y1={yOf(t.y)} x2={W - PAD_R} y2={yOf(t.y)}
                stroke={t.color} strokeWidth="1" strokeDasharray="4 3"
              />
              <text x={PAD_L - 4} y={yOf(t.y) + 4} textAnchor="end"
                fontSize="9" fill={t.color}>{t.label}</text>
            </g>
          ))}

          {/* Area fill */}
          <path d={areaD} fill="url(#chartGrad)" />

          {/* Line */}
          <polyline
            points={polyPts}
            fill="none"
            stroke={scoreToColor(currentScore)}
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
          />

          {/* Current point dot */}
          <circle
            cx={xOf(n - 1)} cy={yOf(pts[n - 1].score)}
            r="4"
            fill={scoreToColor(currentScore)}
            style={{ filter: `drop-shadow(0 0 4px ${scoreToColor(currentScore)})` }}
          />

          {/* Time labels */}
          <text x={xOf(0)} y={H - 4} textAnchor="start" fontSize="9" fill="#6b7280">
            {labelFirst}
          </text>
          <text x={xOf(n - 1)} y={H - 4} textAnchor="end" fontSize="9" fill="#6b7280">
            {labelLast}
          </text>
        </svg>
      </div>
    </div>
  );
}

function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")} UTC`;
  } catch {
    return iso;
  }
}
