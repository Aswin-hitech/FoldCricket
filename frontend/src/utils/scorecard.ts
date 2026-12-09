/**
 * Builds a professional two-team scorecard and a Player-of-the-Match pick from
 * the resolved deliveries already shipped in every room snapshot.
 */

import type { MatchInfo, MemberInfo, ResolvedDelivery } from '../services/types'

export interface BattingRow {
  playerId: string
  name: string
  runs: number
  balls: number
  fours: number
  sixes: number
  strikeRate: string
  status: string
  isOut: boolean
  isStriker: boolean
}

export interface BowlingRow {
  playerId: string
  name: string
  overs: string
  maidens: number
  runs: number
  wickets: number
  economy: string
  isBowling: boolean
}

export interface TeamScorecard {
  team: 'A' | 'B'
  name: string
  runs: number
  wickets: number
  overs: string
  runRate: string
  batting: BattingRow[]
  bowling: BowlingRow[]
}

export interface PlayerOfMatch {
  playerId: string
  name: string
  team: 'A' | 'B' | string
  teamName: string
  runs: number
  balls: number
  fours: number
  sixes: number
  wickets: number
  runsConceded: number
  impact: number
  reason: string
}

export interface MatchScorecard {
  teamA: TeamScorecard
  teamB: TeamScorecard
  playerOfMatch: PlayerOfMatch | null
  winReason: string
  winner: string | null
  isComplete: boolean
}

const isLegalDelivery = (d: ResolvedDelivery) => d.result !== 'TIMEOUT'

const oversFromBalls = (balls: number) => `${Math.floor(balls / 6)}.${balls % 6}`

const strikeRate = (runs: number, balls: number) =>
  balls > 0 ? ((runs / balls) * 100).toFixed(1) : '0.0'

const economy = (runs: number, balls: number) =>
  balls > 0 ? (runs / (balls / 6)).toFixed(2) : '0.00'

export function buildMatchScorecard(
  match: MatchInfo,
  members: MemberInfo[],
  deliveries: ResolvedDelivery[],
): MatchScorecard {
  const teamOf = new Map<string, 'A' | 'B'>()
  members.forEach(m => {
    if (m.team === 'A' || m.team === 'B') teamOf.set(m.player.id, m.team)
  })

  const legal = deliveries.filter(isLegalDelivery)

  const buildTeam = (team: 'A' | 'B'): TeamScorecard => {
    const roster = members.filter(m => m.team === team)
    const dismissed = new Set(
      team === 'A'
        ? match.dismissed_batters_a ?? []
        : match.dismissed_batters_b ?? [],
    )

    const batting: BattingRow[] = roster.map(m => {
      const mine = legal.filter(d => d.batter_id === m.player.id)
      const runs = mine.reduce((sum, d) => sum + (d.runs_scored || 0), 0)
      const balls = mine.length
      const fours = mine.filter(d => d.runs_scored === 4).length
      const sixes = mine.filter(d => d.runs_scored === 6).length
      const isOut = mine.some(d => d.result === 'OUT') || dismissed.has(m.player.id)
      const isStriker = match.active_batter_id === m.player.id
      let status = 'Yet to bat'
      if (isStriker) status = 'Batting'
      else if (isOut) status = 'Out'
      else if (balls > 0) status = 'Not out'

      return {
        playerId: m.player.id,
        name: m.player.display_name,
        runs,
        balls,
        fours,
        sixes,
        strikeRate: strikeRate(runs, balls),
        status,
        isOut,
        isStriker,
      }
    })

    const bowling: BowlingRow[] = roster
      .map(m => {
        const mine = legal.filter(d => d.bowler_id === m.player.id)
        const balls = mine.length
        const runs = mine.reduce((sum, d) => sum + (d.runs_scored || 0), 0)
        const wickets = mine.filter(d => d.result === 'OUT').length
        return {
          playerId: m.player.id,
          name: m.player.display_name,
          overs: oversFromBalls(balls),
          maidens: 0,
          runs,
          wickets,
          economy: economy(runs, balls),
          isBowling: match.active_bowler_id === m.player.id,
        }
      })
      .filter(row => row.overs !== '0.0' || row.isBowling)

    const teamBattingDelivery = legal.filter(d => {
      const t = d.batter_id ? teamOf.get(d.batter_id) : undefined
      return t === team
    })
    const runs = teamBattingDelivery.reduce((sum, d) => sum + (d.runs_scored || 0), 0)
    const wickets = teamBattingDelivery.filter(d => d.result === 'OUT').length
    const balls = teamBattingDelivery.length

    return {
      team,
      name: team === 'A' ? match.team_a_name || 'Team A' : match.team_b_name || 'Team B',
      runs,
      wickets,
      overs: oversFromBalls(balls),
      runRate: economy(runs, balls),
      batting,
      bowling,
    }
  }

  const teamA = buildTeam('A')
  const teamB = buildTeam('B')

  const playerOfMatch = pickPlayerOfMatch(match, members, legal, teamA, teamB)

  return {
    teamA,
    teamB,
    playerOfMatch,
    winReason: match.result_summary ?? '',
    winner: match.winner ?? null,
    isComplete: Boolean(match.winner),
  }
}

function pickPlayerOfMatch(
  match: MatchInfo,
  members: MemberInfo[],
  legal: ResolvedDelivery[],
  teamA: TeamScorecard,
  teamB: TeamScorecard,
): PlayerOfMatch | null {
  if (legal.length === 0) return null

  const candidates = members
    .filter(m => m.team === 'A' || m.team === 'B')
    .map(m => {
      const batting = legal.filter(d => d.batter_id === m.player.id)
      const bowling = legal.filter(d => d.bowler_id === m.player.id)
      const runs = batting.reduce((sum, d) => sum + (d.runs_scored || 0), 0)
      const balls = batting.length
      const fours = batting.filter(d => d.runs_scored === 4).length
      const sixes = batting.filter(d => d.runs_scored === 6).length
      const wickets = bowling.filter(d => d.result === 'OUT').length
      const runsConceded = bowling.reduce((sum, d) => sum + (d.runs_scored || 0), 0)
      const ballsBowled = bowling.length

      // Runs and wickets decide it, with boundaries as the tie-breaker.
      const impact = runs + wickets * 20 + fours + sixes * 2
      return {
        member: m,
        runs,
        balls,
        fours,
        sixes,
        wickets,
        runsConceded,
        ballsBowled,
        impact,
      }
    })
    .filter(c => c.balls > 0 || c.wickets > 0 || c.ballsBowled > 0)

  if (candidates.length === 0) return null

  // Man of the Match must come from the winning team whenever there is a winner.
  const winnerTeam = match.winner === 'A' || match.winner === 'B' ? match.winner : null
  const pool = winnerTeam
    ? candidates.filter(c => c.member.team === winnerTeam)
    : candidates
  const ranked = pool.length > 0 ? pool : candidates

  ranked.sort((a, b) => {
    if (b.impact !== a.impact) return b.impact - a.impact
    if (b.sixes !== a.sixes) return b.sixes - a.sixes
    return a.balls - b.balls
  })

  const best = ranked[0]
  const teamName =
    best.member.team === 'A' ? teamA.name : teamB.name

  const parts: string[] = []
  if (best.runs > 0) {
    const boundaryNote =
      best.fours || best.sixes
        ? ` (${[best.fours ? `${best.fours}×4` : '', best.sixes ? `${best.sixes}×6` : '']
            .filter(Boolean)
            .join(', ')})`
        : ''
    parts.push(
      `${best.runs} run${best.runs === 1 ? '' : 's'} off ${best.balls} ball${best.balls === 1 ? '' : 's'}${boundaryNote}`,
    )
  }
  if (best.wickets > 0) {
    parts.push(
      `${best.wickets} wicket${best.wickets === 1 ? '' : 's'} for ${best.runsConceded} runs`,
    )
  }

  return {
    playerId: best.member.player.id,
    name: best.member.player.display_name,
    team: best.member.team || '',
    teamName,
    runs: best.runs,
    balls: best.balls,
    fours: best.fours,
    sixes: best.sixes,
    wickets: best.wickets,
    runsConceded: best.runsConceded,
    impact: best.impact,
    reason: parts.join(' & ') || 'Key contribution to the match',
  }
}
