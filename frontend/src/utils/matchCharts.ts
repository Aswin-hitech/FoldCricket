/**
 * Builds chart-ready series for:
 *  1. Score vs Overs (ball-by-ball cumulative worm line graph)
 *  2. Manhattan of Overs (runs and wickets per over bar chart)
 */

import type { MatchInfo, MemberInfo, ResolvedDelivery } from '../services/types'

export interface ScorePoint {
  overPos: number
  overLabel: string
  cumulativeRuns: number
  wickets: number
  isWicket: boolean
}

export interface OverBar {
  overNumber: number
  runs: number
  wickets: number
  balls: number
}

export interface TeamChartSeries {
  team: 'A' | 'B'
  name: string
  finalRuns: number
  finalWickets: number
  linePoints: ScorePoint[]
  overBars: OverBar[]
}

export interface MatchChartData {
  totalOvers: number
  teamA: TeamChartSeries
  teamB: TeamChartSeries
  maxCumulativeRuns: number
  maxOverRuns: number
  hasDeliveries: boolean
}

function resolveBattingTeam(
  d: ResolvedDelivery,
  teamOf: Map<string, 'A' | 'B'>,
  firstBatting: 'A' | 'B',
): 'A' | 'B' | null {
  if (d.batter_id) {
    const mapped = teamOf.get(d.batter_id)
    if (mapped) return mapped
  }
  const secondBatting: 'A' | 'B' = firstBatting === 'A' ? 'B' : 'A'
  if (d.innings === 'FIRST') return firstBatting
  if (d.innings === 'SECOND') return secondBatting
  if (d.innings === 'SUPER_OVER_FIRST') return secondBatting
  if (d.innings === 'SUPER_OVER_SECOND') return firstBatting
  return null
}

export function buildMatchChartData(
  match: MatchInfo,
  members: MemberInfo[],
  deliveries: ResolvedDelivery[],
): MatchChartData {
  const teamOf = new Map<string, 'A' | 'B'>()
  members.forEach(m => {
    if (m.team === 'A' || m.team === 'B') {
      teamOf.set(m.player.id, m.team)
    }
  })

  const firstBatting: 'A' | 'B' = match.first_batting_team === 'B' ? 'B' : 'A'
  const legal = deliveries.filter(d => d.result !== 'TIMEOUT')

  // If the match entered a Super Over, main-match deliveries carry FIRST/SECOND
  // while match.overs was changed to 1 for the Super Over. Plot main-match
  // overs when available, and fall back to all legal deliveries otherwise.
  const mainDeliveries = legal.filter(
    d => !d.innings || d.innings === 'FIRST' || d.innings === 'SECOND',
  )
  const scoped = mainDeliveries.length > 0 ? mainDeliveries : legal

  const maxObservedOver = scoped.reduce((max, d) => Math.max(max, d.over ?? 0), -1)
  const configuredOvers = Math.max(1, match.overs || 1)
  const totalOvers = Math.max(configuredOvers, maxObservedOver + 1)

  const buildSeries = (team: 'A' | 'B'): TeamChartSeries => {
    const name =
      team === 'A' ? match.team_a_name || 'Team A' : match.team_b_name || 'Team B'

    const teamDelivs = scoped
      .filter(d => resolveBattingTeam(d, teamOf, firstBatting) === team)
      .slice()
      .sort((a, b) => a.over * 6 + a.ball - (b.over * 6 + b.ball))

    const linePoints: ScorePoint[] = [
      { overPos: 0, overLabel: '0.0', cumulativeRuns: 0, wickets: 0, isWicket: false },
    ]

    const overMap = new Map<number, { runs: number; wickets: number; balls: number }>()
    for (let i = 0; i < totalOvers; i++) {
      overMap.set(i, { runs: 0, wickets: 0, balls: 0 })
    }

    let cumRuns = 0
    let cumWickets = 0

    for (const d of teamDelivs) {
      const ov = Math.max(0, d.over ?? 0)
      const ball = Math.max(0, Math.min(5, d.ball ?? 0))
      const runs = d.runs_scored || 0
      const isWicket = d.result === 'OUT'

      cumRuns += runs
      if (isWicket) cumWickets += 1

      const bucket = overMap.get(ov) ?? { runs: 0, wickets: 0, balls: 0 }
      bucket.runs += runs
      if (isWicket) bucket.wickets += 1
      bucket.balls += 1
      overMap.set(ov, bucket)

      const overPos = ov + (ball + 1) / 6
      const overLabel = ball === 5 ? `${ov + 1}.0` : `${ov}.${ball + 1}`
      linePoints.push({
        overPos,
        overLabel,
        cumulativeRuns: cumRuns,
        wickets: cumWickets,
        isWicket,
      })
    }

    const overBars: OverBar[] = []
    for (let i = 0; i < totalOvers; i++) {
      const bucket = overMap.get(i) ?? { runs: 0, wickets: 0, balls: 0 }
      overBars.push({
        overNumber: i + 1,
        runs: bucket.runs,
        wickets: bucket.wickets,
        balls: bucket.balls,
      })
    }

    const fallbackRuns = team === 'A' ? match.team_a_runs ?? 0 : match.team_b_runs ?? 0
    const fallbackWkts = team === 'A' ? match.team_a_wickets ?? 0 : match.team_b_wickets ?? 0

    return {
      team,
      name,
      finalRuns: teamDelivs.length > 0 ? cumRuns : fallbackRuns,
      finalWickets: teamDelivs.length > 0 ? cumWickets : fallbackWkts,
      linePoints,
      overBars,
    }
  }

  const teamA = buildSeries('A')
  const teamB = buildSeries('B')

  const maxCumulativeRuns = Math.max(
    6,
    teamA.finalRuns,
    teamB.finalRuns,
    ...teamA.linePoints.map(p => p.cumulativeRuns),
    ...teamB.linePoints.map(p => p.cumulativeRuns),
  )

  const maxOverRuns = Math.max(
    6,
    ...teamA.overBars.map(b => b.runs),
    ...teamB.overBars.map(b => b.runs),
  )

  return {
    totalOvers,
    teamA,
    teamB,
    maxCumulativeRuns,
    maxOverRuns,
    hasDeliveries: scoped.length > 0,
  }
}
