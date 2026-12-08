import React from 'react'
import styles from './HandGesture.module.css'

interface HandGestureProps {
  number: number
  size?: number
  className?: string
  animated?: boolean
}

/**
 * Studio-crafted SVG Hand Gestures for classic Hand Cricket numbers (1–6).
 * Uses unique gradient IDs per gesture instance and clean anatomical contours.
 */
export const HandGesture: React.FC<HandGestureProps> = ({
  number,
  size = 48,
  className = '',
  animated = false,
}) => {
  const uid = `hg-${number}`

  return (
    <div
      className={`${styles.handWrapper} ${animated ? styles.animatedHand : ''} ${className}`}
      style={{ width: size, height: size }}
      aria-label={`Hand gesture showing ${number}`}
    >
      <svg
        viewBox="0 0 100 100"
        width={size}
        height={size}
        className={styles.svgHand}
      >
        <defs>
          <linearGradient id={`${uid}-palm`} x1="15%" y1="0%" x2="85%" y2="100%">
            <stop offset="0%" stopColor="#fde0c2" />
            <stop offset="55%" stopColor="#f3b684" />
            <stop offset="100%" stopColor="#d98952" />
          </linearGradient>

          <linearGradient id={`${uid}-finger`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#ffedd9" />
            <stop offset="65%" stopColor="#f4b988" />
            <stop offset="100%" stopColor="#d78750" />
          </linearGradient>

          <linearGradient id={`${uid}-curl`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#f2b27f" />
            <stop offset="100%" stopColor="#c4713c" />
          </linearGradient>

          <filter id={`${uid}-shadow`} x="-15%" y="-15%" width="130%" height="135%">
            <feDropShadow dx="0" dy="2.5" stdDeviation="2" floodColor="rgba(15, 23, 42, 0.25)" />
          </filter>
        </defs>

        <g filter={`url(#${uid}-shadow)`} stroke="#b86634" strokeWidth="1.2" strokeLinejoin="round">
          {number === 1 && (
            <g>
              {/* Palm fist */}
              <path d="M31 52 C31 43 69 43 69 52 L67 82 C67 89 33 89 33 82 Z" fill={`url(#${uid}-palm)`} />
              {/* Curled fingers */}
              <rect x="44" y="48" width="9.5" height="22" rx="4.75" fill={`url(#${uid}-curl)`} />
              <rect x="53.5" y="50" width="9" height="20" rx="4.5" fill={`url(#${uid}-curl)`} />
              <rect x="62" y="54" width="8" height="17" rx="4" fill={`url(#${uid}-curl)`} />
              {/* Index finger extended */}
              <rect x="35" y="13" width="10.5" height="42" rx="5.25" fill={`url(#${uid}-finger)`} />
              <ellipse cx="40.25" cy="18" rx="3" ry="2.2" fill="#fff7ed" stroke="none" opacity="0.85" />
              <line x1="36.5" y1="28" x2="44" y2="28" stroke="#c06c38" strokeWidth="1" opacity="0.65" />
              <line x1="36.5" y1="39" x2="44" y2="39" stroke="#c06c38" strokeWidth="1" opacity="0.65" />
              {/* Thumb tucked across */}
              <path d="M30 61 C30 53 47 54 51 63 C48 70 33 70 30 61 Z" fill={`url(#${uid}-finger)`} />
            </g>
          )}

          {number === 2 && (
            <g>
              <path d="M30 52 C30 43 70 43 70 52 L68 83 C68 89 32 89 32 83 Z" fill={`url(#${uid}-palm)`} />
              <rect x="53" y="50" width="9.5" height="21" rx="4.75" fill={`url(#${uid}-curl)`} />
              <rect x="61.5" y="54" width="8.5" height="18" rx="4.25" fill={`url(#${uid}-curl)`} />
              {/* Index & Middle */}
              <rect x="34" y="15" width="10" height="41" rx="5" fill={`url(#${uid}-finger)`} transform="rotate(-7 39 46)" />
              <rect x="46" y="13" width="10.2" height="43" rx="5.1" fill={`url(#${uid}-finger)`} transform="rotate(7 51 46)" />
              <ellipse cx="35.5" cy="19.5" rx="2.8" ry="2" fill="#fff7ed" stroke="none" opacity="0.85" />
              <ellipse cx="55.2" cy="17.5" rx="2.9" ry="2" fill="#fff7ed" stroke="none" opacity="0.85" />
              <path d="M29 62 C29 54 49 55 53 64 C49 71 32 71 29 62 Z" fill={`url(#${uid}-finger)`} />
            </g>
          )}

          {number === 3 && (
            <g>
              <path d="M28 52 C28 43 72 43 72 52 L70 83 C70 89 30 89 30 83 Z" fill={`url(#${uid}-palm)`} />
              <rect x="62" y="54" width="8.5" height="18" rx="4.25" fill={`url(#${uid}-curl)`} />
              {/* Index, Middle, Ring */}
              <rect x="31" y="17" width="9.5" height="39" rx="4.75" fill={`url(#${uid}-finger)`} transform="rotate(-10 35 48)" />
              <rect x="44" y="13" width="10" height="43" rx="5" fill={`url(#${uid}-finger)`} />
              <rect x="56" y="17" width="9.5" height="39" rx="4.75" fill={`url(#${uid}-finger)`} transform="rotate(10 61 48)" />
              <ellipse cx="30" cy="21" rx="2.6" ry="1.9" fill="#fff7ed" stroke="none" opacity="0.85" />
              <ellipse cx="49" cy="17" rx="2.8" ry="2" fill="#fff7ed" stroke="none" opacity="0.85" />
              <ellipse cx="67.5" cy="21" rx="2.6" ry="1.9" fill="#fff7ed" stroke="none" opacity="0.85" />
              <path d="M28 62 C28 54 55 55 59 64 C54 71 31 71 28 62 Z" fill={`url(#${uid}-finger)`} />
            </g>
          )}

          {number === 4 && (
            <g>
              <path d="M26 51 C26 42 74 42 74 51 L71 84 C71 89 29 89 29 84 Z" fill={`url(#${uid}-palm)`} />
              <rect x="29" y="17" width="9" height="39" rx="4.5" fill={`url(#${uid}-finger)`} transform="rotate(-8 33 48)" />
              <rect x="40" y="13" width="9.5" height="43" rx="4.75" fill={`url(#${uid}-finger)`} transform="rotate(-2.5 44 48)" />
              <rect x="51" y="15" width="9.5" height="41" rx="4.75" fill={`url(#${uid}-finger)`} transform="rotate(3 55 48)" />
              <rect x="62" y="23" width="8.5" height="33" rx="4.25" fill={`url(#${uid}-finger)`} transform="rotate(8 66 48)" />
              <ellipse cx="30" cy="21" rx="2.5" ry="1.8" fill="#fff7ed" stroke="none" opacity="0.85" />
              <ellipse cx="43.5" cy="17" rx="2.6" ry="1.8" fill="#fff7ed" stroke="none" opacity="0.85" />
              <ellipse cx="56.5" cy="19" rx="2.6" ry="1.8" fill="#fff7ed" stroke="none" opacity="0.85" />
              <ellipse cx="68.5" cy="27" rx="2.3" ry="1.7" fill="#fff7ed" stroke="none" opacity="0.85" />
              {/* Thumb tucked inside palm */}
              <path d="M26 62 C26 55 45 57 48 66 C43 72 28 71 26 62 Z" fill={`url(#${uid}-finger)`} />
            </g>
          )}

          {number === 5 && (
            <g>
              <path d="M29 51 C29 41 75 41 75 51 L71 84 C71 89 31 89 31 84 Z" fill={`url(#${uid}-palm)`} />
              {/* Extended Thumb */}
              <path d="M32 58 C22 56 12 46 12 36 C12 30 20 28 28 34 C34 39 38 48 38 56 Z" fill={`url(#${uid}-finger)`} />
              <ellipse cx="17" cy="34.5" rx="3.2" ry="2" fill="#fff7ed" stroke="none" opacity="0.85" transform="rotate(-22 17 34.5)" />
              <rect x="32" y="16" width="9" height="39" rx="4.5" fill={`url(#${uid}-finger)`} transform="rotate(-7 36 48)" />
              <rect x="43" y="12" width="9.5" height="43" rx="4.75" fill={`url(#${uid}-finger)`} transform="rotate(-2 47 48)" />
              <rect x="54" y="14" width="9.5" height="41" rx="4.75" fill={`url(#${uid}-finger)`} transform="rotate(4 58 48)" />
              <rect x="65" y="21" width="8.5" height="35" rx="4.25" fill={`url(#${uid}-finger)`} transform="rotate(9 69 48)" />
              <ellipse cx="32.5" cy="19.5" rx="2.5" ry="1.8" fill="#fff7ed" stroke="none" opacity="0.85" />
              <ellipse cx="46.5" cy="16" rx="2.6" ry="1.8" fill="#fff7ed" stroke="none" opacity="0.85" />
              <ellipse cx="59.5" cy="18" rx="2.6" ry="1.8" fill="#fff7ed" stroke="none" opacity="0.85" />
              <ellipse cx="71.5" cy="25" rx="2.3" ry="1.7" fill="#fff7ed" stroke="none" opacity="0.85" />
            </g>
          )}

          {number === 6 && (
            <g>
              {/* Fist */}
              <path d="M38 42 C38 34 75 34 75 45 L71 83 C71 89 42 89 42 83 Z" fill={`url(#${uid}-palm)`} />
              <rect x="42" y="44" width="30" height="9" rx="4.5" fill={`url(#${uid}-curl)`} />
              <rect x="43" y="54" width="29" height="9" rx="4.5" fill={`url(#${uid}-curl)`} />
              <rect x="44" y="64" width="28" height="9" rx="4.5" fill={`url(#${uid}-curl)`} />
              <rect x="45" y="74" width="26" height="8" rx="4" fill={`url(#${uid}-curl)`} />
              {/* Iconic Thumbs-Out 6 */}
              <path d="M44 60 C34 60 15 52 12 39 C10 31 20 27 28 33 C36 39 44 47 46 54 Z" fill={`url(#${uid}-finger)`} />
              <ellipse cx="17" cy="35" rx="3.3" ry="2.2" fill="#fff7ed" stroke="none" opacity="0.85" transform="rotate(-25 17 35)" />
              <line x1="27" y1="41" x2="31" y2="48" stroke="#c06c38" strokeWidth="1.1" opacity="0.65" />
            </g>
          )}
        </g>
      </svg>
    </div>
  )
}
