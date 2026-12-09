import React from 'react'
import type { MatchChartData, TeamChartSeries } from '../../utils/matchCharts'
import styles from './MatchCharts.module.css'

interface MatchChartsProps {
  data: MatchChartData
}

const W = 520
const H = 260
const PAD = { top: 24, right: 20, bottom: 38, left: 44 }
const PLOT_W = W - PAD.left - PAD.right
const PLOT_H = H - PAD.top - PAD.bottom

function niceCeiling(rawMax: number): number {
  const safe = Math.max(6, rawMax)
  const step = safe <= 12 ? 2 : safe <= 30 ? 5 : safe <= 60 ? 10 : 20
  return Math.ceil(safe / step) * step
}

function buildTicks(maxVal: number, count = 4): number[] {
  const ticks: number[] = []
  for (let i = 0; i <= count; i++) {
    ticks.push(Math.round((maxVal * i) / count))
  }
  return Array.from(new Set(ticks))
}

export const MatchCharts: React.FC<MatchChartsProps> = ({ data }) => {
  return (
    <section className={styles.grid} aria-label="Match analytics charts">
      <ScoreVsOversChart data={data} />
      <ManhattanChart data={data} />
    </section>
  )
}

const ScoreVsOversChart: React.FC<{ data: MatchChartData }> = ({ data }) => {
  const yMax = niceCeiling(data.maxCumulativeRuns)
  const yTicks = buildTicks(yMax, 4)
  const totalOvers = Math.max(1, data.totalOvers)

  const xOf = (overPos: number) => PAD.left + (overPos / totalOvers) * PLOT_W
  const yOf = (runs: number) => PAD.top + PLOT_H - (runs / yMax) * PLOT_H

  const polylineFor = (series: TeamChartSeries) =>
    series.linePoints
      .map(p => `${xOf(p.overPos).toFixed(1)},${yOf(p.cumulativeRuns).toFixed(1)}`)
      .join(' ')

  return (
    <div className={styles.card}>
      <div className={styles.cardHead}>
        <div>
          <h3 className={styles.cardTitle}>Score vs Overs</h3>
          <p className={styles.cardSub}>Cumulative run progression across overs</p>
        </div>
        <div className={styles.legend}>
          <span className={styles.legendItem}>
            <span className={styles.dotA} />
            {data.teamA.name}
          </span>
          <span className={styles.legendItem}>
            <span className={styles.dotB} />
            {data.teamB.name}
          </span>
          <span className={styles.legendItem}>
            <span className={styles.dotWicket} />
            Wicket
          </span>
        </div>
      </div>

      <svg
        className={styles.svg}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Line graph of score against overs"
      >
        {/* Y-axis gridlines and labels */}
        {yTicks.map(tick => {
          const y = yOf(tick)
          return (
            <g key={`y-${tick}`}>
              <line
                x1={PAD.left}
                y1={y}
                x2={W - PAD.right}
                y2={y}
                className={styles.gridLine}
              />
              <text x={PAD.left - 8} y={y + 3.5} textAnchor="end" className={styles.axisLabel}>
                {tick}
              </text>
            </g>
          )
        })}

        {/* X-axis over gridlines and labels */}
        {Array.from({ length: totalOvers + 1 }, (_, ov) => {
          const x = xOf(ov)
          return (
            <g key={`x-${ov}`}>
              <line
                x1={x}
                y1={PAD.top}
                x2={x}
                y2={PAD.top + PLOT_H}
                className={styles.gridLineVert}
              />
              <text
                x={x}
                y={H - PAD.bottom + 16}
                textAnchor="middle"
                className={styles.axisLabel}
              >
                {ov === 0 ? '0' : `Ov ${ov}`}
              </text>
            </g>
          )
        })}

        {/* Axis baseline */}
        <line
          x1={PAD.left}
          y1={PAD.top + PLOT_H}
          x2={W - PAD.right}
          y2={PAD.top + PLOT_H}
          className={styles.axisLine}
        />
        <line
          x1={PAD.left}
          y1={PAD.top}
          x2={PAD.left}
          y2={PAD.top + PLOT_H}
          className={styles.axisLine}
        />

        {/* Team lines */}
        {data.teamA.linePoints.length > 1 && (
          <polyline
            fill="none"
            stroke="#3b82f6"
            strokeWidth="2.8"
            strokeLinejoin="round"
            strokeLinecap="round"
            points={polylineFor(data.teamA)}
          />
        )}
        {data.teamB.linePoints.length > 1 && (
          <polyline
            fill="none"
            stroke="#f97316"
            strokeWidth="2.8"
            strokeLinejoin="round"
            strokeLinecap="round"
            points={polylineFor(data.teamB)}
          />
        )}

        {/* Data points & wicket markers */}
        {[
          { series: data.teamA, color: '#3b82f6' },
          { series: data.teamB, color: '#f97316' },
        ].map(({ series, color }) =>
          series.linePoints.map((pt, idx) => {
            const cx = xOf(pt.overPos)
            const cy = yOf(pt.cumulativeRuns)
            const isEnd = idx === series.linePoints.length - 1 && idx > 0
            if (!pt.isWicket && !isEnd && idx !== 0) {
              return (
                <circle key={`${series.team}-${idx}`} cx={cx} cy={cy} r={2.3} fill={color}>
                  <title>
                    {series.name} · Ov {pt.overLabel}: {pt.cumulativeRuns}/{pt.wickets}
                  </title>
                </circle>
              )
            }
            if (pt.isWicket) {
              return (
                <g key={`${series.team}-w-${idx}`}>
                  <circle
                    cx={cx}
                    cy={cy}
                    r={4.8}
                    fill="#ef4444"
                    stroke="#ffffff"
                    strokeWidth="1.5"
                  >
                    <title>
                      WICKET! {series.name} · Ov {pt.overLabel}: {pt.cumulativeRuns}/{pt.wickets}
                    </title>
                  </circle>
                </g>
              )
            }
            if (isEnd) {
              return (
                <g key={`${series.team}-end`}>
                  <circle cx={cx} cy={cy} r={4.2} fill={color} stroke="#ffffff" strokeWidth="1.5">
                    <title>
                      {series.name}: {pt.cumulativeRuns}/{pt.wickets}
                    </title>
                  </circle>
                </g>
              )
            }
            return null
          }),
        )}

        {/* Axis titles */}
        <text x={W / 2} y={H - 5} textAnchor="middle" className={styles.axisTitle}>
          Overs
        </text>
        <text
          x={13}
          y={PAD.top + PLOT_H / 2}
          textAnchor="middle"
          transform={`rotate(-90 13 ${PAD.top + PLOT_H / 2})`}
          className={styles.axisTitle}
        >
          Runs
        </text>
      </svg>
    </div>
  )
}

const ManhattanChart: React.FC<{ data: MatchChartData }> = ({ data }) => {
  const yMax = niceCeiling(data.maxOverRuns)
  const yTicks = buildTicks(yMax, 4)
  const totalOvers = Math.max(1, data.totalOvers)
  const groupW = PLOT_W / totalOvers
  const barW = Math.min(26, Math.max(8, groupW * 0.32))
  const gap = Math.min(6, Math.max(2, groupW * 0.08))

  const yOf = (runs: number) => PAD.top + PLOT_H - (runs / yMax) * PLOT_H

  return (
    <div className={styles.card}>
      <div className={styles.cardHead}>
        <div>
          <h3 className={styles.cardTitle}>Manhattan of Overs</h3>
          <p className={styles.cardSub}>Runs scored &amp; wickets fallen per over</p>
        </div>
        <div className={styles.legend}>
          <span className={styles.legendItem}>
            <span className={styles.dotA} />
            {data.teamA.name}
          </span>
          <span className={styles.legendItem}>
            <span className={styles.dotB} />
            {data.teamB.name}
          </span>
          <span className={styles.legendItem}>
            <span className={styles.dotWicket} />
            Wkt
          </span>
        </div>
      </div>

      <svg
        className={styles.svg}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Manhattan bar chart of runs per over"
      >
        {/* Y-axis gridlines and labels */}
        {yTicks.map(tick => {
          const y = yOf(tick)
          return (
            <g key={`my-${tick}`}>
              <line
                x1={PAD.left}
                y1={y}
                x2={W - PAD.right}
                y2={y}
                className={styles.gridLine}
              />
              <text x={PAD.left - 8} y={y + 3.5} textAnchor="end" className={styles.axisLabel}>
                {tick}
              </text>
            </g>
          )
        })}

        {/* Axis baseline */}
        <line
          x1={PAD.left}
          y1={PAD.top + PLOT_H}
          x2={W - PAD.right}
          y2={PAD.top + PLOT_H}
          className={styles.axisLine}
        />
        <line
          x1={PAD.left}
          y1={PAD.top}
          x2={PAD.left}
          y2={PAD.top + PLOT_H}
          className={styles.axisLine}
        />

        {/* Grouped bars per over */}
        {Array.from({ length: totalOvers }, (_, idx) => {
          const barA = data.teamA.overBars[idx]
          const barB = data.teamB.overBars[idx]
          const centerX = PAD.left + groupW * (idx + 0.5)
          const xA = centerX - gap / 2 - barW
          const xB = centerX + gap / 2
          const yA = yOf(barA?.runs ?? 0)
          const yB = yOf(barB?.runs ?? 0)
          const hA = PAD.top + PLOT_H - yA
          const hB = PAD.top + PLOT_H - yB

          return (
            <g key={`ov-${idx + 1}`}>
              {/* Team A bar */}
              <rect
                x={xA}
                y={barA?.runs ? yA : PAD.top + PLOT_H - 2}
                width={barW}
                height={barA?.runs ? Math.max(2, hA) : 2}
                rx={3}
                fill="#3b82f6"
                opacity={barA?.balls ? 0.92 : 0.25}
              >
                <title>
                  {data.teamA.name} · Over {idx + 1}: {barA?.runs ?? 0} runs, {barA?.wickets ?? 0} wkt
                </title>
              </rect>
              {barA && barA.balls > 0 && (
                <text
                  x={xA + barW / 2}
                  y={Math.max(12, yA - 5)}
                  textAnchor="middle"
                  className={styles.barValue}
                >
                  {barA.runs}
                </text>
              )}
              {barA && barA.wickets > 0 && (
                <circle
                  cx={xA + barW / 2}
                  cy={Math.max(7, yA - 16)}
                  r={4.2}
                  fill="#ef4444"
                  stroke="#ffffff"
                  strokeWidth="1.2"
                >
                  <title>{barA.wickets} wicket(s) in Over {idx + 1}</title>
                </circle>
              )}

              {/* Team B bar */}
              <rect
                x={xB}
                y={barB?.runs ? yB : PAD.top + PLOT_H - 2}
                width={barW}
                height={barB?.runs ? Math.max(2, hB) : 2}
                rx={3}
                fill="#f97316"
                opacity={barB?.balls ? 0.92 : 0.25}
              >
                <title>
                  {data.teamB.name} · Over {idx + 1}: {barB?.runs ?? 0} runs, {barB?.wickets ?? 0} wkt
                </title>
              </rect>
              {barB && barB.balls > 0 && (
                <text
                  x={xB + barW / 2}
                  y={Math.max(12, yB - 5)}
                  textAnchor="middle"
                  className={styles.barValue}
                >
                  {barB.runs}
                </text>
              )}
              {barB && barB.wickets > 0 && (
                <circle
                  cx={xB + barW / 2}
                  cy={Math.max(7, yB - 16)}
                  r={4.2}
                  fill="#ef4444"
                  stroke="#ffffff"
                  strokeWidth="1.2"
                >
                  <title>{barB.wickets} wicket(s) in Over {idx + 1}</title>
                </circle>
              )}

              {/* Over label */}
              <text
                x={centerX}
                y={H - PAD.bottom + 16}
                textAnchor="middle"
                className={styles.axisLabel}
              >
                Ov {idx + 1}
              </text>
            </g>
          )
        })}

        {/* Axis titles */}
        <text x={W / 2} y={H - 5} textAnchor="middle" className={styles.axisTitle}>
          Overs
        </text>
        <text
          x={13}
          y={PAD.top + PLOT_H / 2}
          textAnchor="middle"
          transform={`rotate(-90 13 ${PAD.top + PLOT_H / 2})`}
          className={styles.axisTitle}
        >
          Runs / Over
        </text>
      </svg>
    </div>
  )
}
