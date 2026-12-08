import React from 'react'
import type { MatchScorecard, TeamScorecard } from '../../utils/scorecard'
import { AwardIcon, ClockIcon, CricketBallIcon, CricketBatIcon, TrophyIcon } from './Icons'
import styles from './ScorecardView.module.css'

interface ScorecardViewProps {
  scorecard: MatchScorecard
  myTeam?: string | null
}

/**
 * Professional two-team scorecard: full batting and bowling tables plus the
 * Player of the Match with the reason the match was won.
 */
export const ScorecardView: React.FC<ScorecardViewProps> = ({ scorecard, myTeam }) => {
  const { playerOfMatch, winReason, isComplete, winner } = scorecard

  return (
    <div className={styles.root}>
      <div className={styles.teamsGrid}>
        <TeamBlock card={scorecard.teamA} myTeam={myTeam} winner={winner} />
        <TeamBlock card={scorecard.teamB} myTeam={myTeam} winner={winner} />
      </div>

      {playerOfMatch && (
        <div className={styles.momCard}>
          <div className={styles.momTrophy}><AwardIcon size={26} /></div>
          <div className={styles.momBody}>
            <div className={styles.momTop}>
              <span className={styles.momLabel}>{isComplete ? 'PLAYER OF THE MATCH' : 'PLAYER OF THE MATCH (LIVE)'}</span>
              <span className={styles.momTeam}>{playerOfMatch.teamName}</span>
            </div>
            <h3 className={styles.momName}>{playerOfMatch.name}</h3>
            <div className={styles.momStats}>
              {playerOfMatch.balls > 0 && (
                <span>{playerOfMatch.runs} runs ({playerOfMatch.balls}b)</span>
              )}
              {playerOfMatch.wickets > 0 && (
                <span>{playerOfMatch.wickets} wkt{playerOfMatch.wickets === 1 ? '' : 's'} · {playerOfMatch.runsConceded} runs</span>
              )}
              {playerOfMatch.balls === 0 && playerOfMatch.wickets === 0 && (
                <span>All-round contribution</span>
              )}
            </div>
            <p className={styles.momReason}>{playerOfMatch.reason}</p>
          </div>
        </div>
      )}

      {winReason && (
        <div className={styles.resultNote}>
          <span className={styles.resultIcon}>{isComplete ? <TrophyIcon size={17} /> : <ClockIcon size={17} />}</span>
          <span>{isComplete ? winReason : `Match in progress — ${winReason}`}</span>
        </div>
      )}
    </div>
  )
}

const TeamBlock: React.FC<{ card: TeamScorecard; myTeam?: string | null; winner: string | null }> = ({
  card,
  myTeam,
  winner,
}) => {
  const isMine = myTeam === card.team
  const isWinner = winner === card.team

  return (
    <section className={`${styles.teamBlock} ${isMine ? styles.myBlock : ''}`} data-team={card.team}>
      <header className={styles.teamHeader}>
        <div className={styles.teamId}>
          <span className={styles.teamFlag}>{card.team === 'A' ? <CricketBatIcon size={16} /> : <CricketBallIcon size={16} />}</span>
          <span className={styles.teamName}>{card.name}</span>
          {isWinner && <span className={styles.winnerTag}>WINNER</span>}
          {isMine && <span className={styles.mineTag}>Your team</span>}
        </div>
        <div className={styles.teamScore}>
          <strong>{card.runs}/{card.wickets}</strong>
          <span>({card.overs} ov · RR {card.runRate})</span>
        </div>
      </header>

      <h4 className={styles.tableTitle}>Batting</h4>
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Batter</th>
              <th>R</th>
              <th>B</th>
              <th>4s</th>
              <th>6s</th>
              <th>SR</th>
              <th className={styles.statusCol}>Status</th>
            </tr>
          </thead>
          <tbody>
            {card.batting.map(row => (
              <tr key={row.playerId} className={row.isStriker ? styles.strikerRow : ''}>
                <td className={styles.nameCell}>
                  {row.name}
                  {row.isStriker && <span className={styles.liveDot} />}
                </td>
                <td className={styles.numCell}>{row.runs}</td>
                <td className={styles.numCell}>{row.balls}</td>
                <td className={styles.numCell}>{row.fours}</td>
                <td className={styles.numCell}>{row.sixes}</td>
                <td className={styles.numCell}>{row.strikeRate}</td>
                <td className={`${styles.statusCol} ${row.isOut ? styles.outStatus : ''}`}>{row.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h4 className={styles.tableTitle}>Bowling</h4>
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Bowler</th>
              <th>O</th>
              <th>R</th>
              <th>W</th>
              <th>Econ</th>
            </tr>
          </thead>
          <tbody>
            {card.bowling.length === 0 ? (
              <tr>
                <td colSpan={5} className={styles.emptyCell}>No bowling yet</td>
              </tr>
            ) : (
              card.bowling.map(row => (
                <tr key={row.playerId} className={row.isBowling ? styles.strikerRow : ''}>
                  <td className={styles.nameCell}>
                    {row.name}
                    {row.isBowling && <span className={styles.liveDot} />}
                  </td>
                  <td className={styles.numCell}>{row.overs}</td>
                  <td className={styles.numCell}>{row.runs}</td>
                  <td className={styles.numCell}>{row.wickets}</td>
                  <td className={styles.numCell}>{row.economy}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  )
}
