import React, { useEffect, useState } from 'react'
import styles from './DancingDolls.module.css'

interface DancingDollsProps {
  trigger: 'FOUR' | 'SIX' | null
}

const DOLLS = ['🕺', '💃', '👯', '🕺', '💃', '👯']

/**
 * Boundary celebration: a line of dancing dolls plus a FOUR!/SIX! banner.
 * Purely presentational; the arena clears the trigger after the 2s reveal.
 */
export const DancingDolls: React.FC<DancingDollsProps> = ({ trigger }) => {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (!trigger) {
      setVisible(false)
      return
    }
    setVisible(true)
    const timer = setTimeout(() => setVisible(false), 2200)
    return () => clearTimeout(timer)
  }, [trigger])

  if (!visible || !trigger) return null

  return (
    <div className={styles.overlay} data-trigger={trigger} aria-hidden="true">
      <div className={styles.banner}>{trigger === 'SIX' ? 'SIX!' : 'FOUR!'}</div>
      <div className={styles.dolls}>
        {DOLLS.map((doll, i) => (
          <span
            key={i}
            className={styles.doll}
            style={{ animationDelay: `${i * 0.09}s`, fontSize: `${2.1 + (i % 3) * 0.35}rem` }}
          >
            {doll}
          </span>
        ))}
      </div>
      <div className={styles.sparkles}>
        {['✨', '🎉', '⭐', '🎊', '✨', '🎉'].map((s, i) => (
          <span key={i} className={styles.sparkle} style={{ animationDelay: `${i * 0.12}s` }}>
            {s}
          </span>
        ))}
      </div>
    </div>
  )
}
