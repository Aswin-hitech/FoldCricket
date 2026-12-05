import React, { useEffect, useRef, useState } from 'react'
import { useLaptopDevice } from '../../hooks/useLaptopDevice'
import type { VideoCallSession } from '../../services/types'
import styles from './VideoCallPanel.module.css'

interface PanelMember {
  player: { id: string; display_name: string; connection_state?: string }
  team?: 'A' | 'B' | string | null
  is_captain?: boolean
}

interface VideoCallPanelProps {
  isOpen: boolean
  /** Ends a private call, stops the camera, or hides remote video. */
  onClose: () => void
  members: PanelMember[]
  myPlayerId: string
  myDisplayName: string
  isMuted: boolean
  onToggleMute: () => void
  localStream: MediaStream | null
  remoteStreams: Record<string, MediaStream>
  cameraOn: boolean
  cameraError: string | null
  network: { latency: number | null }
  callPeer: VideoCallSession | null
  onToggleCamera: () => void
  canToggleCamera: boolean
}

type ResizeDir = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se'

const MIN_PANEL_WIDTH = 240
const MIN_PANEL_HEIGHT = 180
const VIEWPORT_MARGIN = 8

/** Mirrors a live MediaStream into a muted <video> element. */
const StreamVideo: React.FC<{ stream: MediaStream | null; mirrored?: boolean }> = ({
  stream,
  mirrored = false,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null)

  useEffect(() => {
    const el = videoRef.current
    if (!el) return
    if (el.srcObject !== stream) el.srcObject = stream
    if (stream) el.play().catch(() => {})
    return () => {
      if (el.srcObject === stream) el.srcObject = null
    }
  }, [stream])

  return (
    <video
      ref={videoRef}
      autoPlay
      playsInline
      muted
      className={styles.videoStream}
      style={mirrored ? undefined : { transform: 'none' }}
    />
  )
}

const CameraIcon: React.FC<{ off?: boolean }> = ({ off = false }) => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {off ? (
      <>
        <path d="M16 16v1a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2" />
        <path d="M10.66 5H14a2 2 0 0 1 2 2v3.34l1 1L23 7v10" />
        <line x1="1" y1="1" x2="23" y2="23" />
      </>
    ) : (
      <>
        <polygon points="23 7 16 12 23 17 23 7" />
        <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
      </>
    )}
  </svg>
)

const MicIcon: React.FC<{ muted?: boolean }> = ({ muted = false }) => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {muted ? (
      <>
        <line x1="1" y1="1" x2="23" y2="23" />
        <path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6" />
        <path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2a7 7 0 0 1-.11 1.23" />
        <line x1="12" y1="19" x2="12" y2="23" />
        <line x1="8" y1="23" x2="16" y2="23" />
      </>
    ) : (
      <>
        <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
        <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
        <line x1="12" y1="19" x2="12" y2="23" />
        <line x1="8" y1="23" x2="16" y2="23" />
      </>
    )}
  </svg>
)

const HangupIcon: React.FC = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
    <path d="M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.29 13.08a.956.956 0 0 1-.29-.7c0-.28.11-.53.29-.71C3.34 8.78 7.46 7 12 7s8.66 1.78 11.71 4.67c.18.18.29.43.29.71 0 .28-.11.53-.29.71l-2.48 2.48c-.18.18-.43.29-.71.29-.27 0-.52-.11-.7-.28a11.27 11.27 0 0 0-2.67-1.85.996.996 0 0 1-.56-.9v-3.1C15.15 9.25 13.6 9 12 9z" />
  </svg>
)

const ExpandIcon: React.FC = () => (
  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="15 3 21 3 21 9" />
    <polyline points="9 21 3 21 3 15" />
    <line x1="21" y1="3" x2="14" y2="10" />
    <line x1="3" y1="21" x2="10" y2="14" />
  </svg>
)

const BackChevronIcon: React.FC = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="15 18 9 12 15 6" />
  </svg>
)

/**
 * Beta video panel:
 * - On laptop/desktop: draggable and resizable floating popup window.
 * - On mobile: borderless WhatsApp-style minimized PiP in the down-right corner
 *   with a fullscreen WhatsApp call view on expand.
 */
export const VideoCallPanel: React.FC<VideoCallPanelProps> = ({
  isOpen,
  onClose,
  members,
  myPlayerId,
  myDisplayName,
  isMuted,
  onToggleMute,
  localStream,
  remoteStreams,
  cameraOn,
  cameraError,
  network,
  callPeer,
  onToggleCamera,
  canToggleCamera,
}) => {
  const isLaptop = useLaptopDevice()
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1024
  )
  const isMobileUI = !isLaptop || viewportWidth <= 600

  const [isMinimized, setIsMinimized] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const panelRef = useRef<HTMLDivElement | null>(null)

  // Laptop-only resizable dimensions (null uses the default CSS width/auto height).
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)
  const [isResizing, setIsResizing] = useState(false)

  // The CSS fullscreen class is the source of truth (it works on phones where
  // the Fullscreen API is unavailable); native fullscreen is a best-effort
  // enhancement layered on top.
  const toggleFullscreen = () => {
    const next = !isFullscreen
    setIsFullscreen(next)
    if (next) {
      panelRef.current?.requestFullscreen?.().catch(() => {})
    } else if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {})
    }
  }

  useEffect(() => {
    const onFullscreenChange = () => {
      // Only react to our own exit; entering is already handled by the class.
      if (!document.fullscreenElement) setIsFullscreen(false)
    }
    document.addEventListener('fullscreenchange', onFullscreenChange)
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange)
  }, [])

  useEffect(() => {
    if (!isFullscreen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsFullscreen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isFullscreen])

  // Free-floating PiP placement. Until the user drags or resizes, the panel sits
  // at its CSS default spot (bottom-right); dragging/resizing pins left/top.
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)
  const dragRef = useRef<{ pointerId: number; offX: number; offY: number } | null>(null)
  const resizeRef = useRef<{
    pointerId: number
    dir: ResizeDir
    startX: number
    startY: number
    startLeft: number
    startTop: number
    startW: number
    startH: number
  } | null>(null)

  const clampToViewport = (x: number, y: number, wOverride?: number, hOverride?: number) => {
    const el = panelRef.current
    const w = wOverride ?? el?.offsetWidth ?? 300
    const h = hOverride ?? el?.offsetHeight ?? 200
    const maxX = Math.max(VIEWPORT_MARGIN, window.innerWidth - w - VIEWPORT_MARGIN)
    const maxY = Math.max(VIEWPORT_MARGIN, window.innerHeight - h - VIEWPORT_MARGIN)
    return {
      x: Math.min(Math.max(VIEWPORT_MARGIN, x), maxX),
      y: Math.min(Math.max(VIEWPORT_MARGIN, y), maxY),
    }
  }

  const onDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isFullscreen || resizeRef.current) return
    // Interactive buttons and resize handles must not start a drag.
    const target = e.target as HTMLElement
    if (target.closest('button') || target.closest('[data-resize-handle]')) return
    const el = panelRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    dragRef.current = {
      pointerId: e.pointerId,
      offX: e.clientX - rect.left,
      offY: e.clientY - rect.top,
    }
    setPos(clampToViewport(rect.left, rect.top))
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // Pointer capture unsupported — move events still drive the drag.
    }
  }

  const onDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    setPos(clampToViewport(e.clientX - drag.offX, e.clientY - drag.offY))
  }

  const onDragEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    dragRef.current = null
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {
      // Already released.
    }
  }

  const onResizeStart = (dir: ResizeDir, e: React.PointerEvent<HTMLDivElement>) => {
    if (isMobileUI || isMinimized || isFullscreen) return
    e.stopPropagation()
    e.preventDefault()
    const el = panelRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    resizeRef.current = {
      pointerId: e.pointerId,
      dir,
      startX: e.clientX,
      startY: e.clientY,
      startLeft: rect.left,
      startTop: rect.top,
      startW: rect.width,
      startH: rect.height,
    }
    setIsResizing(true)
    setPos({ x: rect.left, y: rect.top })
    setSize({ width: rect.width, height: rect.height })
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // Pointer capture unsupported.
    }
  }

  const onResizeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rs = resizeRef.current
    if (!rs || rs.pointerId !== e.pointerId) return
    const dx = e.clientX - rs.startX
    const dy = e.clientY - rs.startY
    const vw = window.innerWidth
    const vh = window.innerHeight

    let nextLeft = rs.startLeft
    let nextTop = rs.startTop
    let nextW = rs.startW
    let nextH = rs.startH

    if (rs.dir.includes('e')) {
      const maxW = Math.max(MIN_PANEL_WIDTH, vw - VIEWPORT_MARGIN - rs.startLeft)
      nextW = Math.min(Math.max(MIN_PANEL_WIDTH, rs.startW + dx), maxW)
    } else if (rs.dir.includes('w')) {
      const rightEdge = rs.startLeft + rs.startW
      const maxW = Math.max(MIN_PANEL_WIDTH, rightEdge - VIEWPORT_MARGIN)
      nextW = Math.min(Math.max(MIN_PANEL_WIDTH, rs.startW - dx), maxW)
      nextLeft = rightEdge - nextW
    }

    if (rs.dir.includes('s')) {
      const maxH = Math.max(MIN_PANEL_HEIGHT, vh - VIEWPORT_MARGIN - rs.startTop)
      nextH = Math.min(Math.max(MIN_PANEL_HEIGHT, rs.startH + dy), maxH)
    } else if (rs.dir.includes('n')) {
      const bottomEdge = rs.startTop + rs.startH
      const maxH = Math.max(MIN_PANEL_HEIGHT, bottomEdge - VIEWPORT_MARGIN)
      nextH = Math.min(Math.max(MIN_PANEL_HEIGHT, rs.startH - dy), maxH)
      nextTop = bottomEdge - nextH
    }

    setPos({ x: nextLeft, y: nextTop })
    setSize({ width: Math.round(nextW), height: Math.round(nextH) })
  }

  const onResizeEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const rs = resizeRef.current
    if (!rs || rs.pointerId !== e.pointerId) return
    resizeRef.current = null
    setIsResizing(false)
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {
      // Already released.
    }
  }

  // Keep viewport width & clamped size/position in sync across window resizes.
  useEffect(() => {
    const reclamp = () => {
      setViewportWidth(window.innerWidth)
      const maxW = Math.max(MIN_PANEL_WIDTH, window.innerWidth - VIEWPORT_MARGIN * 2)
      const maxH = Math.max(MIN_PANEL_HEIGHT, window.innerHeight - VIEWPORT_MARGIN * 2)
      setSize((s) => {
        if (!s) return s
        const clampedW = Math.min(s.width, maxW)
        const clampedH = Math.min(s.height, maxH)
        setPos((p) => (p ? clampToViewport(p.x, p.y, clampedW, clampedH) : p))
        return clampedW !== s.width || clampedH !== s.height
          ? { width: clampedW, height: clampedH }
          : s
      })
      setPos((p) => (p ? clampToViewport(p.x, p.y) : p))
    }
    window.addEventListener('resize', reclamp)
    window.addEventListener('orientationchange', reclamp)
    const t = window.setTimeout(reclamp, 0)
    return () => {
      window.removeEventListener('resize', reclamp)
      window.removeEventListener('orientationchange', reclamp)
      window.clearTimeout(t)
    }
  }, [isMinimized, isFullscreen, isMobileUI])

  if (!isOpen) return null

  const inCall = Boolean(callPeer)
  const peerMembers = inCall
    ? members.filter((m) => m.player.id === callPeer?.peerId)
    : members.filter((m) => m.player.id !== myPlayerId)
  const callConnected = callPeer?.state === 'active'
  const liveRemoteMembers = peerMembers.filter((m) => Boolean(remoteStreams[m.player.id]))

  // -------------------------------------------------------------------
  // Mobile UI: WhatsApp-style minimized PiP in down-right corner + full call
  // -------------------------------------------------------------------
  if (isMobileUI) {
    const mobileStyle: React.CSSProperties | undefined =
      pos && !isFullscreen ? { left: pos.x, top: pos.y, right: 'auto', bottom: 'auto' } : undefined

    const primaryRemote = liveRemoteMembers[0] || (inCall ? peerMembers[0] : null)
    const hasLiveRemote = liveRemoteMembers.length > 0
    const showLocalAsStage = !hasLiveRemote && !inCall && Boolean(localStream && cameraOn)
    const showSelfPip = Boolean(localStream && cameraOn) && !showLocalAsStage
    const mobileTitle = inCall
      ? callPeer?.peerName || 'Video call'
      : hasLiveRemote
        ? liveRemoteMembers.length > 1
          ? `${liveRemoteMembers[0].player.display_name} +${liveRemoteMembers.length - 1}`
          : liveRemoteMembers[0].player.display_name
        : myDisplayName

    return (
      <div
        ref={panelRef}
        style={mobileStyle}
        className={`${styles.mobilePanel} ${isFullscreen ? styles.mobileFullscreen : styles.mobilePip}`}
        role="region"
        aria-label={inCall ? 'Private video call' : 'Video call'}
        onPointerDown={isFullscreen ? undefined : onDragStart}
        onPointerMove={isFullscreen ? undefined : onDragMove}
        onPointerUp={isFullscreen ? undefined : onDragEnd}
        onPointerCancel={isFullscreen ? undefined : onDragEnd}
      >
        {/* Main borderless video stage */}
        <div className={styles.mobileStage}>
          {hasLiveRemote ? (
            liveRemoteMembers.length === 1 ? (
              <StreamVideo stream={remoteStreams[liveRemoteMembers[0].player.id]} />
            ) : (
              <div className={styles.mobileMultiGrid}>
                {liveRemoteMembers.map((m) => (
                  <div key={m.player.id} className={styles.mobileMultiCell}>
                    <StreamVideo stream={remoteStreams[m.player.id]} />
                    <span className={styles.mobileCellName}>{m.player.display_name}</span>
                  </div>
                ))}
              </div>
            )
          ) : showLocalAsStage ? (
            <StreamVideo stream={localStream} mirrored />
          ) : (
            <div className={styles.mobileAvatarStage}>
              <div
                className={styles.mobileAvatarCircle}
                style={{
                  background:
                    primaryRemote?.team === 'B' ? 'var(--color-team-b)' : 'var(--color-team-a)',
                }}
              >
                {(primaryRemote?.player.display_name || myDisplayName).charAt(0).toUpperCase()}
              </div>
              <span className={styles.mobileAvatarStatus}>
                {inCall && !callConnected ? 'Calling…' : 'Camera off'}
              </span>
            </div>
          )}
        </div>

        {/* WhatsApp-style self-camera PiP inset */}
        {showSelfPip && (
          <div className={styles.mobileSelfPip}>
            <StreamVideo stream={localStream} mirrored />
          </div>
        )}

        {/* Top translucent overlay (expand / minimize-to-corner + caller name) */}
        <div className={styles.mobileTopOverlay}>
          <button
            type="button"
            className={styles.mobileTopBtn}
            onClick={toggleFullscreen}
            title={isFullscreen ? 'Minimize to corner' : 'Expand video'}
            aria-label={isFullscreen ? 'Minimize to corner' : 'Expand video'}
          >
            {isFullscreen ? <BackChevronIcon /> : <ExpandIcon />}
          </button>
          <span className={styles.mobileNamePill}>
            <span className={styles.liveDot} />
            <span className={styles.mobileNameText}>{mobileTitle}</span>
          </span>
        </div>

        {cameraError && (
          <div className={styles.mobileErrorPill} role="alert">
            {cameraError}
          </div>
        )}

        {/* Bottom translucent WhatsApp circular controls */}
        <div className={styles.mobileBottomOverlay}>
          <button
            type="button"
            className={`${styles.mobileRoundBtn} ${!cameraOn ? styles.mobileRoundBtnOff : ''}`}
            onClick={onToggleCamera}
            disabled={!canToggleCamera}
            title={cameraOn ? 'Turn camera off' : 'Turn camera on'}
            aria-label={cameraOn ? 'Turn camera off' : 'Turn camera on'}
          >
            <CameraIcon off={!cameraOn} />
          </button>

          <button
            type="button"
            className={`${styles.mobileRoundBtn} ${styles.mobileHangupBtn}`}
            onClick={onClose}
            title={inCall ? 'End video call' : cameraOn ? 'Stop camera' : 'Close video'}
            aria-label={inCall ? 'End video call' : cameraOn ? 'Stop camera' : 'Close video'}
          >
            <HangupIcon />
          </button>

          <button
            type="button"
            className={`${styles.mobileRoundBtn} ${isMuted ? styles.mobileRoundBtnMuted : ''}`}
            onClick={onToggleMute}
            title={isMuted ? 'Unmute microphone' : 'Mute microphone'}
            aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
          >
            <MicIcon muted={isMuted} />
          </button>
        </div>
      </div>
    )
  }

  // -------------------------------------------------------------------
  // Laptop / Desktop UI: Draggable + Resizable Floating Popup
  // -------------------------------------------------------------------
  const hasCustomSize = Boolean(size && !isMinimized && !isFullscreen)
  const panelStyle: React.CSSProperties | undefined = isFullscreen
    ? undefined
    : {
        ...(pos ? { left: pos.x, top: pos.y, right: 'auto', bottom: 'auto' } : {}),
        ...(hasCustomSize && size ? { width: size.width, height: size.height } : {}),
      }

  // In broadcast mode, when someone turns on video, spotlight live cameras
  // (plus own camera if enabled) so off-camera teammates don't shrink live feeds.
  const showAllPlaceholders = inCall || (liveRemoteMembers.length === 0 && !cameraOn)
  const visibleRemoteMembers = showAllPlaceholders ? peerMembers : liveRemoteMembers
  const showLocalTile = inCall || cameraOn || liveRemoteMembers.length === 0

  const resizeHandles: ResizeDir[] = ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se']

  return (
    <div
      ref={panelRef}
      style={panelStyle}
      className={`${styles.videoPanel} ${isMinimized ? styles.minimized : ''} ${
        isFullscreen ? styles.fullscreen : ''
      } ${hasCustomSize ? styles.resized : ''} ${isResizing ? styles.resizing : ''}`}
      role="region"
      aria-label={inCall ? 'Private video call' : 'Camera broadcast'}
    >
      {!isMinimized && !isFullscreen &&
        resizeHandles.map((dir) => (
          <div
            key={dir}
            data-resize-handle={dir}
            className={`${styles.resizeHandle} ${styles[`resize_${dir}`]}`}
            onPointerDown={(e) => onResizeStart(dir, e)}
            onPointerMove={onResizeMove}
            onPointerUp={onResizeEnd}
            onPointerCancel={onResizeEnd}
            onDoubleClick={() => setSize(null)}
            title="Drag to resize (double-click to reset)"
          />
        ))}

      <div
        className={`${styles.header} ${isFullscreen ? '' : styles.draggableHeader}`}
        onPointerDown={onDragStart}
        onPointerMove={onDragMove}
        onPointerUp={onDragEnd}
        onPointerCancel={onDragEnd}
      >
        <div className={styles.headerTitle}>
          {!isFullscreen && (
            <span className={styles.grip} aria-hidden="true" title="Drag to move">
              ⠿
            </span>
          )}
          <span className={styles.liveDot} />
          <span className={styles.headerText}>
            {inCall
              ? callConnected
                ? `📹 ${callPeer?.peerName || 'Video call'}`
                : `⏳ Calling ${callPeer?.peerName || '…'}`
              : `📷 Video${
                  Object.keys(remoteStreams).length ? ` (${Object.keys(remoteStreams).length} live)` : ''
                }`}
          </span>
          {network.latency !== null && (
            <span className={styles.networkTag}>{network.latency} ms</span>
          )}
        </div>
        <div className={styles.headerActions}>
          <button
            type="button"
            className={styles.iconBtn}
            onClick={() => setIsMinimized((prev) => !prev)}
            title={isMinimized ? 'Expand' : 'Minimize'}
            aria-label={isMinimized ? 'Expand' : 'Minimize'}
          >
            {isMinimized ? '🗖' : '🗕'}
          </button>
          <button
            type="button"
            className={styles.iconBtn}
            onClick={toggleFullscreen}
            title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
          >
            ⛶
          </button>
          <button
            type="button"
            className={`${styles.iconBtn} ${styles.closeBtn}`}
            onClick={onClose}
            title={inCall ? 'Leave video call' : cameraOn ? 'Stop camera' : 'Hide video'}
            aria-label={inCall ? 'Leave video call' : cameraOn ? 'Stop camera' : 'Hide video'}
          >
            ✕
          </button>
        </div>
      </div>

      {!isMinimized && (
        <>
          {cameraError && (
            <div className={styles.errorBanner}>
              <span>⚠️ {cameraError}</span>
            </div>
          )}

          <div className={styles.networkHint}>
            <span>💡 Better network — better quality. Drag edges or corners to resize.</span>
          </div>

          <div className={styles.videoGrid}>
            {visibleRemoteMembers.map((m) => {
              const stream = remoteStreams[m.player.id] || null
              return (
                <div key={m.player.id} className={styles.videoTile}>
                  {stream ? (
                    <StreamVideo stream={stream} />
                  ) : (
                    <div className={styles.avatarPlaceholder}>
                      <div
                        className={styles.avatarCircle}
                        style={{
                          background:
                            m.team === 'A' ? 'var(--color-team-a)' : 'var(--color-team-b)',
                        }}
                      >
                        {m.player.display_name.charAt(0).toUpperCase()}
                      </div>
                      <span className={styles.waitingNotice}>
                        {inCall && !callConnected
                          ? 'Connecting…'
                          : m.player.connection_state === 'CONNECTED'
                            ? 'Camera off'
                            : 'Offline'}
                      </span>
                    </div>
                  )}
                  <div className={styles.tileFooter}>
                    <span className={styles.playerName}>
                      {m.player.display_name} {m.is_captain ? '(C)' : ''}
                    </span>
                    <span
                      className={styles.connIndicator}
                      data-status={m.player.connection_state}
                    />
                  </div>
                </div>
              )
            })}

            {showLocalTile && (
              <div className={styles.videoTile}>
                {localStream && cameraOn ? (
                  <StreamVideo stream={localStream} mirrored />
                ) : (
                  <div className={styles.avatarPlaceholder}>
                    <div className={styles.avatarCircle}>
                      {myDisplayName.charAt(0).toUpperCase()}
                    </div>
                    <span className={styles.camOffNotice}>
                      {inCall && callConnected ? 'Sending audio only' : 'Camera off'}
                    </span>
                  </div>
                )}
                <div className={styles.tileFooter}>
                  <span className={styles.playerName}>{myDisplayName} (You)</span>
                  <span className={styles.statusIcons}>
                    {isMuted ? '🔇' : '🎙️'}
                    {localStream && cameraOn ? '📹' : '🚫'}
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className={styles.controlsBar}>
            <button
              type="button"
              className={`${styles.ctrlBtn} ${cameraOn ? styles.activeCtrl : ''}`}
              onClick={onToggleCamera}
              disabled={!canToggleCamera}
              title={
                cameraOn
                  ? 'Stop sending video (audio stays live)'
                  : 'Turn on your camera'
              }
            >
              {cameraOn ? '📹 Camera On' : '📷 Camera Off'}
            </button>

            <button
              type="button"
              className={`${styles.ctrlBtn} ${!isMuted ? styles.activeCtrl : styles.mutedCtrl}`}
              onClick={onToggleMute}
              title={isMuted ? 'Unmute microphone' : 'Mute microphone'}
            >
              {isMuted ? '🔇 Unmute' : '🎙️ Mute'}
            </button>

            <button
              type="button"
              className={`${styles.ctrlBtn} ${styles.endBtn}`}
              onClick={onClose}
              title={inCall ? 'End video call' : cameraOn ? 'Stop camera' : 'Close video panel'}
            >
              {inCall ? '🔴 End Call' : cameraOn ? '⏹ Stop Video' : '✕ Close'}
            </button>
          </div>
        </>
      )}
    </div>
  )
}
