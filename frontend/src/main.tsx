import React from 'react'
import ReactDOM from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import App from './App'
import './styles/globals.css'
import { initSessionCleaner } from './utils/sessionCleaner'

// Enforce 1-hour session TTL & clean residual activity on load
initSessionCleaner()

// Register PWA service worker for installable mobile web-app support
registerSW({ immediate: true })

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
