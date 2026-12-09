/**
 * Result Page – match summary, personalized win/loss/draw outcome, thank you card,
 * and automatic/manual return to landing page.
 */

import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useSocket } from '../../hooks/useSocket'
import { clearActiveRoom, getStoredSessionToken } from '../../services/socket'
import { ThemeToggle } from '../../context/ThemeContext'
import { Footer } from '../components/Footer'
import { CelebrationEffects } from '../components/CelebrationEffects'
import { ScorecardView } from '../components/ScorecardView'
import { MatchCharts } from '../components/MatchCharts'
import { buildMatchScorecard } from '../../utils/scorecard'
import { buildMatchChartData } from '../../utils/matchCharts'
import { downloadMatchScorecardPdf } from '../../utils/scorecardPdf'
import { FirstGameFeedbackModal } from '../components/FirstGameFeedbackModal'
import {
  AlertIcon,
  AwardIcon,
  ClipboardIcon,
  ClockIcon,
  CricketBatIcon,
  DownloadIcon,
  EyeIcon,
  HomeIcon,
  RefreshIcon,
  SparklesIcon,
  TrophyIcon,
} from '../components/Icons'
import { sound } from '../../services/sound'
import { vibration } from '../../services/vibration'
import { stopVoiceSession } from '../../services/voiceSession'
import styles from './ResultPage.module.css'

export default function ResultPage() {
  const { roomId } = useParams<{ roomId: string }>()
  const navigate = useNavigate()
  const sessionToken = getStoredSessionToken() || undefined
  const { snapshot, syncRoom, rematchRoom, updateVoiceState } = useSocket(sessionToken)
  const myPlayerId = snapshot?.self_player_id || localStorage.getItem('hcl_player_id') || ''

  // The scorecard stays on screen for a full 50 seconds after the match ends.
  const [countdown, setCountdown] = useState(50)
  const [showFeedbackModal, setShowFeedbackModal] = useState(false)

  // The match is over: release the microphone and every voice transport, and
  // let the room know we are no longer publishing.
  useEffect(() => {
    stopVoiceSession()
    if (roomId) updateVoiceState(roomId, false, true)
  }, [roomId, updateVoiceState])

  // The scorecard must stay unobstructed for its full 50-second window, so the
  // first-game feedback report is offered via the action button instead of
  // popping over the scorecard automatically.

  useEffect(() => {
    if (roomId) {
      syncRoom(roomId)
    }
  }, [roomId, syncRoom])

  // Follow the room if it moves on while this page is open: another player can
  // start a rematch, or a new match can begin, and this screen must not keep
  // showing the previous scorecard.
  const roomStatus = snapshot?.room?.status
  useEffect(() => {
    if (!snapshot || !roomStatus || roomStatus === 'MATCH_COMPLETE') return
    if (roomStatus === 'AWAITING_FIRST_BALL' || roomStatus === 'INNINGS_ACTIVE' || roomStatus === 'INNINGS_BREAK' || roomStatus === 'PAUSED') {
      navigate(`/room/${roomId}/arena`, { replace: true })
      return
    }
    if (roomStatus === 'WAITING_FOR_PLAYERS' || roomStatus === 'LOBBY_READY' || roomStatus === 'RULEBOOK_REQUIRED' || roomStatus === 'TOSS' || roomStatus === 'MATCH_SETUP') {
      navigate(`/room/${roomId}`, { replace: true })
    }
  }, [snapshot, roomStatus, navigate, roomId])

  const match = snapshot?.match
  const members = snapshot?.members ?? []
  const myMembership = members.find(m => m.player.id === myPlayerId)
  const myTeam = myMembership?.team
  const isSpectator = Boolean(myMembership?.is_spectator)

  const teamATotal = match?.team_a_runs ?? 0
  const teamBTotal = match?.team_b_runs ?? 0
  const winner = match?.winner

  const scorecard = useMemo(
    () =>
      match
        ? buildMatchScorecard(match, members, snapshot?.recent_deliveries ?? [])
        : null,
    [match, members, snapshot?.recent_deliveries],
  )

  const chartData = useMemo(
    () =>
      match
        ? buildMatchChartData(match, members, snapshot?.recent_deliveries ?? [])
        : null,
    [match, members, snapshot?.recent_deliveries],
  )

  function handleDownloadPdf() {
    if (!scorecard || !chartData) return
    sound.playClick()
    downloadMatchScorecardPdf({
      scorecard,
      charts: chartData,
      joinCode: snapshot?.room?.join_code,
      overs: match?.overs,
    })
  }

  const isTie = winner === 'TIE'
  const isWin = !!myTeam && winner === myTeam
  const isLoss = !!myTeam && (winner === 'A' || winner === 'B') && winner !== myTeam
  const isAbrupted =
    match?.result_summary?.toLowerCase().includes('forfeit') ||
    match?.result_summary?.toLowerCase().includes('disconnect')

  const teamA = members.filter(m => m.team === 'A')
  const teamB = members.filter(m => m.team === 'B')

  // Sound and vibration effect based on player outcome
  useEffect(() => {
    if (isWin || isTie) {
      sound.playWin()
      vibration.win()
    }
  }, [isWin, isTie])

  // Automatic return countdown to landing page (paused while feedback modal is open)
  useEffect(() => {
    if (showFeedbackModal) return

    const timer = setInterval(() => {
      setCountdown(prev => {
        if (prev <= 1) {
          clearInterval(timer)
          clearActiveRoom()
          navigate('/')
          return 0
        }
        return prev - 1
      })
    }, 1000)

    return () => clearInterval(timer)
  }, [navigate, showFeedbackModal])

  const outcomeType = isWin ? 'WIN' : isLoss ? 'LOSS' : isTie ? 'TIE' : 'SPECTATOR'

  return (
    <div className={styles.page}>
      <div className={styles.topBar}>
        <div className={styles.brandLockup} onClick={() => navigate('/')} style={{ cursor: 'pointer' }}>
          <img src="/logo.jpg" alt="FoldCricket" className={styles.brandLogo} />
          <span>FoldCricket</span>
        </div>
        <ThemeToggle />
      </div>

      <div className={styles.content}>
        {/* Outcome Emblem */}
        <div className={styles.trophy} data-type={outcomeType}>
          {isSpectator ? <EyeIcon size={36} /> : isWin ? <TrophyIcon size={38} /> : isLoss ? <CricketBatIcon size={36} /> : isTie ? <AwardIcon size={38} /> : <TrophyIcon size={38} />}
        </div>

        {/* 1. Mention the Match Score First */}
        <div className={styles.scoreSummaryBox}>
          <div className={styles.scoreSummaryItem}>
            <span className={styles.scoreSummaryTeam}>{match?.team_a_name || 'Team A'}</span>
            <span className={`${styles.scoreSummaryRuns} tabular`}>{teamATotal}/{match?.team_a_wickets ?? 0}</span>
          </div>
          <span className={styles.scoreSummaryVs}>VS</span>
          <div className={styles.scoreSummaryItem}>
            <span className={styles.scoreSummaryTeam}>{match?.team_b_name || 'Team B'}</span>
            <span className={`${styles.scoreSummaryRuns} tabular`}>{teamBTotal}/{match?.team_b_wickets ?? 0}</span>
          </div>
        </div>

        {/* 2. Then Display the Match Result */}
        <h1
          className={`${styles.title} ${
            isWin ? styles.titleWin : isLoss ? styles.titleLoss : styles.titleTie
          }`}
        >
          {match?.result_summary
            ? match.result_summary
            : isWin
            ? 'You Won the Match!'
            : isLoss
            ? 'Hard Luck — You Lost'
            : isTie
            ? 'What a Match! It’s a Draw!'
            : 'Match Concluded'}
        </h1>

        {/* Outcome Badge */}
        <div className={styles.outcomeBadge} data-type={outcomeType}>
          {isSpectator
            ? 'THANKS FOR WATCHING'
            : isWin
            ? 'VICTORY'
            : isLoss
            ? 'MATCH OVER'
            : isTie
            ? 'TIED MATCH'
            : 'MATCH COMPLETE'}
        </div>

        <p className={styles.summary}>{match?.result_summary ?? ''}</p>

        {/* Abrupted / Forfeit notification banner if game ended prematurely */}
        {isAbrupted && (
          <div className={styles.abruptedNotice}>
            <AlertIcon size={16} />
            <span>Match concluded early due to player disconnection or forfeit.</span>
          </div>
        )}

        {/* Full professional scorecard + match progression charts */}
        {scorecard ? (
          <div className={styles.fullScorecard}>
            <ScorecardView scorecard={scorecard} myTeam={myTeam} />
            {chartData && (
              <div style={{ marginTop: '18px' }}>
                <MatchCharts data={chartData} />
              </div>
            )}
          </div>
        ) : (
          <div className={styles.scorecard}>
            <TeamScore
              label={match?.team_a_name || 'Team A'}
              team="A"
              runs={teamATotal}
              wickets={match?.team_a_wickets ?? 0}
              isWinner={winner === 'A'}
              players={teamA.map(m => m.player.display_name)}
              isMyTeam={myTeam === 'A'}
            />
            <div className={styles.vs}>VS</div>
            <TeamScore
              label={match?.team_b_name || 'Team B'}
              team="B"
              runs={teamBTotal}
              wickets={match?.team_b_wickets ?? 0}
              isWinner={winner === 'B'}
              players={teamB.map(m => m.player.display_name)}
              isMyTeam={myTeam === 'B'}
            />
          </div>
        )}

        {/* Thank You Section */}
        <div className={styles.thankYouCard}>
          <div className={styles.thankYouEmoji}><SparklesIcon size={24} /></div>
          <h2 className={styles.thankYouTitle}>
            {isSpectator ? 'Thanks for Watching FoldCricket!' : 'Thank You for Playing FoldCricket!'}
          </h2>
          <p className={styles.thankYouText}>
            {isSpectator
              ? 'Thanks for cheering from the stands! Grab a room code any time to jump in as a player — or settle into the spectator stand again.'
              : 'Thank you for picking your vintage school memories with us today. Whether it was a thrilling boundary or a nail-biting wicket, we hope you enjoyed every delivery!'}
          </p>
        </div>

        {/* Auto Return Countdown Notice */}
        <div className={styles.autoReturnBanner}>
          <ClockIcon size={15} />
          <span>Automatically returning to landing page in <strong className="tabular">{countdown}s</strong></span>
        </div>

        {/* Actions */}
        <div className={styles.actions}>
          <button
            className="btn btn-primary"
            onClick={() => {
              clearActiveRoom()
              navigate('/')
            }}
          >
            <HomeIcon size={15} />
            <span>Return to Landing Page ({countdown}s)</span>
          </button>
          {scorecard && chartData && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleDownloadPdf}
            >
              <DownloadIcon size={15} />
              <span>Download PDF (Scorecard &amp; Charts)</span>
            </button>
          )}
          {!isSpectator && (
            <button
              className="btn btn-secondary"
              onClick={() => {
                sound.playClick()
                if (roomId) rematchRoom(roomId)
                navigate(`/room/${roomId}`)
              }}
            >
              <RefreshIcon size={15} />
              <span>Rematch in Lobby</span>
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              sound.playClick()
              setShowFeedbackModal(true)
            }}
          >
            <ClipboardIcon size={15} />
            <span>First Game Feedback</span>
          </button>
        </div>
      </div>

      {/* First Game Feedback Report Modal for Supabase collection */}
      <FirstGameFeedbackModal
        isOpen={showFeedbackModal}
        onClose={() => setShowFeedbackModal(false)}
        myPlayerId={myPlayerId}
        myDisplayName={myMembership?.player.display_name || 'Player'}
        roomCode={snapshot?.room?.join_code}
        matchSummary={match?.result_summary}
      />

      <Footer />

      {/* Confetti celebration shower for victory / tie */}
      {(isWin || isTie || !myTeam) && <CelebrationEffects trigger="WIN" />}
    </div>
  )
}

function TeamScore({
  label,
  team,
  runs,
  wickets,
  isWinner,
  players,
  isMyTeam,
}: {
  label: string
  team: 'A' | 'B'
  runs: number
  wickets: number
  isWinner: boolean
  players: string[]
  isMyTeam?: boolean
}) {
  return (
    <div
      className={`${styles.teamScore} ${isWinner ? styles.winnerCard : ''}`}
      data-team={team}
    >
      {isWinner && <div className={styles.winnerBadge}><TrophyIcon size={11} /> WINNER</div>}
      <h2 className={styles.teamLabel}>
        {label} {isMyTeam && <small style={{ color: 'var(--color-team-a)' }}>(Your Team)</small>}
      </h2>
      <div className={styles.runs}>{runs}</div>
      <div className={styles.wickets}>/{wickets} wkts</div>
      <div className={styles.players}>
        {players.map(p => (
          <span key={p} className={styles.player}>
            {p}
          </span>
        ))}
      </div>
    </div>
  )
}
