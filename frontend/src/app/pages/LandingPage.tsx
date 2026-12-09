/**
 * Landing Page – brand intro, create/join room form.
 */

import { useState, useEffect } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { connectSocket, getActiveRoom, getStoredSessionToken, saveActiveRoom } from '../../services/socket'
import { ThemeToggle } from '../../context/ThemeContext'
import { useAuth } from '../../context/AuthContext'
import { logClientSession } from '../../services/telemetry'
import { sound } from '../../services/sound'
import { startInstantMatch } from '../../services/instantMatch'
import { getAccountToken } from '../../services/accounts'
import { Footer } from '../components/Footer'
import { NetworkIndicator } from '../components/NetworkIndicator'
import { AccountMenu } from '../components/AccountMenu'
import { InstallAppBanner } from '../components/InstallAppBanner'
import {
  CoinIcon,
  CricketBatIcon,
  EyeIcon,
  LinkIcon,
  MicIcon,
  PlayIcon,
  TargetIcon,
  UserIcon,
  UsersIcon,
  ZapIcon,
} from '../components/Icons'
import { useSocket } from '../../hooks/useSocket'
import { stopVoiceSession } from '../../services/voiceSession'
import styles from './LandingPage.module.css'

type Tab = 'create' | 'join'

const HIGHLIGHTS = [
  {
    icon: UsersIcon,
    title: 'Solo 1v1 & Team Squads',
    text: 'Play head-to-head duels or full multi-player team innings with captains.',
  },
  {
    icon: CricketBatIcon,
    title: '1–10 Overs & Super Overs',
    text: 'Configure overs and wickets on the fly, with automatic tied-match Super Overs.',
  },
  {
    icon: CoinIcon,
    title: 'Interactive 3D Coin Toss',
    text: 'Synced heads-or-tails toss ceremony before captains elect to bat or bowl.',
  },
  {
    icon: MicIcon,
    title: 'Live Voice, Video & Chat',
    text: 'Built-in WebRTC team voice, optional video call, and live lobby chat.',
  },
]

export default function LandingPage() {
  const navigate = useNavigate()
  const { code: routeCode } = useParams<{ code?: string }>()
  const [searchParams] = useSearchParams()
  const invitedCode = routeCode || searchParams.get('join') || searchParams.get('code')
  const { user } = useAuth()

  const { status, pingLatency } = useSocket()
  const [tab, setTab] = useState<Tab>(invitedCode ? 'join' : 'create')
  const [displayName, setDisplayName] = useState(() => {
    try {
      return localStorage.getItem('hcl_display_name') || ''
    } catch {
      return ''
    }
  })
  const [joinCode, setJoinCode] = useState(invitedCode ? invitedCode.toUpperCase() : '')
  const [mode, setMode] = useState<'SOLO' | 'TEAM'>('SOLO')
  const [overs, setOvers] = useState(2)
  const [wickets, setWickets] = useState(1)
  const [joinAsSpectator, setJoinAsSpectator] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [rejoinRoom, setRejoinRoom] = useState<{ roomId: string; joinCode: string } | null>(null)

  // Pre-fill join code if invited via link
  useEffect(() => {
    if (invitedCode) {
      setTab('join')
      setJoinCode(invitedCode.toUpperCase())
    }
  }, [invitedCode])

  // If the player already has an active room they never left, verify it with
  // the server: auto-return when re-opening that exact invite link, or offer a
  // one-tap Return to Room card on the home page.
  useEffect(() => {
    const active = getActiveRoom()
    const token = getStoredSessionToken()
    if (!active?.roomId || !token) return
    let cancelled = false
    const backendUrl = (import.meta.env.VITE_BACKEND_URL || '').trim().replace(/\/+$/, '')
    fetch(`${backendUrl}/api/rooms/${encodeURIComponent(active.roomId)}`)
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (cancelled || !data || data.status === 'MATCH_COMPLETE') return
        if (invitedCode && data.join_code && data.join_code.toUpperCase() === invitedCode.toUpperCase()) {
          navigate(`/room/${active.roomId}`, { replace: true })
          return
        }
        setRejoinRoom({ roomId: active.roomId, joinCode: data.join_code || active.joinCode })
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [invitedCode, navigate])

  // Signed-in players start with their profile name already filled in.
  useEffect(() => {
    if (user) {
      setDisplayName((current) => current || user.display_name)
    }
  }, [user])

  // Leaving the room routes always releases the microphone.
  useEffect(() => {
    stopVoiceSession()
  }, [])

  async function handleInstantMatch() {
    if (!user || loading) return
    setError('')
    setLoading(true)
    const mode = user.default_mode === 'TEAM' ? 'TEAM' : 'SOLO'
    const overs = Math.min(10, Math.max(1, user.default_overs ?? 2))
    const wickets = Math.min(mode === 'SOLO' ? 5 : 10, Math.max(1, user.default_wickets ?? 1))

    try {
      const { roomId } = await startInstantMatch({
        displayName: displayName.trim() || user.display_name,
        mode,
        overs,
        wickets,
      })
      saveActiveRoom(roomId)
      logClientSession('create_room', { mode, overs, wickets, instant: true })
      navigate(`/room/${roomId}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the match.')
      setLoading(false)
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')

    const name = displayName.trim()
    if (name.length < 1 || name.length > 24) {
      setError('Display name must be 1–24 characters.')
      return
    }

    setLoading(true)
    const sessionToken = getStoredSessionToken() || undefined
    const accountToken = getAccountToken() || undefined
    const socket = connectSocket(sessionToken)
    let settled = false
    const timeoutId = setTimeout(() => {
      if (settled) return
      settled = true
      socket.off('player:registered', onRegistered)
      socket.off('room:created', onCreated)
      socket.off('room:joined', onJoined)
      setLoading(false)
      setError('Connection timed out. Please check your internet and try again.')
    }, 15000)

    const onCreated = (roomData: { success: boolean; room_id?: string; join_code?: string; error?: string }) => {
      if (settled) return
      settled = true
      clearTimeout(timeoutId)
      setLoading(false)
      if (!roomData.success || !roomData.room_id) {
        setError(roomData.error || 'Failed to create room')
        return
      }
      saveActiveRoom(roomData.room_id, roomData.join_code)
      navigate(`/room/${roomData.room_id}`)
    }

    const onJoined = (roomData: { success: boolean; room_id?: string; join_code?: string; error?: string }) => {
      if (settled) return
      settled = true
      clearTimeout(timeoutId)
      setLoading(false)
      if (!roomData.success || !roomData.room_id) {
        if (roomData.error === 'game_in_progress' && !joinAsSpectator) {
          setError('This match is already live. Tick “Join as spectator” to watch it.')
        } else if (roomData.error === 'room_full' && !joinAsSpectator) {
          setError('This room is full. Tick “Join as spectator” to watch instead.')
        } else {
          setError(roomData.error || 'Failed to join room')
        }
        return
      }
      saveActiveRoom(roomData.room_id, roomData.join_code || joinCode.trim().toUpperCase())
      navigate(`/room/${roomData.room_id}`)
    }

    const onRegistered = (data: { success: boolean; player_id: string; session_token: string; error?: string }) => {
      if (settled) return
      if (!data.success) {
        settled = true
        clearTimeout(timeoutId)
        setError(data.error || 'Registration failed')
        setLoading(false)
        return
      }
      localStorage.setItem('hcl_session', data.session_token)
      sessionStorage.setItem('hcl_session_token', data.session_token)
      localStorage.setItem('hcl_player_id', data.player_id)
      localStorage.setItem('hcl_display_name', name)

      if (tab === 'create') {
        socket.once('room:created', onCreated)
        logClientSession('create_room', { mode, overs, wickets, display_name: name })
        socket.emit('room:create', {
          mode,
          overs,
          wickets,
          session_token: data.session_token,
          ...(accountToken ? { account_token: accountToken } : {}),
        })
      } else {
        const code = joinCode.trim().toUpperCase()
        if (!code) {
          settled = true
          clearTimeout(timeoutId)
          setError('Enter a join code.')
          setLoading(false)
          return
        }
        socket.once('room:joined', onJoined)
        logClientSession('join_room', {
          join_code: code,
          display_name: name,
          as_spectator: joinAsSpectator,
        })
        socket.emit('room:join', {
          join_code: code,
          session_token: data.session_token,
          as_spectator: joinAsSpectator,
          ...(accountToken ? { account_token: accountToken } : {}),
        })
      }
    }

    socket.once('player:registered', onRegistered)

    // Register player
    socket.emit('player:register', {
      display_name: name,
      session_token: sessionToken,
      ...(accountToken ? { account_token: accountToken } : {}),
    })
  }

  return (
    <div className={styles.page}>
      {/* Sticky Top Header */}
      <header className={styles.topBar}>
        <div className={styles.topBarInner}>
          <div className={styles.brandLockup}>
            <img src="/logo.jpg" alt="FoldCricket Logo" className={styles.logoImg} />
            <div className={styles.brandText}>
              <span className={styles.logoText}>FoldCricket</span>
              <span className={styles.logoSub}>Matchday Arena</span>
            </div>
          </div>

          <div className={styles.topActions}>
            <NetworkIndicator status={status} latency={pingLatency} showReconnectingBanner={false} />
            <ThemeToggle />
            <AccountMenu />
          </div>
        </div>
      </header>

      {/* Main Split Showcase */}
      <main className={styles.main}>
        <div className={styles.shell}>
          {/* Left Editorial Pitch & Rules Showcase */}
          <section className={styles.showcase}>
            <div className={styles.eyebrowPill}>
              <span className={styles.liveDot} />
              <span>Real-time multiplayer · Server-authoritative</span>
            </div>

            <h1 className={styles.heroTitle}>
              Vintage school hand cricket,{' '}
              <span className={styles.heroAccent}>rebuilt for live rivalry.</span>
            </h1>

            <p className={styles.tagline}>
              Pick your vintage school memories here. Challenge friends in synchronized 1v1 duels or
              full squad innings with live ball-by-ball scorecards, 3D coin tosses, and team voice chat.
            </p>

            <div className={styles.featureGrid}>
              {HIGHLIGHTS.map((item) => {
                const Icon = item.icon
                return (
                  <div key={item.title} className={styles.featureItem}>
                    <span className={styles.featureIcon}>
                      <Icon size={17} />
                    </span>
                    <div>
                      <strong>{item.title}</strong>
                      <p>{item.text}</p>
                    </div>
                  </div>
                )
              })}
            </div>

            <div className={styles.rulesCard}>
              <div className={styles.rulesHeader}>
                <span className={styles.rulesBadge}>Authentic Rules</span>
                <span className={styles.rulesNums}>Numbers 1 – 6</span>
              </div>
              <p className={styles.rulesText}>
                Both players pick a number from <strong>1 to 6</strong> each delivery. Same number
                equals a <strong>WICKET</strong>; different numbers score the batter&apos;s pick.
              </p>
            </div>
          </section>

          {/* Right Match Studio Card */}
          <section className={styles.studioCol}>
            <div className={styles.card}>
              {user && (
                <div className={styles.instant}>
                  <div className={styles.instantText}>
                    <span className={styles.instantTag}>
                      <ZapIcon size={12} /> Signed in as {user.display_name}
                    </span>
                    <strong>Instant Match</strong>
                    <p>
                      {user.default_mode === 'TEAM' ? 'Team' : 'Solo 1v1'} · {user.default_overs ?? 2}{' '}
                      {(user.default_overs ?? 2) === 1 ? 'over' : 'overs'} · {user.default_wickets ?? 1}{' '}
                      {(user.default_wickets ?? 1) === 1 ? 'wicket' : 'wickets'}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={handleInstantMatch}
                    disabled={loading}
                  >
                    {loading ? <span className={styles.spinner} /> : 'Start now'}
                  </button>
                </div>
              )}

              {rejoinRoom && !invitedCode && (
                <div className={styles.invitedBanner} style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>
                    Active room <strong>{rejoinRoom.joinCode || 'in progress'}</strong> is still open.
                  </span>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ padding: '6px 12px', fontSize: '0.8rem', flexShrink: 0 }}
                    onClick={() => navigate(`/room/${rejoinRoom.roomId}`)}
                  >
                    Return to Room
                  </button>
                </div>
              )}

              {invitedCode && (
                <div className={styles.invitedBanner}>
                  <LinkIcon size={16} className={styles.invitedIcon} />
                  <span>
                    Invited to room <strong>{invitedCode.toUpperCase()}</strong>. Enter your name to play,
                    or join as a spectator to watch and chat.
                  </span>
                </div>
              )}

              <div className={styles.tabsWrap}>
                <div className={styles.tabs} role="tablist">
                  <button
                    className={`${styles.tab} ${tab === 'create' ? styles.tabActive : ''}`}
                    onClick={() => { sound.playClick(); setTab('create') }}
                    type="button"
                    role="tab"
                    aria-selected={tab === 'create'}
                  >
                    Create Room
                  </button>
                  <button
                    className={`${styles.tab} ${tab === 'join' ? styles.tabActive : ''}`}
                    onClick={() => { sound.playClick(); setTab('join') }}
                    type="button"
                    role="tab"
                    aria-selected={tab === 'join'}
                  >
                    Join Room
                  </button>
                </div>
              </div>

              <form onSubmit={handleSubmit} className={styles.form}>
                <div className={styles.field}>
                  <label className={styles.label} htmlFor="displayName">Your Name</label>
                  <input
                    id="displayName"
                    className="input"
                    type="text"
                    placeholder="Enter your player name"
                    value={displayName}
                    onChange={e => setDisplayName(e.target.value)}
                    maxLength={24}
                    autoComplete="nickname"
                    required
                  />
                </div>

                {tab === 'create' ? (
                  <>
                    <div className={styles.field}>
                      <label className={styles.label}>Game Mode</label>
                      <div className={styles.modeRow}>
                        {(['SOLO', 'TEAM'] as const).map(m => (
                          <button
                            key={m}
                            type="button"
                            className={`${styles.modeBtn} ${mode === m ? styles.modeBtnActive : ''}`}
                            onClick={() => {
                              sound.playClick()
                              setMode(m)
                              if (m === 'SOLO' && wickets > 5) setWickets(1)
                              if (m === 'TEAM' && wickets < 2) setWickets(5)
                            }}
                          >
                            <span className={styles.modeIcon}>
                              {m === 'SOLO' ? <UserIcon size={16} /> : <UsersIcon size={16} />}
                            </span>
                            <span className={styles.modeCopy}>
                              <strong>{m === 'SOLO' ? 'Solo 1v1' : 'Team Match'}</strong>
                              <small>{m === 'SOLO' ? 'Head-to-head' : 'Squads & captains'}</small>
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className={styles.field}>
                      <div className={styles.sliderHead}>
                        <label className={styles.label}>Match Overs</label>
                        <span className={`${styles.sliderValue} tabular`}>
                          {overs} {overs === 1 ? 'Over' : 'Overs'} · {overs * 6} Balls
                        </span>
                      </div>
                      <input
                        type="range"
                        min="1"
                        max="10"
                        step="1"
                        value={overs}
                        onChange={e => {
                          sound.playClick()
                          setOvers(Number(e.target.value))
                        }}
                        className={styles.rangeSlider}
                        aria-label="Match Overs Slider"
                      />
                      <div className={styles.quickChips}>
                        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(o => (
                          <button
                            key={o}
                            type="button"
                            className={`${styles.chipBtn} ${overs === o ? styles.chipBtnActive : ''}`}
                            onClick={() => {
                              sound.playClick()
                              setOvers(o)
                            }}
                          >
                            {o}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className={styles.field}>
                      <div className={styles.sliderHead}>
                        <label className={styles.label}>
                          Wickets Per Team{' '}
                          <small className={styles.labelHint}>
                            ({mode === 'SOLO' ? 'Max 5' : 'Max 10'})
                          </small>
                        </label>
                        <span className={`${styles.sliderValue} tabular`}>
                          {wickets} {wickets === 1 ? 'Wicket' : 'Wickets'}
                        </span>
                      </div>
                      <input
                        type="range"
                        min="1"
                        max={mode === 'SOLO' ? 5 : 10}
                        step="1"
                        value={wickets}
                        onChange={e => {
                          sound.playClick()
                          setWickets(Number(e.target.value))
                        }}
                        className={styles.rangeSlider}
                        aria-label="Wickets Per Team Slider"
                      />
                      <div className={styles.quickChips}>
                        {(mode === 'SOLO' ? [1, 2, 3, 4, 5] : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]).map(w => (
                          <button
                            key={w}
                            type="button"
                            className={`${styles.chipBtn} ${wickets === w ? styles.chipBtnActive : ''}`}
                            onClick={() => {
                              sound.playClick()
                              setWickets(w)
                            }}
                          >
                            {w}
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className={styles.field}>
                      <label className={styles.label} htmlFor="joinCode">Room Code</label>
                      <input
                        id="joinCode"
                        className={`input ${styles.codeInput}`}
                        type="text"
                        placeholder="ABC123"
                        value={joinCode}
                        onChange={e => setJoinCode(e.target.value.toUpperCase())}
                        maxLength={6}
                        autoComplete="off"
                      />
                    </div>
                    <label className={styles.spectatorToggle} htmlFor="joinAsSpectator">
                      <input
                        id="joinAsSpectator"
                        type="checkbox"
                        checked={joinAsSpectator}
                        onChange={e => setJoinAsSpectator(e.target.checked)}
                      />
                      <span className={styles.spectatorIcon}>
                        <EyeIcon size={16} />
                      </span>
                      <span className={styles.spectatorText}>
                        <strong>Join as spectator</strong>
                        <small>Watch the match live and chat with everyone at any time.</small>
                      </span>
                    </label>
                  </>
                )}

                {error && <p className={styles.error} role="alert">{error}</p>}

                <button
                  type="submit"
                  className={`btn btn-primary ${styles.submitBtn}`}
                  disabled={loading}
                >
                  {loading ? (
                    <span className={styles.spinner} />
                  ) : tab === 'create' ? (
                    <>
                      <PlayIcon size={15} />
                      <span>Create Room</span>
                    </>
                  ) : joinAsSpectator ? (
                    <>
                      <EyeIcon size={15} />
                      <span>Watch as Spectator</span>
                    </>
                  ) : (
                    <>
                      <TargetIcon size={15} />
                      <span>Join Room</span>
                    </>
                  )}
                </button>
              </form>
            </div>
            <InstallAppBanner />
          </section>
        </div>
      </main>

      <Footer />
    </div>
  )
}
