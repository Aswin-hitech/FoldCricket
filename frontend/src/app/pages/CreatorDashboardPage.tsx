/**
 * Creator Dashboard – interactive platform insights, durable results & AI reviews.
 *
 * Cross-filterable like a BI report: workspace tabs focus sections, the mode
 * donut slices the report, clicking a day on a trend chart drills through to an
 * hourly breakdown, every table sorts/searches, and stored AI reviews + player
 * reviews can be inspected and regenerated on demand.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ThemeToggle } from '../../context/ThemeContext'
import {
  CreatorApiError,
  fetchCreatorInsights,
  generateCreatorAiReview,
  loginCreator,
  type ActivityPoint,
  type AiReview,
  type AiReviewBundle,
  type AnalyticsSource,
  type CommunityStats,
  type CompletedGame,
  type CreatorFilters,
  type CreatorInsights,
  type CreatorMode,
  type FeedbackSummary,
  type HourlyPoint,
  type LifetimeStats,
  type LiveRoom,
  type RecentMatch,
  type StorageHealth,
  type VisitStats,
} from '../../services/creator'
import styles from './CreatorDashboardPage.module.css'

const TOKEN_STORAGE = 'hcl_creator_token'
const AUTO_STORAGE = 'hcl_creator_autorefresh'
const REFRESH_MS = 20000
const RANGES = [7, 14, 30] as const

type Gate = 'ok' | 'needs_login' | 'not_configured'
type Drill = { kind: 'day'; date: string } | { kind: 'match'; match: RecentMatch }
type WorkspaceTab = 'all' | 'reviews' | 'results' | 'gameplay' | 'traffic'
type TrendMetricKey = 'matches' | 'deliveries' | 'runs' | 'batters' | 'new_players' | 'dead_balls'

const TREND_METRICS: {
  key: TrendMetricKey
  label: string
  unit: string
  accent: string
  pick: (point: ActivityPoint) => number
}[] = [
  { key: 'matches', label: 'Matches', unit: 'matches', accent: 'var(--color-team-a)', pick: p => p.matches },
  { key: 'deliveries', label: 'Deliveries', unit: 'deliveries', accent: 'var(--color-team-b)', pick: p => p.deliveries },
  { key: 'runs', label: 'Runs', unit: 'runs', accent: 'var(--color-warning)', pick: p => p.runs },
  { key: 'batters', label: 'Active batters', unit: 'batters', accent: 'var(--color-info)', pick: p => p.batters },
  { key: 'new_players', label: 'New players', unit: 'players', accent: 'var(--color-success)', pick: p => p.new_players },
  { key: 'dead_balls', label: 'Dead balls', unit: 'dead balls', accent: 'var(--color-danger)', pick: p => p.dead_balls },
]

function asUtc(iso: string): Date {
  return new Date(/[zZ]|[+-]\d{2}:\d{2}$/.test(iso) ? iso : `${iso}Z`)
}

function formatWhen(iso: string): string {
  return asUtc(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  })
}

function formatDay(iso: string): string {
  return asUtc(`${iso}T00:00:00Z`).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })
}

function formatWeekday(iso: string): string {
  return asUtc(`${iso}T00:00:00Z`).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })
}

function formatHour(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`
}

function percent(value: number | null): string {
  return value === null ? '—' : `${Math.round(value * 100)}%`
}

function humanStatus(status: string): string {
  return status.replace(/_/g, ' ').toLowerCase()
}

function winnerLabel(match: Pick<RecentMatch, 'winner' | 'team_a' | 'team_b'>): string {
  if (match.winner === 'A') return match.team_a
  if (match.winner === 'B') return match.team_b
  if (match.winner === 'TIE') return 'Tie'
  return 'In progress'
}

function matchDay(match: RecentMatch): string {
  return match.created_at.slice(0, 10)
}

function movingAverage(values: number[], window = 7): number[] {
  return values.map((_, index) => {
    const slice = values.slice(Math.max(0, index - window + 1), index + 1)
    return slice.reduce((sum, value) => sum + value, 0) / slice.length
  })
}

function completedGameToRecentMatch(game: CompletedGame): RecentMatch {
  return {
    id: game.id,
    join_code: game.join_code || '—',
    mode: game.mode || 'SOLO',
    completed: true,
    team_a: game.team_a || 'Team A',
    team_b: game.team_b || 'Team B',
    team_a_score: game.team_a_score,
    team_b_score: game.team_b_score,
    winner: game.winner,
    result_summary: game.result_summary,
    overs: game.overs,
    deliveries: game.deliveries,
    dead_balls: game.dead_balls,
    created_at: game.played_at,
    duration_minutes: game.duration_minutes ?? null,
  }
}

// ---------------------------------------------------------------------------
// Small reusable pieces
// ---------------------------------------------------------------------------

const Sparkline: React.FC<{ values: number[]; color: string }> = ({ values, color }) => {
  if (values.length < 2) return <span className={styles.sparkPlaceholder} />
  const max = Math.max(1, ...values)
  const step = 100 / (values.length - 1)
  const points = values
    .map((value, index) => `${(index * step).toFixed(2)},${(28 - (value / max) * 22).toFixed(2)}`)
    .join(' ')
  return (
    <svg
      className={styles.spark}
      viewBox="0 0 100 30"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <polygon points={`0,30 ${points} 100,30`} fill={color} opacity="0.12" />
      <polyline
        points={points}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}

const Delta: React.FC<{
  current: number
  previous: number
  invert?: boolean
  format?: 'pct' | 'pp'
}> = ({ current, previous, invert, format = 'pct' }) => {
  if (!previous) {
    if (!current) return <span className={styles.delta} data-tone="flat">–</span>
    return (
      <span className={styles.delta} data-tone="up" title="No activity in the previous period">
        new
      </span>
    )
  }
  const change =
    format === 'pp' ? (current - previous) * 100 : ((current - previous) / previous) * 100
  const flat = Math.abs(change) < 0.5
  const rising = change > 0
  const good = invert ? !rising : rising
  const tone = flat ? 'flat' : good ? 'up' : 'down'
  const label = `${rising ? '+' : ''}${change.toFixed(format === 'pp' ? 1 : 0)}${
    format === 'pp' ? 'pp' : '%'
  }`
  return (
    <span className={styles.delta} data-tone={tone} title={`${label} vs previous period`}>
      {flat ? '–' : `${rising ? '▲' : '▼'} ${Math.abs(change).toFixed(format === 'pp' ? 1 : 0)}${
        format === 'pp' ? 'pp' : '%'
      }`}
    </span>
  )
}

const KpiCard: React.FC<{
  label: string
  value: string
  hint: string
  accent?: string
  spark?: number[]
  delta?: React.ReactNode
}> = ({ label, value, hint, accent, spark, delta }) => (
  <div className={styles.kpi} style={accent ? { borderTopColor: accent } : undefined}>
    <div className={styles.kpiTop}>
      <span className={styles.kpiLabel}>{label}</span>
      {delta}
    </div>
    <span className={styles.kpiValue}>{value}</span>
    <span className={styles.kpiHint}>{hint}</span>
    {spark && accent ? <Sparkline values={spark} color={accent} /> : null}
  </div>
)

// ---------------------------------------------------------------------------
// Storage health & verification strip
// ---------------------------------------------------------------------------

const StorageStrip: React.FC<{
  storage?: StorageHealth
  feedbackTotal: number
  aiTotal: number
  source: AnalyticsSource
}> = ({ storage, feedbackTotal, aiTotal, source }) => {
  const pills = [
    {
      label: 'Match History',
      value: `${(storage?.match_history_rows ?? 0).toLocaleString()} matches`,
      ok: true,
    },
    {
      label: 'Ball Telemetry',
      value: `${(storage?.delivery_rows ?? 0).toLocaleString()} deliveries`,
      ok: true,
    },
    {
      label: 'Player Stats',
      value: `${(storage?.player_stat_rows ?? 0).toLocaleString()} stat rows`,
      ok: true,
    },
    {
      label: 'Player Reviews',
      value: `${feedbackTotal.toLocaleString()} total (${storage?.feedback_rows ?? 0} local)`,
      ok: true,
    },
    {
      label: 'AI Reviews',
      value: `${aiTotal.toLocaleString()} stored (${storage?.supabase_ai_reviews ?? 0} Supabase)`,
      ok: aiTotal > 0,
    },
    {
      label: 'Supabase Sync',
      value:
        source === 'supabase'
          ? `${storage?.supabase_bucket || 'bucket'} · ${storage?.supabase_matches ?? 0} matches`
          : source === 'not_configured'
            ? 'Supabase off'
            : 'Supabase unreachable',
      ok: source === 'supabase',
    },
  ]

  return (
    <section className={styles.storageStrip} aria-label="Data storage verification">
      <span className={styles.storageLead}>Storage &amp; Pipeline</span>
      <div className={styles.storagePills}>
        {pills.map(item => (
          <span key={item.label} className={styles.storagePill} data-ok={item.ok ? 'true' : 'false'}>
            <span className={styles.storageDot} />
            <span className={styles.storageName}>{item.label}:</span>
            <b>{item.value}</b>
          </span>
        ))}
      </div>
    </section>
  )
}

// ---------------------------------------------------------------------------
// AI Reviews & Analyst Studio
// ---------------------------------------------------------------------------

const HealthGauge: React.FC<{ score: number; grade: string }> = ({ score, grade }) => {
  const radius = 36
  const circumference = 2 * Math.PI * radius
  const clamped = Math.max(0, Math.min(100, score))
  const strokeOffset = circumference * (1 - clamped / 100)
  const color =
    clamped >= 82
      ? 'var(--color-success)'
      : clamped >= 65
        ? 'var(--color-team-a)'
        : 'var(--color-warning)'

  return (
    <div className={styles.healthGauge} aria-label={`Platform health ${clamped} out of 100, grade ${grade}`}>
      <svg viewBox="0 0 90 90" className={styles.healthSvg}>
        <circle cx="45" cy="45" r={radius} fill="none" stroke="var(--color-border)" strokeWidth="8" />
        <circle
          cx="45"
          cy="45"
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeOffset}
          transform="rotate(-90 45 45)"
          className={styles.healthArc}
        />
        <text x="45" y="43" textAnchor="middle" className={styles.healthScore}>
          {clamped}
        </text>
        <text x="45" y="57" textAnchor="middle" className={styles.healthGrade}>
          Grade {grade}
        </text>
      </svg>
    </div>
  )
}

const AiReviewPanel: React.FC<{
  bundle?: AiReviewBundle
  generating: boolean
  onGenerate: () => void
  onSelectCategoryFilter?: (category: string) => void
}> = ({ bundle, generating, onGenerate, onSelectCategoryFilter }) => {
  const history = bundle?.history ?? []
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const active: AiReview | undefined = useMemo(() => {
    if (!history.length) return bundle?.latest
    if (selectedId) {
      const match = history.find(item => item.id === selectedId)
      if (match) return match
    }
    return bundle?.latest ?? history[0]
  }, [bundle, history, selectedId])

  if (!active) {
    return (
      <section className={styles.aiCard}>
        <div className={styles.cardHeadRow}>
          <div>
            <span className={styles.aiEyebrow}>AI Analyst &amp; Reviews</span>
            <h3 className={styles.cardTitle}>Platform Review</h3>
          </div>
          <button type="button" className={styles.aiGenBtn} onClick={onGenerate} disabled={generating}>
            {generating ? 'Analyzing…' : '✨ Generate AI Review'}
          </button>
        </div>
        <p className={styles.empty}>Click Generate AI Review to analyze and store a platform snapshot.</p>
      </section>
    )
  }

  const sentimentTotal =
    (active.sentiment?.positive ?? 0) +
    (active.sentiment?.neutral ?? 0) +
    (active.sentiment?.critical ?? 0)

  return (
    <section className={styles.aiCard} aria-label="AI Creator Review">
      <div className={styles.aiTop}>
        <HealthGauge score={active.health_score} grade={active.grade} />

        <div className={styles.aiMain}>
          <div className={styles.aiMetaRow}>
            <span className={styles.aiEyebrow}>
              {active.engine === 'gemini' ? '✨ Gemini AI Review' : '🧠 Analyst AI Review'}
            </span>
            <span className={styles.aiBadge}>
              {active.window_days}d window{active.mode_filter ? ` · ${active.mode_filter}` : ''}
            </span>
            <span className={styles.aiTimestamp}>Stored {formatWhen(active.created_at)}</span>
          </div>
          <h3 className={styles.aiHeadline}>{active.headline}</h3>
          <p className={styles.aiSummary}>{active.summary}</p>

          {sentimentTotal > 0 && (
            <div className={styles.sentimentWrap}>
              <div className={styles.sentimentBar} aria-label="Review sentiment split">
                <span
                  className={styles.sentimentPos}
                  style={{ width: `${((active.sentiment.positive ?? 0) / sentimentTotal) * 100}%` }}
                  title={`Positive (4-5★): ${active.sentiment.positive}`}
                />
                <span
                  className={styles.sentimentNeu}
                  style={{ width: `${((active.sentiment.neutral ?? 0) / sentimentTotal) * 100}%` }}
                  title={`Neutral (3★): ${active.sentiment.neutral}`}
                />
                <span
                  className={styles.sentimentNeg}
                  style={{ width: `${((active.sentiment.critical ?? 0) / sentimentTotal) * 100}%` }}
                  title={`Critical (1-2★): ${active.sentiment.critical}`}
                />
              </div>
              <div className={styles.sentimentLegend}>
                <span>Positive <b>{active.sentiment.positive}</b></span>
                <span>Neutral <b>{active.sentiment.neutral}</b></span>
                <span>Critical <b>{active.sentiment.critical}</b></span>
                {active.sentiment.top_themes?.length > 0 && onSelectCategoryFilter && (
                  <span className={styles.sentimentThemes}>
                    Themes:{' '}
                    {active.sentiment.top_themes.map(theme => (
                      <button
                        key={theme}
                        type="button"
                        className={styles.themeLink}
                        onClick={() => onSelectCategoryFilter(theme)}
                      >
                        {theme}
                      </button>
                    ))}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        <div className={styles.aiActions}>
          <button
            type="button"
            className={styles.aiGenBtn}
            onClick={() => {
              setSelectedId(null)
              onGenerate()
            }}
            disabled={generating}
          >
            {generating ? 'Analyzing…' : '✨ Generate Fresh Review'}
          </button>
          {history.length > 1 && (
            <label className={styles.aiHistoryPicker}>
              <span>Stored history ({bundle?.total_stored ?? history.length})</span>
              <select
                value={active.id}
                onChange={e => setSelectedId(e.target.value)}
                aria-label="Select stored AI review"
              >
                {history.map((item, idx) => (
                  <option key={item.id} value={item.id}>
                    {idx === 0 ? 'Latest · ' : ''}
                    {formatWhen(item.created_at)} · {item.grade} ({item.health_score})
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </div>

      <div className={styles.aiHighlightGrid}>
        {active.highlights.map(item => (
          <div key={item.id} className={styles.aiHighlight} data-status={item.status}>
            <div className={styles.aiHighlightTop}>
              <span className={styles.aiHighlightArea}>{item.area}</span>
              <span className={styles.aiHighlightMetric}>{item.metric}</span>
            </div>
            <strong className={styles.aiHighlightTitle}>{item.title}</strong>
            <p className={styles.aiHighlightDetail}>{item.detail}</p>
          </div>
        ))}
      </div>

      {active.recommendations.length > 0 && (
        <div className={styles.aiRecs}>
          <span className={styles.aiRecHeading}>Actionable Recommendations</span>
          <div className={styles.aiRecList}>
            {active.recommendations.map((rec, index) => (
              <div key={`${rec.title}-${index}`} className={styles.aiRecItem}>
                <span className={styles.aiPriority} data-priority={rec.priority}>
                  {rec.priority}
                </span>
                <div>
                  <strong className={styles.aiRecTitle}>{rec.title}</strong>
                  <p className={styles.aiRecText}>{rec.rationale}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Interactive Charts
// ---------------------------------------------------------------------------

const TimeChart: React.FC<{
  points: ActivityPoint[]
  title: string
  defaultMetric?: TrendMetricKey
  allowMetricSwitch?: boolean
  selectedDate: string | null
  onSelectDate: (date: string) => void
}> = ({ points, title, defaultMetric = 'matches', allowMetricSwitch = true, selectedDate, onSelectDate }) => {
  const [hover, setHover] = useState<number | null>(null)
  const [metricKey, setMetricKey] = useState<TrendMetricKey>(defaultMetric)

  const activeMetric = TREND_METRICS.find(m => m.key === metricKey) ?? TREND_METRICS[0]
  const values = points.map(activeMetric.pick)
  const max = Math.max(1, ...values)
  const total = values.reduce((sum, value) => sum + value, 0)
  const trend = movingAverage(values)
  const trendPoints = trend
    .map((value, index) => {
      const x = points.length === 1 ? 50 : ((index + 0.5) / points.length) * 100
      const y = 97 - (value / max) * 92
      return `${x.toFixed(2)},${y.toFixed(2)}`
    })
    .join(' ')

  return (
    <div className={`${styles.card} ${styles.chart}`}>
      <div className={styles.chartHeader}>
        <div>
          <h3 className={styles.cardTitle}>{allowMetricSwitch ? `${activeMetric.label} per day` : title}</h3>
          <p className={styles.cardSub}>
            {total.toLocaleString()} {activeMetric.unit} · click a bar to drill through
          </p>
        </div>
        <span className={styles.chartPeak}>peak {max.toLocaleString()}</span>
      </div>

      {allowMetricSwitch && (
        <div className={styles.metricTabs} role="tablist" aria-label="Chart metric">
          {TREND_METRICS.map(item => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={metricKey === item.key}
              className={styles.metricTab}
              data-active={metricKey === item.key ? 'true' : undefined}
              onClick={() => setMetricKey(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      <div
        className={styles.chartPlot}
        role="group"
        aria-label={`${activeMetric.unit} per day`}
        onMouseLeave={() => setHover(null)}
      >
        {[0, 1, 2, 3].map(line => (
          <span key={line} className={styles.gridLine} style={{ top: `${line * 33.3}%` }} />
        ))}
        <div className={styles.bars}>
          {points.map((point, index) => {
            const value = values[index]
            const height = value ? Math.max(4, (value / max) * 100) : 1.5
            const isSelected = selectedDate === point.date
            const isDimmed = Boolean(selectedDate && !isSelected)
            return (
              <button
                key={point.date}
                type="button"
                className={styles.barSlot}
                data-selected={isSelected ? 'true' : undefined}
                data-dimmed={isDimmed ? 'true' : undefined}
                aria-pressed={isSelected}
                aria-label={`${formatDay(point.date)}: ${value.toLocaleString()} ${activeMetric.unit}`}
                onClick={() => onSelectDate(point.date)}
                onMouseEnter={() => setHover(index)}
                onFocus={() => setHover(index)}
                onBlur={() => setHover(null)}
              >
                <span
                  className={styles.bar}
                  data-zero={value === 0 ? 'true' : undefined}
                  style={
                    value
                      ? { height: `${height}%`, background: activeMetric.accent }
                      : { height: `${height}%` }
                  }
                />
                {hover === index && (
                  <span className={styles.tooltip} role="tooltip">
                    <strong>{formatWeekday(point.date)}</strong>
                    <span>
                      <em>Matches</em>
                      <b>
                        {point.matches.toLocaleString()} ({point.solo_matches}S/{point.team_matches}T)
                      </b>
                    </span>
                    <span>
                      <em>Deliveries</em>
                      <b>{point.deliveries.toLocaleString()}</b>
                    </span>
                    <span>
                      <em>Runs</em>
                      <b>{point.runs.toLocaleString()}</b>
                    </span>
                    <span>
                      <em>Batters</em>
                      <b>{point.batters.toLocaleString()}</b>
                    </span>
                    <span>
                      <em>New players</em>
                      <b>{point.new_players.toLocaleString()}</b>
                    </span>
                    <span>
                      <em>Dead balls</em>
                      <b>{point.dead_balls.toLocaleString()}</b>
                    </span>
                  </span>
                )}
              </button>
            )
          })}
        </div>
        {points.length > 1 && (
          <svg
            className={styles.trend}
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <polyline
              points={trendPoints}
              fill="none"
              stroke={activeMetric.accent}
              strokeWidth="1.5"
              strokeDasharray="4 3"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        )}
      </div>
      <div className={styles.axis}>
        <span>{points.length ? formatDay(points[0].date) : ''}</span>
        <span>{points.length ? formatDay(points[Math.floor(points.length / 2)].date) : ''}</span>
        <span>{points.length ? formatDay(points[points.length - 1].date) : ''}</span>
      </div>
      <p className={styles.chartFoot}>Dashed line · 7-day moving average</p>
    </div>
  )
}

const HourlyBars: React.FC<{ points: HourlyPoint[] }> = ({ points }) => {
  const [hoverHour, setHoverHour] = useState<number | null>(null)
  const max = Math.max(1, ...points.map(point => point.deliveries))
  return (
    <div className={styles.hourly} role="img" aria-label="Deliveries per hour" onMouseLeave={() => setHoverHour(null)}>
      {points.map(point => (
        <div
          key={point.hour}
          className={styles.hourSlot}
          onMouseEnter={() => setHoverHour(point.hour)}
          title={`${formatHour(point.hour)} — ${point.deliveries} deliveries · ${point.matches} matches`}
        >
          <span
            className={styles.hourBar}
            data-zero={point.deliveries === 0 ? 'true' : undefined}
            style={{ height: point.deliveries ? `${Math.max(5, (point.deliveries / max) * 100)}%` : '2%' }}
          />
          {hoverHour === point.hour && (
            <span className={styles.hourTooltip}>
              <b>{formatHour(point.hour)} UTC</b> · {point.deliveries} balls · {point.matches} matches
            </span>
          )}
        </div>
      ))}
      <div className={styles.hourAxis}>
        <span>00</span>
        <span>06</span>
        <span>12</span>
        <span>18</span>
        <span>23</span>
      </div>
    </div>
  )
}

const HourlyActivityCard: React.FC<{ points: HourlyPoint[]; date: string | null }> = ({ points, date }) => {
  const totalDeliveries = points.reduce((s, p) => s + p.deliveries, 0)
  const peak = points.reduce((best, p) => (p.deliveries > best.deliveries ? p : best), points[0] ?? { hour: 0, deliveries: 0, matches: 0 })

  return (
    <div className={`${styles.card} ${styles.chart}`}>
      <div className={styles.chartHeader}>
        <div>
          <h3 className={styles.cardTitle}>24-hour rhythm (UTC)</h3>
          <p className={styles.cardSub}>
            {date ? `Hourly activity on ${formatDay(date)}` : 'Delivery & match distribution across hours'}
          </p>
        </div>
        <span className={styles.chartPeak}>
          {peak && peak.deliveries > 0 ? `peak ${formatHour(peak.hour)}` : `${totalDeliveries} balls`}
        </span>
      </div>
      <HourlyBars points={points} />
      <div className={styles.visitFoot}>
        <span>
          <b>{totalDeliveries.toLocaleString()}</b> committed balls
        </span>
        <span>
          <b>{points.reduce((s, p) => s + p.matches, 0).toLocaleString()}</b> match starts
        </span>
      </div>
    </div>
  )
}

const ModeDonut: React.FC<{
  solo: number
  team: number
  mode: CreatorMode | null
  onSelectMode: (mode: CreatorMode | null) => void
}> = ({ solo, team, mode, onSelectMode }) => {
  const total = solo + team
  const radius = 42
  const circumference = 2 * Math.PI * radius
  const soloShare = total ? solo / total : 0
  const teamShare = total ? team / total : 0

  const toggle = (next: CreatorMode) => onSelectMode(mode === next ? null : next)

  return (
    <div className={styles.card}>
      <h3 className={styles.cardTitle}>Match modes</h3>
      <p className={styles.cardSub}>
        {mode ? `Filtered to ${mode.toLowerCase()} · click again to reset` : 'Click a slice to cross-filter'}
      </p>
      <div className={styles.donutWrap}>
        <svg viewBox="0 0 110 110" className={styles.donut} role="img" aria-label="Solo vs team matches">
          <circle cx="55" cy="55" r={radius} fill="none" stroke="var(--color-border)" strokeWidth="13" />
          {total > 0 && (
            <>
              <circle
                cx="55"
                cy="55"
                r={radius}
                fill="none"
                stroke="var(--color-team-a)"
                strokeWidth={mode === 'SOLO' ? 16 : 13}
                strokeLinecap="round"
                strokeDasharray={`${circumference * soloShare} ${circumference}`}
                transform="rotate(-90 55 55)"
                className={styles.donutSlice}
                data-dimmed={mode === 'TEAM' ? 'true' : undefined}
                onClick={() => toggle('SOLO')}
              >
                <title>{`Solo: ${solo} matches`}</title>
              </circle>
              <circle
                cx="55"
                cy="55"
                r={radius}
                fill="none"
                stroke="var(--color-team-b)"
                strokeWidth={mode === 'TEAM' ? 16 : 13}
                strokeLinecap="round"
                strokeDasharray={`${circumference * teamShare} ${circumference}`}
                transform={`rotate(${-90 + soloShare * 360} 55 55)`}
                className={styles.donutSlice}
                data-dimmed={mode === 'SOLO' ? 'true' : undefined}
                onClick={() => toggle('TEAM')}
              >
                <title>{`Team: ${team} matches`}</title>
              </circle>
            </>
          )}
          <text x="55" y="51" textAnchor="middle" className={styles.donutTotal}>
            {total.toLocaleString()}
          </text>
          <text x="55" y="66" textAnchor="middle" className={styles.donutCaption}>
            {mode ? `${mode} matches` : 'matches'}
          </text>
        </svg>
        <div className={styles.legend}>
          <button
            type="button"
            className={styles.legendRow}
            data-active={mode === 'SOLO' ? 'true' : undefined}
            aria-pressed={mode === 'SOLO'}
            onClick={() => toggle('SOLO')}
          >
            <span className={styles.swatch} data-color="a" />
            <span className={styles.legendLabel}>Solo (1v1)</span>
            <span className={styles.legendValue}>{solo.toLocaleString()}</span>
          </button>
          <button
            type="button"
            className={styles.legendRow}
            data-active={mode === 'TEAM' ? 'true' : undefined}
            aria-pressed={mode === 'TEAM'}
            onClick={() => toggle('TEAM')}
          >
            <span className={styles.swatch} data-color="b" />
            <span className={styles.legendLabel}>Team</span>
            <span className={styles.legendValue}>{team.toLocaleString()}</span>
          </button>
          <div className={styles.legendRow}>
            <span className={styles.swatch} data-color="muted" />
            <span className={styles.legendLabel}>Team share</span>
            <span className={styles.legendValue}>{percent(total ? teamShare : null)}</span>
          </div>
        </div>
      </div>
    </div>
  )
}

const DeliveryMix: React.FC<{ mix: Record<string, number>; wicketMix?: Record<string, number> }> = ({
  mix,
  wicketMix,
}) => {
  const [view, setView] = useState<'scoring' | 'wickets'>('scoring')
  const picks = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => ({
    label: String(n),
    runsCount: mix[String(n)] ?? 0,
    outCount: wicketMix?.[String(n)] ?? 0,
  }))
  const outs = mix.out ?? 0
  const dead = mix.dead ?? 0
  const scoringTotal = picks.reduce((sum, pick) => sum + pick.runsCount, 0)
  const wicketsTotal = picks.reduce((sum, pick) => sum + pick.outCount, 0)
  const activeTotal = view === 'scoring' ? scoringTotal : wicketsTotal
  const max = Math.max(
    1,
    ...picks.map(pick => (view === 'scoring' ? pick.runsCount : pick.outCount))
  )
  const totalRuns = picks.reduce((sum, pick) => sum + Number(pick.label) * pick.runsCount, 0)
  const avgPerScoringBall = scoringTotal ? (totalRuns / scoringTotal).toFixed(2) : '—'

  return (
    <div className={styles.card}>
      <div className={styles.cardHeadRow}>
        <div>
          <h3 className={styles.cardTitle}>1–10 Pick meta</h3>
          <p className={styles.cardSub}>
            {view === 'scoring'
              ? `${scoringTotal.toLocaleString()} scoring deliveries · avg ${avgPerScoringBall} runs/ball`
              : `${outs.toLocaleString()} wickets by matched pick`}
          </p>
        </div>
        <div className={styles.miniToggle} role="group" aria-label="Pick mix view">
          <button
            type="button"
            data-active={view === 'scoring' ? 'true' : undefined}
            onClick={() => setView('scoring')}
          >
            Runs
          </button>
          <button
            type="button"
            data-active={view === 'wickets' ? 'true' : undefined}
            onClick={() => setView('wickets')}
          >
            Outs
          </button>
        </div>
      </div>
      <div className={styles.mixRows}>
        {picks.map(pick => {
          const count = view === 'scoring' ? pick.runsCount : pick.outCount
          const share = activeTotal ? Math.round((count / activeTotal) * 100) : 0
          return (
            <div
              key={pick.label}
              className={styles.mixRow}
              title={`Pick ${pick.label}: ${pick.runsCount} scoring · ${pick.outCount} wickets`}
            >
              <span className={styles.mixLabel}>{pick.label}</span>
              <div className={styles.mixTrack}>
                <div
                  className={styles.mixBar}
                  data-tone={view === 'wickets' ? 'danger' : undefined}
                  style={{ width: `${(count / max) * 100}%` }}
                />
              </div>
              <span className={styles.mixValue}>
                {count.toLocaleString()} · {share}%
              </span>
            </div>
          )
        })}
      </div>
      <div className={styles.mixStats}>
        <div className={styles.mixStat}>
          <span className={styles.mixStatLabel}>Wickets</span>
          <span className={styles.mixStatValue}>{outs.toLocaleString()}</span>
        </div>
        <div className={styles.mixStat}>
          <span className={styles.mixStatLabel}>Dead balls</span>
          <span className={styles.mixStatValue}>{dead.toLocaleString()}</span>
        </div>
      </div>
    </div>
  )
}

const Leaderboard: React.FC<{
  batters: CreatorInsights['top_batters']
  bowlers: CreatorInsights['top_bowlers']
}> = ({ batters, bowlers }) => {
  const [tab, setTab] = useState<'both' | 'batters' | 'bowlers'>('both')
  const maxRuns = Math.max(1, ...batters.map(batter => batter.runs))
  const maxWickets = Math.max(1, ...bowlers.map(bowler => bowler.wickets))

  return (
    <div className={styles.card}>
      <div className={styles.cardHeadRow}>
        <div>
          <h3 className={styles.cardTitle}>Standout players</h3>
          <p className={styles.cardSub}>Top run-scorers &amp; wicket-takers</p>
        </div>
        <div className={styles.miniToggle} role="group" aria-label="Leaderboard view">
          <button type="button" data-active={tab === 'both' ? 'true' : undefined} onClick={() => setTab('both')}>
            Both
          </button>
          <button type="button" data-active={tab === 'batters' ? 'true' : undefined} onClick={() => setTab('batters')}>
            Bat
          </button>
          <button type="button" data-active={tab === 'bowlers' ? 'true' : undefined} onClick={() => setTab('bowlers')}>
            Bowl
          </button>
        </div>
      </div>
      <div className={styles.leaderGrid} data-single={tab !== 'both' ? 'true' : undefined}>
        {tab !== 'bowlers' && (
          <div>
            <h4 className={styles.leaderHeading}>🏏 Batters</h4>
            {batters.length === 0 ? (
              <p className={styles.empty}>No batting data yet.</p>
            ) : (
              batters.map((batter, index) => {
                const sr = batter.balls ? Math.round((batter.runs / batter.balls) * 100) : 0
                return (
                  <div key={`${batter.name}-${index}`} className={styles.leaderRow}>
                    <span
                      className={styles.leaderFill}
                      style={{ width: `${(batter.runs / maxRuns) * 100}%` }}
                    />
                    <span className={styles.leaderRank}>{index + 1}</span>
                    <span className={styles.leaderName}>{batter.name}</span>
                    <span className={styles.leaderMeta}>
                      <b>{batter.runs}</b> ({batter.balls}b · SR {sr})
                    </span>
                  </div>
                )
              })
            )}
          </div>
        )}
        {tab !== 'batters' && (
          <div>
            <h4 className={styles.leaderHeading}>🎯 Bowlers</h4>
            {bowlers.length === 0 ? (
              <p className={styles.empty}>No wickets yet.</p>
            ) : (
              bowlers.map((bowler, index) => {
                const balls = bowler.balls ?? 0
                const econ = balls > 0 && bowler.runs_conceded !== undefined
                  ? (bowler.runs_conceded / (balls / 6)).toFixed(1)
                  : null
                return (
                  <div key={`${bowler.name}-${index}`} className={styles.leaderRow}>
                    <span
                      className={styles.leaderFill}
                      style={{ width: `${(bowler.wickets / maxWickets) * 100}%` }}
                    />
                    <span className={styles.leaderRank}>{index + 1}</span>
                    <span className={styles.leaderName}>{bowler.name}</span>
                    <span className={styles.leaderMeta}>
                      <b>{bowler.wickets} wkts</b>
                      {econ ? ` · ${econ} ec` : ''}
                    </span>
                  </div>
                )
              })
            )}
          </div>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// All-time panels
// ---------------------------------------------------------------------------

const sourceNote = (source: AnalyticsSource): string | null => {
  if (source === 'not_configured') {
    return 'Supabase external log sync is not configured; local durable logs remain active.'
  }
  if (source === 'unavailable') {
    return 'Supabase logs are temporarily unreachable; showing local durable records.'
  }
  return null
}

const Stars: React.FC<{ rating: number | null; size?: 'sm' | 'lg' }> = ({ rating, size = 'sm' }) => {
  const filled = Math.max(0, Math.min(5, Math.round(rating ?? 0)))
  return (
    <span className={styles.stars} data-size={size} aria-label={`${rating ?? 0} out of 5`}>
      {[1, 2, 3, 4, 5].map(star => (
        <span key={star} className={styles.star} data-filled={star <= filled ? 'true' : undefined}>
          ★
        </span>
      ))}
    </span>
  )
}

const VisitTrend: React.FC<{ visits: VisitStats; source: AnalyticsSource }> = ({ visits, source }) => {
  const [hoverDay, setHoverDay] = useState<string | null>(null)
  const max = Math.max(1, ...visits.activity.map(point => point.visits))
  const note = sourceNote(source)
  const hasActivity = visits.activity.some(point => point.visits > 0)
  const first = visits.activity[0]?.date
  const last = visits.activity[visits.activity.length - 1]?.date

  return (
    <div className={`${styles.card} ${styles.chart}`}>
      <div className={styles.cardHeadRow}>
        <div>
          <h3 className={styles.cardTitle}>Visitors</h3>
          <p className={styles.cardSub}>
            {visits.total_visits.toLocaleString()} visits ·{' '}
            {visits.unique_visitors.toLocaleString()} unique visitors all-time
          </p>
        </div>
        <span className={styles.chartPeak}>{visits.visits_today.toLocaleString()} today</span>
      </div>

      {hasActivity ? (
        <>
          <div
            className={styles.visitPlot}
            role="img"
            aria-label="Visits over the last 30 days"
            onMouseLeave={() => setHoverDay(null)}
          >
            {visits.activity.map(point => (
              <div
                key={point.date}
                className={styles.visitSlot}
                onMouseEnter={() => setHoverDay(point.date)}
                title={`${formatWeekday(point.date)} — ${point.visits.toLocaleString()} visits · ${point.visitors.toLocaleString()} unique`}
              >
                <span
                  className={styles.visitBar}
                  data-zero={point.visits === 0 ? 'true' : undefined}
                  style={{
                    height: point.visits ? `${Math.max(4, (point.visits / max) * 100)}%` : '2%',
                  }}
                />
                {hoverDay === point.date && (
                  <span className={styles.visitTooltip}>
                    <strong>{formatDay(point.date)}</strong>
                    <span>{point.visits.toLocaleString()} visits</span>
                    <span>{point.visitors.toLocaleString()} unique</span>
                  </span>
                )}
              </div>
            ))}
          </div>
          <div className={styles.axis}>
            <span>{first ? formatDay(first) : ''}</span>
            <span>{last ? formatDay(last) : ''}</span>
          </div>
        </>
      ) : (
        <p className={styles.empty}>No visits have been recorded yet.</p>
      )}

      <div className={styles.visitFoot}>
        <span>
          <b>{visits.unique_today.toLocaleString()}</b> unique today
        </span>
        <span>
          <b>{visits.days_covered}</b> {visits.days_covered === 1 ? 'day' : 'days'} recorded
        </span>
        <span>
          <b>{visits.total_events.toLocaleString()}</b> events
        </span>
      </div>

      {visits.actions.length > 0 && (
        <div className={styles.actionRow}>
          {visits.actions.map(item => (
            <span key={item.action} className={styles.actionChip}>
              {item.action.replace(/_/g, ' ')}
              <b>{item.count.toLocaleString()}</b>
            </span>
          ))}
        </div>
      )}

      {visits.truncated && (
        <p className={styles.sourceNote}>
          Counts may be partial while older visit logs are still being scanned.
        </p>
      )}

      {note && <p className={styles.sourceNote}>{note}</p>}
    </div>
  )
}

const VisitsHero: React.FC<{
  visits: VisitStats
  community: CommunityStats
  lifetime: LifetimeStats
  feedbackTotal: number
}> = ({ visits, community, lifetime, feedbackTotal }) => {
  const funnelSteps = [
    { label: 'Visits', value: visits.total_visits },
    { label: 'Unique Visitors', value: visits.unique_visitors },
    { label: 'Accounts', value: community.accounts },
    { label: 'Games Started', value: lifetime.games_started },
    { label: 'Completed', value: lifetime.games_completed },
    { label: 'Reviews', value: feedbackTotal },
  ]
  const funnelMax = Math.max(1, ...funnelSteps.map(s => s.value))

  return (
    <section className={styles.visitsHero} aria-label="Total visits and player funnel">
      <div className={styles.visitsHeroMain}>
        <span className={styles.visitsHeroLabel}>Total visits · all-time</span>
        <span className={styles.visitsHeroValue}>{visits.total_visits.toLocaleString()}</span>
        <span className={styles.visitsHeroHint}>
          {visits.unique_visitors.toLocaleString()} unique visitors ·{' '}
          {visits.total_events.toLocaleString()} events · {visits.visits_today.toLocaleString()} today
        </span>

        <div className={styles.funnelRow}>
          {funnelSteps.map(step => (
            <div key={step.label} className={styles.funnelStep}>
              <span className={styles.funnelLabel}>{step.label}</span>
              <span className={styles.funnelVal}>{step.value.toLocaleString()}</span>
              <div className={styles.funnelBarTrack}>
                <span
                  className={styles.funnelBarFill}
                  style={{ width: `${step.value ? Math.max(8, (step.value / funnelMax) * 100) : 0}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className={styles.visitsHeroAside}>
        <Sparkline
          values={visits.activity.map(point => point.visits)}
          color="var(--color-team-b)"
        />
        <span className={styles.visitsHeroCaption}>{visits.activity.length}-day trend</span>
      </div>
    </section>
  )
}

const FeedbackPanel: React.FC<{
  feedback: FeedbackSummary
  source: AnalyticsSource
  externalCategoryFilter: string | null
  onClearExternalCategory: () => void
}> = ({ feedback, source, externalCategoryFilter, onClearExternalCategory }) => {
  const [ratingFilter, setRatingFilter] = useState<number | null>(null)
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null)
  const [query, setQuery] = useState('')

  useEffect(() => {
    if (externalCategoryFilter) {
      setCategoryFilter(externalCategoryFilter)
    }
  }, [externalCategoryFilter])

  const note = sourceNote(source)
  const ratings = feedback.rating_distribution
  const maxRating = Math.max(1, ...Object.values(ratings))
  const average = feedback.average_rating

  const filteredReviews = useMemo(() => {
    const q = query.trim().toLowerCase()
    return feedback.recent.filter(entry => {
      if (ratingFilter !== null && entry.rating !== ratingFilter) return false
      if (categoryFilter && !(entry.categories ?? []).includes(categoryFilter)) return false
      if (q) {
        const hay = `${entry.player_name} ${entry.feedback_text} ${entry.room_code ?? ''} ${entry.match_summary ?? ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [feedback.recent, ratingFilter, categoryFilter, query])

  const activeCategory = categoryFilter

  return (
    <div className={styles.card}>
      <div className={styles.cardHeadRow}>
        <div>
          <h3 className={styles.cardTitle}>Player reviews &amp; feedback</h3>
          <p className={styles.cardSub}>
            {feedback.total.toLocaleString()} {feedback.total === 1 ? 'review' : 'reviews'} stored · click a bar or tag to filter
          </p>
        </div>
        <span className={styles.ratingBadge}>
          {average !== null ? average.toFixed(1) : '—'} <em>/ 5</em>
        </span>
      </div>

      {feedback.total === 0 ? (
        <p className={styles.empty}>No player reviews have been submitted yet.</p>
      ) : (
        <>
          <div className={styles.ratingSummary}>
            <span className={styles.ratingBig}>{average !== null ? average.toFixed(1) : '—'}</span>
            <div>
              <Stars rating={average} size="lg" />
              <span className={styles.ratingMeta}>
                {feedback.total.toLocaleString()} {feedback.total === 1 ? 'rating' : 'ratings'}
                {feedback.sampled ? ' · sampled' : ''}
              </span>
            </div>
          </div>

          <div className={styles.mixRows}>
            {[5, 4, 3, 2, 1].map(rating => {
              const count = ratings[String(rating)] ?? 0
              const share = feedback.total ? Math.round((count / feedback.total) * 100) : 0
              const isSelected = ratingFilter === rating
              return (
                <button
                  key={rating}
                  type="button"
                  className={`${styles.mixRow} ${styles.mixRowBtn}`}
                  data-selected={isSelected ? 'true' : undefined}
                  onClick={() => setRatingFilter(curr => (curr === rating ? null : rating))}
                  title={`Filter to ${rating}-star reviews (${count})`}
                >
                  <span className={styles.mixLabel}>{rating}★</span>
                  <div className={styles.mixTrack}>
                    <div className={styles.mixBar} style={{ width: `${(count / maxRating) * 100}%` }} />
                  </div>
                  <span className={styles.mixValue}>
                    {count.toLocaleString()} · {share}%
                  </span>
                </button>
              )
            })}
          </div>

          {feedback.categories.length > 0 && (
            <div className={styles.tagRow}>
              {feedback.categories.map(category => {
                const isSelected = activeCategory === category.name
                return (
                  <button
                    key={category.name}
                    type="button"
                    className={styles.tagBtn}
                    data-active={isSelected ? 'true' : undefined}
                    onClick={() => {
                      if (isSelected) {
                        setCategoryFilter(null)
                        onClearExternalCategory()
                      } else {
                        setCategoryFilter(category.name)
                      }
                    }}
                  >
                    {category.name}
                    <b>{category.count}</b>
                  </button>
                )
              })}
            </div>
          )}

          <div className={styles.reviewFilterRow}>
            <input
              type="search"
              className={styles.searchInput}
              placeholder="Search reviews by player, room, or comment…"
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
            {(ratingFilter !== null || activeCategory || query) && (
              <button
                type="button"
                className={styles.clearSmallBtn}
                onClick={() => {
                  setRatingFilter(null)
                  setCategoryFilter(null)
                  setQuery('')
                  onClearExternalCategory()
                }}
              >
                Clear ({filteredReviews.length})
              </button>
            )}
          </div>

          {filteredReviews.length === 0 ? (
            <p className={styles.empty}>No reviews match the active filter.</p>
          ) : (
            <div className={styles.feedbackList}>
              {filteredReviews.map((entry, index) => (
                <article key={entry.id ?? `${entry.player_name}-${index}`} className={styles.feedbackItem}>
                  <div className={styles.feedbackHead}>
                    <span className={styles.feedbackName}>{entry.player_name}</span>
                    <div className={styles.feedbackHeadRight}>
                      {entry.source && (
                        <span className={styles.reviewSource} data-source={entry.source}>
                          {entry.source}
                        </span>
                      )}
                      <Stars rating={entry.rating} />
                    </div>
                  </div>
                  {entry.feedback_text && (
                    <p className={styles.feedbackText}>{entry.feedback_text}</p>
                  )}
                  {entry.categories && entry.categories.length > 0 && (
                    <div className={styles.entryTags}>
                      {entry.categories.map(cat => (
                        <span key={cat} className={styles.entryTag}>
                          {cat}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className={styles.feedbackMeta}>
                    {entry.room_code && <span>Room {entry.room_code}</span>}
                    {entry.match_summary && <span>{entry.match_summary}</span>}
                    {entry.created_at && <span>{formatWhen(entry.created_at)}</span>}
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      )}

      {note && <p className={styles.sourceNote}>{note}</p>}
    </div>
  )
}

const ScoreRecords: React.FC<{ lifetime: LifetimeStats }> = ({ lifetime }) => {
  const team = lifetime.highest_team_score
  const total = lifetime.highest_total
  const biggest = lifetime.biggest_win
  const closestList =
    lifetime.closest_games && lifetime.closest_games.length > 0
      ? lifetime.closest_games.slice(0, 5)
      : lifetime.closest_game
        ? [lifetime.closest_game]
        : []

  const records = [
    {
      label: 'Highest team total',
      value: team ? `${team.runs}/${team.wickets}` : '—',
      detail: team ? `${team.team} vs ${team.opponent}` : 'No scorecard yet',
      meta: team ? `Room ${team.join_code} · ${team.mode}` : '',
    },
    {
      label: 'Highest match aggregate',
      value: total ? `${total.total} runs` : '—',
      detail: total
        ? `${total.team_a_name} ${total.team_a_runs}/${total.team_a_wickets} vs ${total.team_b_name} ${total.team_b_runs}/${total.team_b_wickets}`
        : 'No scorecard yet',
      meta: total ? `Room ${total.join_code}` : '',
    },
    {
      label: 'Biggest win',
      value: biggest ? `${biggest.margin} runs` : '—',
      detail: biggest ? `${biggest.winner_name} beat ${biggest.loser_name}` : 'No scorecard yet',
      meta: biggest ? `Room ${biggest.join_code} · ${biggest.mode}` : '',
    },
  ]

  const hasRecords = Boolean(team || total || biggest || closestList.length > 0)
  const legacy = lifetime.legacy_games

  return (
    <div className={styles.card}>
      <div className={styles.cardHeadRow}>
        <div>
          <h3 className={styles.cardTitle}>Score records</h3>
          <p className={styles.cardSub}>All-time bests from completed games</p>
        </div>
      </div>

      {!hasRecords ? (
        <p className={styles.empty}>
          {legacy > 0
            ? `${legacy.toLocaleString()} completed game${
                legacy === 1 ? ' was' : 's were'
              } recorded without a scorecard, so no score records can be shown yet.`
            : 'A score record appears after the first completed game.'}
        </p>
      ) : (
        <div className={styles.records}>
          {records.map(record => (
            <div key={record.label} className={styles.recordRow}>
              <span className={styles.recordLabel}>{record.label}</span>
              <span className={styles.recordValue}>{record.value}</span>
              <span className={styles.recordDetail}>{record.detail}</span>
              <span className={styles.recordMeta}>{record.meta}</span>
            </div>
          ))}

          <div className={styles.recordRow}>
            <span className={styles.recordLabel}>Closest victories (by runs · top 5)</span>
            <span className={styles.recordValue}>
              {closestList.length > 0
                ? `${closestList[0].margin} run${closestList[0].margin === 1 ? '' : 's'}`
                : '—'}
            </span>
            {closestList.length === 0 ? (
              <span className={styles.recordDetail}>No run-margin wins yet</span>
            ) : (
              <div className={styles.closestList}>
                {closestList.map((c, idx) => (
                  <div key={`${c.join_code}-${c.played_at}-${idx}`} className={styles.closestItem}>
                    <div className={styles.closestMain}>
                      <span className={styles.closestRank}>#{idx + 1}</span>
                      <span className={styles.closestMatch}>
                        {c.winner_name} beat {c.loser_name}
                      </span>
                      <span className={styles.closestMargin}>
                        {c.margin} run{c.margin === 1 ? '' : 's'}
                      </span>
                    </div>
                    <span className={styles.recordMeta}>
                      {c.team_a_runs}/{c.team_a_wickets} vs {c.team_b_runs}/{c.team_b_wickets} · Room{' '}
                      {c.join_code} · {c.mode}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <div className={styles.recordFoot}>
        <span>
          <b>{lifetime.games_completed.toLocaleString()}</b> completed
        </span>
        <span>
          <b>{lifetime.ties.toLocaleString()}</b> ties
        </span>
        <span>
          <b>{lifetime.solo_games.toLocaleString()}</b> solo ·{' '}
          <b>{lifetime.team_games.toLocaleString()}</b> team
        </span>
        <span>
          <b>{lifetime.avg_match_minutes !== null ? `${lifetime.avg_match_minutes}m` : '—'}</b>{' '}
          average game
        </span>
        {legacy > 0 && (
          <span>
            <b>{legacy.toLocaleString()}</b> without scorecard
          </span>
        )}
      </div>
    </div>
  )
}

const CommunityPanel: React.FC<{ community: CommunityStats }> = ({ community }) => (
  <div className={styles.card}>
    <div className={styles.cardHeadRow}>
      <div>
        <h3 className={styles.cardTitle}>Community</h3>
        <p className={styles.cardSub}>Accounts and social activity across the platform</p>
      </div>
    </div>
    <div className={styles.statGrid}>
      {[
        { label: 'Accounts', value: community.accounts, hint: 'registered players' },
        { label: 'Online now', value: community.online_accounts, hint: 'active in 15 min' },
        { label: 'New 24h / 7d', value: community.new_accounts_7d, hint: `${community.new_accounts_24h} in last 24h` },
        { label: 'Friendships', value: community.friendships, hint: 'accepted' },
        { label: 'Direct messages', value: community.direct_messages, hint: 'sent all-time' },
        { label: 'Achievements', value: community.achievements, hint: 'earned' },
        { label: 'Play invites', value: community.play_requests, hint: 'sent all-time' },
      ].map(item => (
        <div key={item.label} className={styles.statTile}>
          <span className={styles.statLabel}>{item.label}</span>
          <span className={styles.statValue}>{item.value.toLocaleString()}</span>
          <span className={styles.statHint}>{item.hint}</span>
        </div>
      ))}
    </div>
  </div>
)

// ---------------------------------------------------------------------------
// Tables (Live, Recent, All-time Archive)
// ---------------------------------------------------------------------------

const SortHeader: React.FC<{
  label: string
  active: boolean
  direction: 'asc' | 'desc'
  onClick: () => void
  className?: string
}> = ({ label, active, direction, onClick, className }) => (
  <th className={className} aria-sort={active ? (direction === 'asc' ? 'ascending' : 'descending') : 'none'}>
    <button type="button" className={styles.sortBtn} data-active={active ? 'true' : undefined} onClick={onClick}>
      {label}
      <span className={styles.sortArrow}>{active ? (direction === 'asc' ? '▲' : '▼') : '↕'}</span>
    </button>
  </th>
)

type LiveSortKey = 'join_code' | 'mode' | 'status' | 'players' | 'score' | 'created_at'
type MatchSortKey = 'join_code' | 'mode' | 'result' | 'duration' | 'created_at'

function nextSort<K extends string>(
  current: { key: K; dir: 'asc' | 'desc' },
  key: K
): { key: K; dir: 'asc' | 'desc' } {
  return current.key === key
    ? { key, dir: current.dir === 'asc' ? 'desc' : 'asc' }
    : { key, dir: key === 'created_at' ? 'desc' : 'asc' }
}

const LiveRooms: React.FC<{ rooms: LiveRoom[] }> = ({ rooms }) => {
  const [sort, setSort] = useState<{ key: LiveSortKey; dir: 'asc' | 'desc' }>({
    key: 'created_at',
    dir: 'desc',
  })

  const sorted = useMemo(() => {
    const factor = sort.dir === 'asc' ? 1 : -1
    return [...rooms].sort((a, b) => {
      switch (sort.key) {
        case 'players':
          return (a.players - b.players) * factor
        case 'score':
          return (a.score ?? '').localeCompare(b.score ?? '') * factor
        case 'mode':
          return a.mode.localeCompare(b.mode) * factor
        case 'status':
          return a.status.localeCompare(b.status) * factor
        case 'join_code':
          return a.join_code.localeCompare(b.join_code) * factor
        default:
          return a.created_at.localeCompare(b.created_at) * factor
      }
    })
  }, [rooms, sort])

  return (
    <div className={styles.card}>
      <div className={styles.cardHeadRow}>
        <div>
          <h3 className={styles.cardTitle}>Live now</h3>
          <p className={styles.cardSub}>Open lobbies and matches on the server</p>
        </div>
        <span className={styles.liveBadge}>{rooms.length} active</span>
      </div>
      {rooms.length === 0 ? (
        <p className={styles.empty}>Nobody is in a room right now.</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <SortHeader
                  label="Room"
                  active={sort.key === 'join_code'}
                  direction={sort.dir}
                  onClick={() => setSort(current => nextSort(current, 'join_code'))}
                />
                <SortHeader
                  label="Mode"
                  active={sort.key === 'mode'}
                  direction={sort.dir}
                  onClick={() => setSort(current => nextSort(current, 'mode'))}
                />
                <SortHeader
                  label="Status"
                  active={sort.key === 'status'}
                  direction={sort.dir}
                  onClick={() => setSort(current => nextSort(current, 'status'))}
                />
                <SortHeader
                  label="Players"
                  active={sort.key === 'players'}
                  direction={sort.dir}
                  onClick={() => setSort(current => nextSort(current, 'players'))}
                />
                <SortHeader
                  label="Score"
                  active={sort.key === 'score'}
                  direction={sort.dir}
                  onClick={() => setSort(current => nextSort(current, 'score'))}
                  className={styles.colOptional}
                />
                <SortHeader
                  label="Opened"
                  active={sort.key === 'created_at'}
                  direction={sort.dir}
                  onClick={() => setSort(current => nextSort(current, 'created_at'))}
                  className={styles.colOptional}
                />
              </tr>
            </thead>
            <tbody>
              {sorted.map(room => (
                <tr key={room.id}>
                  <td className={styles.codeCell}>{room.join_code}</td>
                  <td>
                    <span className={styles.modeChip} data-mode={room.mode}>
                      {room.mode}
                    </span>
                  </td>
                  <td>
                    <span className={styles.statusPill} data-status={room.status}>
                      {humanStatus(room.status)}
                    </span>
                  </td>
                  <td>{room.players}</td>
                  <td className={`${styles.mono} ${styles.colOptional}`}>{room.score ?? '—'}</td>
                  <td className={`${styles.muted} ${styles.colOptional}`}>
                    {formatWhen(room.created_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

const MatchResultsTable: React.FC<{
  title: string
  subtitle: string
  matches: RecentMatch[]
  emptyMessage: string
  searchable?: boolean
  onOpen: (match: RecentMatch) => void
}> = ({ title, subtitle, matches, emptyMessage, searchable = false, onOpen }) => {
  const [sort, setSort] = useState<{ key: MatchSortKey; dir: 'asc' | 'desc' }>({
    key: 'created_at',
    dir: 'desc',
  })
  const [search, setSearch] = useState('')
  const [modeFilter, setModeFilter] = useState<'ALL' | CreatorMode>('ALL')

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return matches.filter(match => {
      if (modeFilter !== 'ALL' && match.mode !== modeFilter) return false
      if (q) {
        const hay = `${match.join_code} ${match.team_a} ${match.team_b} ${match.result_summary ?? ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [matches, search, modeFilter])

  const sorted = useMemo(() => {
    const factor = sort.dir === 'asc' ? 1 : -1
    return [...filtered].sort((a, b) => {
      switch (sort.key) {
        case 'duration':
          return ((a.duration_minutes ?? -1) - (b.duration_minutes ?? -1)) * factor
        case 'mode':
          return a.mode.localeCompare(b.mode) * factor
        case 'result':
          return winnerLabel(a).localeCompare(winnerLabel(b)) * factor
        case 'join_code':
          return a.join_code.localeCompare(b.join_code) * factor
        default:
          return a.created_at.localeCompare(b.created_at) * factor
      }
    })
  }, [filtered, sort])

  return (
    <div className={styles.card}>
      <div className={styles.cardHeadRow}>
        <div>
          <h3 className={styles.cardTitle}>{title}</h3>
          <p className={styles.cardSub}>{subtitle}</p>
        </div>
        <span className={styles.chartPeak}>{filtered.length} shown</span>
      </div>

      {searchable && matches.length > 0 && (
        <div className={styles.tableToolbar}>
          <input
            type="search"
            className={styles.searchInput}
            placeholder="Filter by team name, room code, or summary…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
          <div className={styles.miniToggle} role="group" aria-label="Filter results by mode">
            {(['ALL', 'SOLO', 'TEAM'] as const).map(opt => (
              <button
                key={opt}
                type="button"
                data-active={modeFilter === opt ? 'true' : undefined}
                onClick={() => setModeFilter(opt)}
              >
                {opt}
              </button>
            ))}
          </div>
        </div>
      )}

      {sorted.length === 0 ? (
        <p className={styles.empty}>{matches.length === 0 ? emptyMessage : 'No matches match your filter.'}</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <SortHeader
                  label="Room"
                  active={sort.key === 'join_code'}
                  direction={sort.dir}
                  onClick={() => setSort(current => nextSort(current, 'join_code'))}
                />
                <SortHeader
                  label="Mode"
                  active={sort.key === 'mode'}
                  direction={sort.dir}
                  onClick={() => setSort(current => nextSort(current, 'mode'))}
                />
                <th>Fixture</th>
                <SortHeader
                  label="Result"
                  active={sort.key === 'result'}
                  direction={sort.dir}
                  onClick={() => setSort(current => nextSort(current, 'result'))}
                />
                <SortHeader
                  label="Duration"
                  active={sort.key === 'duration'}
                  direction={sort.dir}
                  onClick={() => setSort(current => nextSort(current, 'duration'))}
                  className={styles.colOptional}
                />
                <SortHeader
                  label="Played"
                  active={sort.key === 'created_at'}
                  direction={sort.dir}
                  onClick={() => setSort(current => nextSort(current, 'created_at'))}
                  className={styles.colOptional}
                />
              </tr>
            </thead>
            <tbody>
              {sorted.map(match => (
                <tr
                  key={match.id}
                  className={styles.clickRow}
                  tabIndex={0}
                  onClick={() => onOpen(match)}
                  onKeyDown={event => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      onOpen(match)
                    }
                  }}
                >
                  <td className={styles.codeCell}>{match.join_code || '—'}</td>
                  <td>
                    <span className={styles.modeChip} data-mode={match.mode}>
                      {match.mode}
                    </span>
                  </td>
                  <td>
                    <div className={styles.fixture}>
                      <span>{match.team_a}</span>
                      <span className={styles.fixtureScore}>{match.team_a_score}</span>
                      <span className={styles.fixtureVs}>vs</span>
                      <span>{match.team_b}</span>
                      <span className={styles.fixtureScore}>{match.team_b_score}</span>
                    </div>
                  </td>
                  <td>
                    <span
                      className={styles.resultChip}
                      data-complete={match.completed ? 'true' : undefined}
                    >
                      {winnerLabel(match)}
                    </span>
                  </td>
                  <td className={styles.colOptional}>
                    {match.duration_minutes !== null ? `${match.duration_minutes} min` : '—'}
                  </td>
                  <td className={`${styles.muted} ${styles.colOptional}`}>
                    {formatWhen(match.created_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Drill-through drawer
// ---------------------------------------------------------------------------

const Drilldown: React.FC<{
  drill: Drill
  data: CreatorInsights
  onClose: () => void
  onOpenMatch: (match: RecentMatch) => void
  onFocusDay: (date: string) => void
}> = ({ drill, data, onClose, onOpenMatch, onFocusDay }) => {
  const dayReady = drill.kind === 'day' ? data.filters.date === drill.date : true

  return (
    <div className={styles.drawerBackdrop} onClick={onClose} role="presentation">
      <aside
        className={styles.drawer}
        role="dialog"
        aria-modal="true"
        aria-label={drill.kind === 'day' ? 'Day drill-through' : 'Match detail'}
        onClick={event => event.stopPropagation()}
      >
        <header className={styles.drawerHeader}>
          <div>
            <span className={styles.drawerEyebrow}>Drill-through</span>
            <h2 className={styles.drawerTitle}>
              {drill.kind === 'day' ? formatWeekday(drill.date) : `${drill.match.team_a} vs ${drill.match.team_b}`}
            </h2>
            <p className={styles.drawerSub}>
              {drill.kind === 'day'
                ? 'Every panel below is scoped to this day.'
                : `Room ${drill.match.join_code} · ${drill.match.mode}`}
            </p>
          </div>
          <button type="button" className={styles.drawerClose} onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>

        {drill.kind === 'day' ? (
          !dayReady ? (
            <div className={styles.drawerLoading}>
              <span className={styles.spinner} />
              Loading {formatDay(drill.date)}…
            </div>
          ) : (
            <div className={styles.drawerBody}>
              <section className={styles.drawerKpis}>
                {[
                  { label: 'Matches', value: data.totals.matches },
                  { label: 'Completed', value: data.totals.completed_matches },
                  { label: 'Deliveries', value: data.totals.deliveries },
                  { label: 'Runs', value: data.totals.runs },
                  { label: 'Active players', value: data.totals.active_players },
                  { label: 'Dead balls', value: data.totals.dead_balls },
                ].map(item => (
                  <div key={item.label} className={styles.drawerStat}>
                    <span className={styles.drawerStatLabel}>{item.label}</span>
                    <span className={styles.drawerStatValue}>{item.value.toLocaleString()}</span>
                  </div>
                ))}
              </section>

              <section className={styles.drawerCard}>
                <div className={styles.cardHeadRow}>
                  <div>
                    <h3 className={styles.cardTitle}>Hourly rhythm</h3>
                    <p className={styles.cardSub}>Deliveries committed each hour (UTC)</p>
                  </div>
                </div>
                <HourlyBars points={data.hourly} />
              </section>

              <section className={styles.drawerCard}>
                <h3 className={styles.cardTitle}>Mode split</h3>
                <div className={styles.splitBar}>
                  <span
                    className={styles.splitSolo}
                    style={{
                      width: `${
                        data.totals.matches
                          ? (data.totals.solo_matches / data.totals.matches) * 100
                          : 0
                      }%`,
                    }}
                  />
                </div>
                <div className={styles.splitLegend}>
                  <span>
                    Solo <b>{data.totals.solo_matches.toLocaleString()}</b>
                  </span>
                  <span>
                    Team <b>{data.totals.team_matches.toLocaleString()}</b>
                  </span>
                </div>
              </section>

              <section className={styles.drawerCard}>
                <h3 className={styles.cardTitle}>Fixtures started</h3>
                {data.recent_matches.length === 0 ? (
                  <p className={styles.empty}>No matches started on this day.</p>
                ) : (
                  <div className={styles.drawerMatches}>
                    {data.recent_matches.map(match => (
                      <button
                        key={match.id}
                        type="button"
                        className={styles.drawerMatch}
                        onClick={() => onOpenMatch(match)}
                      >
                        <span className={styles.codeCell}>{match.join_code}</span>
                        <span className={styles.drawerMatchFixture}>
                          {match.team_a} {match.team_a_score}
                          <em>vs</em>
                          {match.team_b} {match.team_b_score}
                        </span>
                        <span className={styles.drawerMatchResult}>{winnerLabel(match)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </section>

              <section className={styles.drawerCard}>
                <h3 className={styles.cardTitle}>Top performers</h3>
                <div className={styles.leaderGrid}>
                  <div>
                    <h4 className={styles.leaderHeading}>🏏 Batters</h4>
                    {data.top_batters.length === 0 ? (
                      <p className={styles.empty}>No batting data.</p>
                    ) : (
                      data.top_batters.map((batter, index) => (
                        <div key={`${batter.name}-${index}`} className={styles.leaderRow}>
                          <span className={styles.leaderRank}>{index + 1}</span>
                          <span className={styles.leaderName}>{batter.name}</span>
                          <span className={styles.leaderMeta}>
                            {batter.runs} runs · {batter.balls} balls
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                  <div>
                    <h4 className={styles.leaderHeading}>🎯 Bowlers</h4>
                    {data.top_bowlers.length === 0 ? (
                      <p className={styles.empty}>No wickets.</p>
                    ) : (
                      data.top_bowlers.map((bowler, index) => (
                        <div key={`${bowler.name}-${index}`} className={styles.leaderRow}>
                          <span className={styles.leaderRank}>{index + 1}</span>
                          <span className={styles.leaderName}>{bowler.name}</span>
                          <span className={styles.leaderMeta}>{bowler.wickets} wkts</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </section>
            </div>
          )
        ) : (
          <div className={styles.drawerBody}>
            <section className={styles.drawerCard}>
              <div className={styles.fixtureDetail}>
                <div className={styles.fixtureTeam}>
                  <span className={styles.fixtureTeamName}>{drill.match.team_a}</span>
                  <span className={styles.fixtureTeamScore}>{drill.match.team_a_score}</span>
                </div>
                <span className={styles.fixtureVs}>vs</span>
                <div className={styles.fixtureTeam}>
                  <span className={styles.fixtureTeamName}>{drill.match.team_b}</span>
                  <span className={styles.fixtureTeamScore}>{drill.match.team_b_score}</span>
                </div>
              </div>
              <p className={styles.fixtureResult}>{winnerLabel(drill.match)}</p>
              {drill.match.result_summary && (
                <p className={styles.fixtureSummary}>{drill.match.result_summary}</p>
              )}
            </section>

            <section className={styles.drawerKpis}>
              <div className={styles.drawerStat}>
                <span className={styles.drawerStatLabel}>Mode</span>
                <span className={styles.drawerStatValue}>{drill.match.mode}</span>
              </div>
              <div className={styles.drawerStat}>
                <span className={styles.drawerStatLabel}>Overs</span>
                <span className={styles.drawerStatValue}>
                  {drill.match.overs ? `${drill.match.overs} ov` : '—'}
                </span>
              </div>
              <div className={styles.drawerStat}>
                <span className={styles.drawerStatLabel}>Deliveries</span>
                <span className={styles.drawerStatValue}>
                  {drill.match.deliveries !== undefined ? drill.match.deliveries.toLocaleString() : '—'}
                </span>
              </div>
              <div className={styles.drawerStat}>
                <span className={styles.drawerStatLabel}>Dead balls</span>
                <span className={styles.drawerStatValue}>
                  {drill.match.dead_balls !== undefined ? drill.match.dead_balls.toLocaleString() : '—'}
                </span>
              </div>
              <div className={styles.drawerStat}>
                <span className={styles.drawerStatLabel}>Duration</span>
                <span className={styles.drawerStatValue}>
                  {drill.match.duration_minutes !== null ? `${drill.match.duration_minutes} min` : '—'}
                </span>
              </div>
              <div className={styles.drawerStat}>
                <span className={styles.drawerStatLabel}>Played</span>
                <span className={styles.drawerStatValue}>{formatWhen(drill.match.created_at)}</span>
              </div>
            </section>

            {data.activity.some(point => point.date === matchDay(drill.match)) && (
              <button
                type="button"
                className={styles.drillDayBtn}
                onClick={() => onFocusDay(matchDay(drill.match))}
              >
                Drill into {formatWeekday(matchDay(drill.match))} →
              </button>
            )}
          </div>
        )}
      </aside>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function CreatorDashboardPage() {
  const [days, setDays] = useState<number>(7)
  const [mode, setMode] = useState<CreatorMode | null>(null)
  const [date, setDate] = useState<string | null>(null)
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('all')
  const [externalReviewCategory, setExternalReviewCategory] = useState<string | null>(null)
  const [drill, setDrill] = useState<Drill | null>(null)
  const [data, setData] = useState<CreatorInsights | null>(null)
  const [gate, setGate] = useState<Gate>(() =>
    sessionStorage.getItem(TOKEN_STORAGE) ? 'ok' : 'needs_login'
  )
  const [usernameInput, setUsernameInput] = useState('')
  const [passwordInput, setPasswordInput] = useState('')
  const [authError, setAuthError] = useState<string | null>(null)
  const [signingIn, setSigningIn] = useState(false)
  const [generatingReview, setGeneratingReview] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [autoRefresh, setAutoRefresh] = useState<boolean>(
    () => localStorage.getItem(AUTO_STORAGE) !== 'off'
  )
  const seq = useRef(0)
  const tokenRef = useRef<string>(sessionStorage.getItem(TOKEN_STORAGE) || '')

  const load = useCallback(
    async (range: number, filters: CreatorFilters, token: string, refreshCache = false) => {
      if (!token) {
        setGate('needs_login')
        setLoading(false)
        return
      }
      const requestId = ++seq.current
      setLoading(true)
      try {
        const payload = await fetchCreatorInsights(range, token, filters, { refresh: refreshCache })
        if (requestId !== seq.current) return
        setData(payload)
        setGate('ok')
        setError(null)
        setAuthError(null)
        setLastUpdated(new Date())
        setMode(current => (current === payload.filters.mode ? current : payload.filters.mode))
        setDate(current => (current === payload.filters.date ? current : payload.filters.date))
        setDrill(prev =>
          prev?.kind === 'day' && prev.date !== payload.filters.date ? null : prev
        )
      } catch (err) {
        if (requestId !== seq.current) return
        if (err instanceof CreatorApiError) {
          if (err.code === 'dashboard_not_configured') {
            setGate('not_configured')
          } else if (err.status === 401) {
            tokenRef.current = ''
            sessionStorage.removeItem(TOKEN_STORAGE)
            setGate('needs_login')
            setData(null)
            setDrill(null)
            if (token) setAuthError('Your session expired. Sign in again.')
          } else if (err.status === 429) {
            setError('Too many requests — wait a moment and retry.')
          } else {
            setError('The dashboard could not load. Retry in a moment.')
          }
        } else {
          setError('Cannot reach the server. Check the backend and retry.')
        }
      } finally {
        if (requestId === seq.current) setLoading(false)
      }
    },
    []
  )

  const filters = useMemo<CreatorFilters>(() => ({ mode, date }), [mode, date])

  useEffect(() => {
    load(days, filters, tokenRef.current)
  }, [days, filters, load])

  useEffect(() => {
    if (!autoRefresh) return
    const tick = () => {
      if (document.visibilityState === 'visible' && gate === 'ok') {
        load(days, filters, tokenRef.current)
      }
    }
    const interval = window.setInterval(tick, REFRESH_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible' && gate === 'ok') {
        load(days, filters, tokenRef.current)
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [autoRefresh, days, filters, gate, load])

  useEffect(() => {
    if (!drill) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (drill.kind === 'day') setDate(null)
        setDrill(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [drill])

  const signIn = async (event: React.FormEvent) => {
    event.preventDefault()
    const username = usernameInput.trim()
    if (!username || !passwordInput) {
      setAuthError('Enter your username and password.')
      return
    }
    setSigningIn(true)
    setAuthError(null)
    try {
      const session = await loginCreator(username, passwordInput)
      tokenRef.current = session.token
      sessionStorage.setItem(TOKEN_STORAGE, session.token)
      setPasswordInput('')
      setGate('ok')
      await load(days, filters, session.token)
    } catch (err) {
      if (err instanceof CreatorApiError) {
        if (err.code === 'dashboard_not_configured') {
          setGate('not_configured')
        } else if (err.status === 401) {
          setAuthError('Invalid username or password.')
        } else if (err.status === 429) {
          setAuthError('Too many attempts. Wait a minute and retry.')
        } else {
          setAuthError('Sign in failed. Retry in a moment.')
        }
      } else {
        setAuthError('Cannot reach the server. Check the backend and retry.')
      }
    } finally {
      setSigningIn(false)
    }
  }

  const handleGenerateAiReview = async () => {
    if (!tokenRef.current || generatingReview) return
    setGeneratingReview(true)
    try {
      const bundle = await generateCreatorAiReview(days, tokenRef.current, filters)
      setData(curr => (curr ? { ...curr, ai_reviews: bundle } : curr))
      setError(null)
    } catch (err) {
      if (err instanceof CreatorApiError && err.status === 429) {
        setError('Rate limited while generating AI review — retry in a moment.')
      } else {
        setError('Could not generate a new AI review. Retry in a moment.')
      }
    } finally {
      setGeneratingReview(false)
    }
  }

  const lock = () => {
    tokenRef.current = ''
    sessionStorage.removeItem(TOKEN_STORAGE)
    setGate('needs_login')
    setData(null)
    setDrill(null)
    setAuthError(null)
    setPasswordInput('')
  }

  const toggleAutoRefresh = () => {
    setAutoRefresh(current => {
      const next = !current
      localStorage.setItem(AUTO_STORAGE, next ? 'on' : 'off')
      return next
    })
  }

  const selectRange = (range: number) => {
    setDays(range)
    setDate(null)
    setDrill(prev => (prev?.kind === 'day' ? null : prev))
  }

  const selectDay = (day: string) => {
    if (date === day) {
      setDate(null)
      setDrill(prev => (prev?.kind === 'day' ? null : prev))
      return
    }
    setDate(day)
    setDrill({ kind: 'day', date: day })
  }

  const focusDay = (day: string) => {
    setDate(day)
    setDrill({ kind: 'day', date: day })
  }

  const clearDate = () => {
    setDate(null)
    setDrill(prev => (prev?.kind === 'day' ? null : prev))
  }

  const resetFilters = () => {
    setMode(null)
    setDate(null)
    setDrill(prev => (prev?.kind === 'day' ? null : prev))
  }

  const closeDrill = () => {
    if (drill?.kind === 'day') setDate(null)
    setDrill(null)
  }

  const totals = data?.totals
  const previous = data?.previous

  const kpis = useMemo(() => {
    if (!totals || !previous || !data) return []
    const activity = data.activity
    const spark = (pick: (point: ActivityPoint) => number) => activity.map(pick)
    const prevCompletion = previous.matches
      ? previous.completed_matches / previous.matches
      : 0
    const prevDeadRate = previous.deliveries ? previous.dead_balls / previous.deliveries : 0
    return [
      {
        label: 'Players',
        value: totals.players.toLocaleString(),
        hint: `${totals.new_players} new · ${totals.active_players} active`,
        accent: 'var(--color-info)',
        spark: spark(point => point.new_players),
        delta: <Delta current={totals.new_players} previous={previous.new_players} />,
      },
      {
        label: 'Active players',
        value: totals.active_players.toLocaleString(),
        hint: 'Faced at least one ball',
        accent: 'var(--color-team-a)',
        spark: spark(point => point.batters),
        delta: <Delta current={totals.active_players} previous={previous.active_players} />,
      },
      {
        label: 'Matches',
        value: totals.matches.toLocaleString(),
        hint: `${totals.completed_matches} completed · ${totals.live_matches} live`,
        accent: 'var(--color-team-b)',
        spark: spark(point => point.matches),
        delta: <Delta current={totals.matches} previous={previous.matches} />,
      },
      {
        label: 'Deliveries',
        value: totals.deliveries.toLocaleString(),
        hint: `${totals.runs.toLocaleString()} runs scored`,
        accent: 'var(--color-success)',
        spark: spark(point => point.deliveries),
        delta: <Delta current={totals.deliveries} previous={previous.deliveries} />,
      },
      {
        label: 'Runs',
        value: totals.runs.toLocaleString(),
        hint: 'Runs off the bat',
        accent: 'var(--color-warning)',
        spark: spark(point => point.runs),
        delta: <Delta current={totals.runs} previous={previous.runs} />,
      },
      {
        label: 'Live rooms',
        value: totals.live_rooms.toLocaleString(),
        hint: 'Open lobbies and matches',
        accent: 'var(--color-success)',
      },
      {
        label: 'Completion',
        value: percent(totals.completion_rate),
        hint: `${totals.completed_matches}/${totals.matches} finished`,
        delta: (
          <Delta
            current={totals.completion_rate ?? 0}
            previous={prevCompletion}
            format="pp"
          />
        ),
      },
      {
        label: 'Dead-ball rate',
        value: percent(totals.dead_ball_rate),
        hint: `${totals.dead_balls} of ${totals.deliveries} balls`,
        accent: 'var(--color-warning)',
        spark: spark(point => point.dead_balls),
        delta: (
          <Delta
            current={totals.dead_ball_rate ?? 0}
            previous={prevDeadRate}
            invert
            format="pp"
          />
        ),
      },
    ]
  }, [totals, previous, data])

  const lifetimeKpis = useMemo(() => {
    if (!data) return []
    const { lifetime, community, feedback, visits } = data
    const highest = lifetime.highest_team_score
    const allTimeCompletion = lifetime.games_started
      ? lifetime.games_completed / lifetime.games_started
      : null
    return [
      {
        label: 'Total games',
        value: lifetime.games_started.toLocaleString(),
        hint: `${lifetime.games_completed} completed · ${lifetime.unfinished} unfinished`,
        accent: 'var(--color-team-a)',
      },
      {
        label: 'All-time finish',
        value: percent(allTimeCompletion),
        hint: `${lifetime.in_progress} currently in play`,
        accent: 'var(--color-success)',
      },
      {
        label: 'Total runs',
        value: lifetime.runs.toLocaleString(),
        hint: `${lifetime.deliveries.toLocaleString()} deliveries · ${lifetime.dead_balls} dead`,
        accent: 'var(--color-warning)',
      },
      {
        label: 'Registered players',
        value: community.accounts.toLocaleString(),
        hint: `${community.new_accounts_7d} new in the last 7 days`,
        accent: 'var(--color-info)',
      },
      {
        label: 'Player reviews',
        value: feedback.total.toLocaleString(),
        hint:
          feedback.average_rating !== null
            ? `${feedback.average_rating.toFixed(1)} / 5 average rating`
            : 'No ratings yet',
        accent: 'var(--color-success)',
      },
      {
        label: 'Visits today',
        value: visits.visits_today.toLocaleString(),
        hint: `${visits.unique_today.toLocaleString()} unique today`,
        accent: 'var(--color-success)',
      },
      {
        label: 'Highest score',
        value: highest ? `${highest.runs}/${highest.wickets}` : '—',
        hint: highest
          ? highest.team
          : lifetime.legacy_games > 0
            ? 'No scorecard recorded yet'
            : 'Waiting for the first game',
        accent: 'var(--color-warning)',
      },
      {
        label: 'Online now',
        value: community.online_accounts.toLocaleString(),
        hint: 'accounts active in the last 15 min',
        accent: 'var(--color-info)',
      },
    ]
  }, [data])

  const durableCompletedMatches = useMemo(() => {
    if (!data) return []
    return data.lifetime.recent_completed.map(completedGameToRecentMatch)
  }, [data])

  const activeFilterCount = (mode ? 1 : 0) + (date ? 1 : 0)
  const showSection = (section: Exclude<WorkspaceTab, 'all'>) =>
    workspaceTab === 'all' || workspaceTab === section

  return (
    <div className={styles.page}>
      <div className={styles.shell}>
        <header className={styles.topbar}>
          <Link to="/" className={styles.brand} title="Back to FoldCricket">
            <img src="/logo.jpg" alt="" className={styles.logo} />
            <div className={styles.brandText}>
              <span className={styles.eyebrow}>FoldCricket · Creator</span>
              <h1 className={styles.title}>Platform Insights</h1>
            </div>
          </Link>

          <div className={styles.topbarActions}>
            {gate === 'ok' && (
              <span className={styles.connection} data-live={loading ? 'syncing' : 'live'}>
                <span className={styles.connectionDot} />
                {loading ? 'Syncing' : 'Live'}
              </span>
            )}
            <div className={styles.rangeGroup} role="group" aria-label="Date range">
              {RANGES.map(range => (
                <button
                  key={range}
                  type="button"
                  className={styles.rangeBtn}
                  data-active={days === range ? 'true' : undefined}
                  onClick={() => selectRange(range)}
                >
                  {range}d
                </button>
              ))}
            </div>
            <button
              type="button"
              className={styles.autoBtn}
              data-on={autoRefresh ? 'true' : 'false'}
              aria-pressed={autoRefresh}
              onClick={toggleAutoRefresh}
              title="Toggle 20-second auto-refresh"
            >
              <span className={styles.autoDot} />
              Auto
            </button>
            <button
              type="button"
              className={styles.refreshBtn}
              onClick={() => load(days, filters, tokenRef.current, true)}
              disabled={loading}
              title="Refresh all stats, feedback, and visit logs"
            >
              ↻ Refresh
            </button>
            {tokenRef.current && (
              <button
                type="button"
                className={styles.lockBtn}
                onClick={lock}
                title="Sign out of the creator dashboard"
              >
                Sign out
              </button>
            )}
            <ThemeToggle />
          </div>
        </header>

        {gate === 'not_configured' && (
          <div className={styles.gateCard}>
            <h2>Dashboard not configured</h2>
            <p>
              Set <code>CREATOR_USERNAME</code> and <code>CREATOR_PASSWORD</code> in the backend
              environment and restart the server, then reload this page.
            </p>
          </div>
        )}

        {gate === 'needs_login' && (
          <form className={styles.gateCard} onSubmit={signIn}>
            <h2>Creator sign in</h2>
            <p>This dashboard is private. Sign in with the creator account to view insights.</p>
            <label className={styles.field}>
              <span>Username</span>
              <input
                className={styles.keyInput}
                name="username"
                autoComplete="username"
                value={usernameInput}
                onChange={event => setUsernameInput(event.target.value)}
                autoFocus
              />
            </label>
            <label className={styles.field}>
              <span>Password</span>
              <input
                className={styles.keyInput}
                name="password"
                type="password"
                autoComplete="current-password"
                value={passwordInput}
                onChange={event => setPasswordInput(event.target.value)}
              />
            </label>
            <button type="submit" className={styles.signInBtn} disabled={signingIn}>
              {signingIn ? 'Signing in…' : 'Sign in'}
            </button>
            {authError && <p className={styles.keyError}>{authError}</p>}
          </form>
        )}

        {gate === 'ok' && error && (
          <div className={styles.errorBanner} role="alert">
            <span>{error}</span>
            <button type="button" onClick={() => load(days, filters, tokenRef.current, true)}>
              Retry
            </button>
          </div>
        )}

        {gate === 'ok' && data && totals && previous && (
          <>
            <nav className={styles.workspaceNav} aria-label="Dashboard sections">
              {(
                [
                  { id: 'all', label: 'All Panels' },
                  {
                    id: 'reviews',
                    label: 'AI Reviews & Feedback',
                    count: (data.ai_reviews?.total_stored ?? 0) + data.feedback.total,
                  },
                  {
                    id: 'results',
                    label: 'Results & Records',
                    count: data.lifetime.games_completed,
                  },
                  {
                    id: 'gameplay',
                    label: 'Gameplay Insights',
                    count: totals.matches,
                  },
                  {
                    id: 'traffic',
                    label: 'Traffic & Community',
                    count: data.visits.total_visits,
                  },
                ] as { id: WorkspaceTab; label: string; count?: number }[]
              ).map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  className={styles.workspaceTab}
                  data-active={workspaceTab === tab.id ? 'true' : undefined}
                  onClick={() => setWorkspaceTab(tab.id)}
                >
                  <span>{tab.label}</span>
                  {tab.count !== undefined && (
                    <span className={styles.workspaceCount}>{tab.count.toLocaleString()}</span>
                  )}
                </button>
              ))}
            </nav>

            <StorageStrip
              storage={data.storage}
              feedbackTotal={data.feedback.total}
              aiTotal={data.ai_reviews?.total_stored ?? 0}
              source={data.analytics_source}
            />

            {showSection('reviews') && (
              <>
                <AiReviewPanel
                  bundle={data.ai_reviews}
                  generating={generatingReview}
                  onGenerate={handleGenerateAiReview}
                  onSelectCategoryFilter={category => {
                    setExternalReviewCategory(category)
                  }}
                />
              </>
            )}

            {showSection('traffic') && (
              <>
                <div className={styles.sectionHead}>
                  <div>
                    <span className={styles.sectionEyebrow}>All-time</span>
                    <h2 className={styles.sectionTitle}>Since launch</h2>
                    <p className={styles.sectionSub}>
                      Durably recorded games, scores, feedback and visitors — unaffected by the date
                      range below.
                    </p>
                  </div>
                  <span className={styles.sourceBadge} data-source={data.analytics_source}>
                    {data.analytics_source === 'supabase'
                      ? 'Logs connected'
                      : data.analytics_source === 'not_configured'
                        ? 'Local store active'
                        : 'Local fallback'}
                  </span>
                </div>

                <VisitsHero
                  visits={data.visits}
                  community={data.community}
                  lifetime={data.lifetime}
                  feedbackTotal={data.feedback.total}
                />

                <section className={styles.kpiGrid}>
                  {lifetimeKpis.map(kpi => (
                    <KpiCard key={kpi.label} {...kpi} />
                  ))}
                </section>
              </>
            )}

            <section className={styles.gridTwo}>
              {showSection('traffic') && (
                <VisitTrend visits={data.visits} source={data.analytics_source} />
              )}
              {showSection('reviews') && (
                <FeedbackPanel
                  feedback={data.feedback}
                  source={data.analytics_source}
                  externalCategoryFilter={externalReviewCategory}
                  onClearExternalCategory={() => setExternalReviewCategory(null)}
                />
              )}
            </section>

            {showSection('results') && (
              <>
                <section className={styles.gridTwo}>
                  <ScoreRecords lifetime={data.lifetime} />
                  {showSection('traffic') ? (
                    <CommunityPanel community={data.community} />
                  ) : (
                    <LiveRooms rooms={data.live} />
                  )}
                </section>

                <section className={styles.gridOne}>
                  <MatchResultsTable
                    title="All-time completed match results"
                    subtitle="Durable match ledger preserved across room purges and deploys · click any row to inspect"
                    matches={durableCompletedMatches}
                    emptyMessage="No completed matches with full scorecards have been recorded yet."
                    searchable
                    onOpen={match => setDrill({ kind: 'match', match })}
                  />
                </section>
              </>
            )}

            {workspaceTab === 'traffic' && (
              <section className={styles.gridOne}>
                <CommunityPanel community={data.community} />
              </section>
            )}

            {showSection('gameplay') && (
              <>
                <div className={styles.sectionHead}>
                  <div>
                    <span className={styles.sectionEyebrow}>Live report</span>
                    <h2 className={styles.sectionTitle}>Last {days} days</h2>
                    <p className={styles.sectionSub}>
                      Cross-filterable view of the selected range, including live rooms, 1–10 pick
                      meta, hourly activity, and recent fixtures.
                    </p>
                  </div>
                </div>

                {activeFilterCount > 0 && (
                  <div className={styles.filterBar}>
                    <span className={styles.filterLead}>Filters</span>
                    {mode && (
                      <button type="button" className={styles.filterChip} onClick={() => setMode(null)}>
                        Mode · {mode}
                        <span aria-hidden="true">✕</span>
                      </button>
                    )}
                    {date && (
                      <button type="button" className={styles.filterChip} onClick={clearDate}>
                        Day · {formatDay(date)}
                        <span aria-hidden="true">✕</span>
                      </button>
                    )}
                    <button type="button" className={styles.filterReset} onClick={resetFilters}>
                      Reset all
                    </button>
                  </div>
                )}

                <section className={styles.kpiGrid}>
                  {kpis.map(kpi => (
                    <KpiCard key={kpi.label} {...kpi} />
                  ))}
                </section>

                <section className={styles.gridTwo}>
                  <TimeChart
                    points={data.activity}
                    title="Activity per day"
                    defaultMetric="matches"
                    allowMetricSwitch
                    selectedDate={date}
                    onSelectDate={selectDay}
                  />
                  <HourlyActivityCard points={data.hourly} date={date} />
                </section>

                <section className={styles.gridThree}>
                  <ModeDonut
                    solo={totals.solo_matches}
                    team={totals.team_matches}
                    mode={mode}
                    onSelectMode={setMode}
                  />
                  <DeliveryMix mix={data.delivery_mix} wicketMix={data.wicket_mix} />
                  <Leaderboard batters={data.top_batters} bowlers={data.top_bowlers} />
                </section>

                <section className={styles.gridOne}>
                  <LiveRooms rooms={data.live} />
                </section>

                <section className={styles.gridOne}>
                  <MatchResultsTable
                    title="Recent matches (live window)"
                    subtitle="Matches started inside the selected window · click a row to inspect the fixture"
                    matches={data.recent_matches}
                    emptyMessage="No matches have been played in this range."
                    searchable
                    onOpen={match => setDrill({ kind: 'match', match })}
                  />
                </section>
              </>
            )}

            <p className={styles.footerNote}>
              {lastUpdated
                ? `Updated ${lastUpdated.toLocaleTimeString()} · ${
                    autoRefresh ? `auto-refresh every ${REFRESH_MS / 1000}s` : 'auto-refresh off'
                  }`
                : 'Waiting for the first sync…'}{' '}
              · All times UTC, range includes today{date ? ' · day drill-through active' : ''}.
            </p>
          </>
        )}

        {gate === 'ok' && !totals && loading && (
          <div className={styles.loadingCard}>
            <span className={styles.spinner} />
            Loading platform insights…
          </div>
        )}
      </div>

      {gate === 'ok' && data && drill && (
        <Drilldown
          drill={drill}
          data={data}
          onClose={closeDrill}
          onOpenMatch={match => setDrill({ kind: 'match', match })}
          onFocusDay={focusDay}
        />
      )}
    </div>
  )
}
