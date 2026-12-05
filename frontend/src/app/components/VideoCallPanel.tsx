import React, { useEffect, useRef, useState } from 'react'
import type { VideoCallSession } from '../../services/types'
import styles from './VideoCallPanel.module.css'

interface PanelMember {
  player: { id: string; display_name: string; connection_state?: string }
  team?: 'A' | 'B' | string | null
  is_captain?: boolean
}

interface VideoCallPanelProps {
  isOpen: boolean
  /** Ends a private call, or stops the camera in broadcast mode. */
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

/**
 * Beta video panel: shows the live local camera plus incoming peer video.
 * Media is owned by VoiceChat (one camera, one WebRTC mesh); this panel only
 * renders and exposes the camera/mic/call controls.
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
  const [isMinimized, setIsMinimized] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const panelRef = useRef<HTMLDivElement | null>(null)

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

  // Free-floating PiP placement. Until the user drags, the panel sits at its
  // CSS default spot (bottom-right); dragging pins it with left/top.
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)
  const dragRef = useRef<{ pointerId: number; offX: number; offY: number } | null>(null)

  const clampToViewport = (x: number, y: number) => {
    const el = panelRef.current
    const w = el?.offsetWidth ?? 300
    const h = el?.offsetHeight ?? 200
    const margin = 8
    const maxX = Math.max(margin, window.innerWidth - w - margin)
    const maxY = Math.max(margin, window.innerHeight - h - margin)
    return {
      x: Math.min(Math.max(margin, x), maxX),
      y: Math.min(Math.max(margin, y), maxY),
    }
  }

  const onDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isFullscreen) return
    // Header buttons must stay clickable, not start a drag.
    if ((e.target as HTMLElement).closest('button')) return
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

  // Keep the panel on-screen when the viewport or the panel's own size changes
  // (minimize/expand, fullscreen exit, device rotation).
  useEffect(() => {
    const reclamp = () => setPos((p) => (p ? clampToViewport(p.x, p.y) : p))
    window.addEventListener('resize', reclamp)
    window.addEventListener('orientationchange', reclamp)
    const t = window.setTimeout(reclamp, 0)
    return () => {
      window.removeEventListener('resize', reclamp)
      window.removeEventListener('orientationchange', reclamp)
      window.clearTimeout(t)
    }
  }, [isMinimized, isFullscreen])

  if (!isOpen) return null

  const inCall = Boolean(callPeer)
  const peerMembers = inCall
    ? members.filter((m) => m.player.id === callPeer?.peerId)
    : members.filter((m) => m.player.id !== myPlayerId)
  const callConnected = callPeer?.state === 'active'
  const panelStyle: React.CSSProperties | undefined =
    pos && !isFullscreen ? { left: pos.x, top: pos.y, right: 'auto', bottom: 'auto' } : undefined

  return (
    <div
      ref={panelRef}
      style={panelStyle}
      className={`${styles.videoPanel} ${isMinimized ? styles.minimized : ''} ${
        isFullscreen ? styles.fullscreen : ''
      }`}
      role="region"
      aria-label={inCall ? 'Private video call' : 'Camera broadcast'}
    >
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
              : `📷 Camera broadcast${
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
            title={inCall ? 'Leave video call' : 'Stop camera'}
            aria-label={inCall ? 'Leave video call' : 'Stop camera'}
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
            <span>💡 Better network — better quality. Visible to everyone in the room.</span>
          </div>

          <div className={styles.videoGrid}>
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

            {peerMembers.map((m) => {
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
                  : 'Resume camera'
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
              title={inCall ? 'End video call' : 'Stop camera'}
            >
              {inCall ? '🔴 End Call' : '⏹ Stop Video'}
            </button>
          </div>
        </>
      )}
    </div>
  )
}
