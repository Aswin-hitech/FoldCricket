import React, { useEffect } from 'react'
import type { MatchScorecard } from '../../utils/scorecard'
import { ScorecardView } from './ScorecardView'
import { ClipboardIcon, XIcon } from './Icons'
import styles from './ScorecardModal.module.css'

interface ScorecardModalProps {
  open: boolean
  onClose: () => void
  scorecard: MatchScorecard | null
  myTeam?: string | null
}

/** Full-screen scorecard tab opened from the arena. */
export const ScorecardModal: React.FC<ScorecardModalProps> = ({
  open,
  onClose,
  scorecard,
  myTeam,
}) => {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open || !scorecard) return null

  return (
    <div className={styles.overlay} role="dialog" aria-modal aria-label="Match scorecard" onClick={onClose}>
      <div className={styles.card} onClick={e => e.stopPropagation()}>
        <header className={styles.header}>
          <div className={styles.titleGroup}>
            <span className={styles.titleIcon}><ClipboardIcon size={20} /></span>
            <div>
              <h2 className={styles.title}>Match Scorecard</h2>
              <span className={styles.subtitle}>
                {scorecard.isComplete ? 'Final result' : 'Live — updates ball by ball'}
              </span>
            </div>
          </div>
          <button type="button" className={styles.closeBtn} onClick={onClose} aria-label="Close scorecard">
            <XIcon size={16} />
          </button>
        </header>
        <div className={styles.body}>
          <ScorecardView scorecard={scorecard} myTeam={myTeam} />
        </div>
      </div>
    </div>
  )
}
