import React from 'react'

interface IconProps {
  size?: number
  className?: string
  strokeWidth?: number
}

const base = (size = 16, strokeWidth = 1.9, className = '') => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  className,
  'aria-hidden': true as const,
})

export const SunIcon: React.FC<IconProps> = ({ size = 15, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
  </svg>
)

export const MoonIcon: React.FC<IconProps> = ({ size = 15, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
  </svg>
)

export const UserIcon: React.FC<IconProps> = ({ size = 16, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
    <circle cx="12" cy="7" r="4" />
  </svg>
)

export const UsersIcon: React.FC<IconProps> = ({ size = 16, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </svg>
)

export const CricketBatIcon: React.FC<IconProps> = ({ size = 16, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <path d="M14.5 3.5l6 6-9.2 9.2a2.5 2.5 0 0 1-3.54 0l-2.46-2.46a2.5 2.5 0 0 1 0-3.54L14.5 3.5z" />
    <path d="M6.8 17.2l-3.3 3.3" />
    <path d="M11.5 6.5l6 6" />
  </svg>
)

export const CricketBallIcon: React.FC<IconProps> = ({ size = 16, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <circle cx="12" cy="12" r="9" />
    <path d="M7.2 4.6a10 10 0 0 1 9.6 14.8" />
    <path d="M5.6 6.6a10 10 0 0 1 12.8 10.8" strokeDasharray="1.5 2" />
  </svg>
)

export const TrophyIcon: React.FC<IconProps> = ({ size = 18, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
    <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
    <path d="M4 22h16" />
    <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
    <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
    <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
  </svg>
)

export const ZapIcon: React.FC<IconProps> = ({ size = 16, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
  </svg>
)

export const CopyIcon: React.FC<IconProps> = ({ size = 15, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <rect x="9" y="9" width="13" height="13" rx="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </svg>
)

export const CheckIcon: React.FC<IconProps> = ({ size = 15, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <polyline points="20 6 9 17 4 12" />
  </svg>
)

export const LinkIcon: React.FC<IconProps> = ({ size = 15, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
  </svg>
)

export const VolumeOnIcon: React.FC<IconProps> = ({ size = 16, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
    <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
    <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
  </svg>
)

export const VolumeOffIcon: React.FC<IconProps> = ({ size = 16, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
    <line x1="23" y1="9" x2="17" y2="15" />
    <line x1="17" y1="9" x2="23" y2="15" />
  </svg>
)

export const PauseIcon: React.FC<IconProps> = ({ size = 15, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <rect x="6" y="4" width="4" height="16" rx="1" />
    <rect x="14" y="4" width="4" height="16" rx="1" />
  </svg>
)

export const PlayIcon: React.FC<IconProps> = ({ size = 15, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <polygon points="6 3 20 12 6 21 6 3" />
  </svg>
)

export const LogOutIcon: React.FC<IconProps> = ({ size = 15, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
    <polyline points="16 17 21 12 16 7" />
    <line x1="21" y1="12" x2="9" y2="12" />
  </svg>
)

export const ChatIcon: React.FC<IconProps> = ({ size = 16, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
  </svg>
)

export const ClipboardIcon: React.FC<IconProps> = ({ size = 16, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <rect x="8" y="2" width="8" height="4" rx="1" />
    <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
    <path d="M9 12h6M9 16h4" />
  </svg>
)

export const SearchIcon: React.FC<IconProps> = ({ size = 16, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <circle cx="11" cy="11" r="8" />
    <line x1="21" y1="21" x2="16.65" y2="16.65" />
  </svg>
)

export const SlidersIcon: React.FC<IconProps> = ({ size = 16, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <line x1="4" y1="21" x2="4" y2="14" />
    <line x1="4" y1="10" x2="4" y2="3" />
    <line x1="12" y1="21" x2="12" y2="12" />
    <line x1="12" y1="8" x2="12" y2="3" />
    <line x1="20" y1="21" x2="20" y2="16" />
    <line x1="20" y1="12" x2="20" y2="3" />
    <line x1="1" y1="14" x2="7" y2="14" />
    <line x1="9" y1="8" x2="15" y2="8" />
    <line x1="17" y1="16" x2="23" y2="16" />
  </svg>
)

export const EyeIcon: React.FC<IconProps> = ({ size = 16, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
)

export const EditIcon: React.FC<IconProps> = ({ size = 14, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
  </svg>
)

export const BookOpenIcon: React.FC<IconProps> = ({ size = 15, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
    <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
  </svg>
)

export const TargetIcon: React.FC<IconProps> = ({ size = 16, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <circle cx="12" cy="12" r="10" />
    <circle cx="12" cy="12" r="6" />
    <circle cx="12" cy="12" r="2" />
  </svg>
)

export const ClockIcon: React.FC<IconProps> = ({ size = 15, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <circle cx="12" cy="12" r="10" />
    <polyline points="12 6 12 12 16 14" />
  </svg>
)

export const RefreshIcon: React.FC<IconProps> = ({ size = 15, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <polyline points="23 4 23 10 17 10" />
    <polyline points="1 20 1 14 7 14" />
    <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
  </svg>
)

export const LockIcon: React.FC<IconProps> = ({ size = 14, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
  </svg>
)

export const ShieldIcon: React.FC<IconProps> = ({ size = 15, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
  </svg>
)

export const AwardIcon: React.FC<IconProps> = ({ size = 16, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <circle cx="12" cy="8" r="6" />
    <path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11" />
  </svg>
)

export const CoinIcon: React.FC<IconProps> = ({ size = 16, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="5" />
    <path d="M12 7v10" />
  </svg>
)

export const MenuIcon: React.FC<IconProps> = ({ size = 18, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <line x1="3" y1="6" x2="21" y2="6" />
    <line x1="3" y1="12" x2="21" y2="12" />
    <line x1="3" y1="18" x2="21" y2="18" />
  </svg>
)

export const XIcon: React.FC<IconProps> = ({ size = 16, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </svg>
)

export const MicIcon: React.FC<IconProps> = ({ size = 16, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
    <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
    <line x1="12" y1="19" x2="12" y2="23" />
    <line x1="8" y1="23" x2="16" y2="23" />
  </svg>
)

export const MicOffIcon: React.FC<IconProps> = ({ size = 16, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <line x1="1" y1="1" x2="23" y2="23" />
    <path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6" />
    <path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2a7 7 0 0 1-.11 1.23" />
    <line x1="12" y1="19" x2="12" y2="23" />
    <line x1="8" y1="23" x2="16" y2="23" />
  </svg>
)

export const VideoIcon: React.FC<IconProps> = ({ size = 16, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <polygon points="23 7 16 12 23 17 23 7" />
    <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
  </svg>
)

export const ArrowLeftIcon: React.FC<IconProps> = ({ size = 15, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <line x1="19" y1="12" x2="5" y2="12" />
    <polyline points="12 19 5 12 12 5" />
  </svg>
)

export const AlertIcon: React.FC<IconProps> = ({ size = 16, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
    <line x1="12" y1="9" x2="12" y2="13" />
    <line x1="12" y1="17" x2="12.01" y2="17" />
  </svg>
)

export const GamepadIcon: React.FC<IconProps> = ({ size = 16, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <line x1="6" y1="12" x2="10" y2="12" />
    <line x1="8" y1="10" x2="8" y2="14" />
    <line x1="15" y1="13" x2="15.01" y2="13" />
    <line x1="18" y1="11" x2="18.01" y2="11" />
    <rect x="2" y="6" width="20" height="12" rx="4" />
  </svg>
)

export const HomeIcon: React.FC<IconProps> = ({ size = 16, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    <polyline points="9 22 9 12 15 12 15 22" />
  </svg>
)

export const SparklesIcon: React.FC<IconProps> = ({ size = 15, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z" />
  </svg>
)

export const SmartphoneIcon: React.FC<IconProps> = ({ size = 16, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <rect x="5" y="2" width="14" height="20" rx="2" ry="2" />
    <line x1="12" y1="18" x2="12.01" y2="18" />
  </svg>
)

export const DownloadIcon: React.FC<IconProps> = ({ size = 15, className, strokeWidth }) => (
  <svg {...base(size, strokeWidth, className)}>
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="7 10 12 15 17 10" />
    <line x1="12" y1="15" x2="12" y2="3" />
  </svg>
)
