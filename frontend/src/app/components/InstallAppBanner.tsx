import { useEffect, useState } from 'react'
import { DownloadIcon, SmartphoneIcon, XIcon } from './Icons'
import styles from './InstallAppBanner.module.css'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

const DISMISS_KEY = 'hcl_pwa_install_dismissed'

function isStandalone(): boolean {
  if (typeof window === 'undefined') return false
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    Boolean((window.navigator as unknown as { standalone?: boolean }).standalone)
  )
}

function isIosSafari(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent
  const isIos = /iphone|ipad|ipod/i.test(ua)
  const isWebkit = /webkit/i.test(ua) && !/crios|fxios|edgios/i.test(ua)
  return isIos && isWebkit
}

export function InstallAppBanner() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [iosGuide, setIosGuide] = useState(false)
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) === '1'
    } catch {
      return false
    }
  })
  const [installed, setInstalled] = useState(() => isStandalone())

  useEffect(() => {
    if (installed) return

    if (isIosSafari()) {
      setIosGuide(true)
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault()
      setDeferredPrompt(e as BeforeInstallPromptEvent)
    }

    const onAppInstalled = () => {
      setInstalled(true)
      setDeferredPrompt(null)
    }

    window.addEventListener('beforeinstallprompt', onBeforeInstall)
    window.addEventListener('appinstalled', onAppInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall)
      window.removeEventListener('appinstalled', onAppInstalled)
    }
  }, [installed])

  if (installed || dismissed || (!deferredPrompt && !iosGuide)) {
    return null
  }

  async function handleInstall() {
    if (!deferredPrompt) return
    try {
      await deferredPrompt.prompt()
      const choice = await deferredPrompt.userChoice
      if (choice.outcome === 'accepted') {
        setInstalled(true)
      }
      setDeferredPrompt(null)
    } catch {
      // Ignore user cancellation
    }
  }

  function handleDismiss() {
    setDismissed(true)
    try {
      localStorage.setItem(DISMISS_KEY, '1')
    } catch {}
  }

  return (
    <div className={styles.banner} role="region" aria-label="Install FoldCricket mobile app">
      <div className={styles.iconWrap}>
        <SmartphoneIcon size={18} />
      </div>
      <div className={styles.copy}>
        <strong>Play FoldCricket as a Mobile App</strong>
        {deferredPrompt ? (
          <span>Install on your home screen for full-screen matches and one-tap access.</span>
        ) : (
          <span>
            Tap <strong>Share</strong> then <strong>Add to Home Screen</strong> to install on your phone.
          </span>
        )}
      </div>
      {deferredPrompt && (
        <button type="button" className={styles.installBtn} onClick={handleInstall}>
          <DownloadIcon size={14} />
          <span>Install</span>
        </button>
      )}
      <button
        type="button"
        className={styles.closeBtn}
        onClick={handleDismiss}
        aria-label="Dismiss install prompt"
      >
        <XIcon size={14} />
      </button>
    </div>
  )
}
