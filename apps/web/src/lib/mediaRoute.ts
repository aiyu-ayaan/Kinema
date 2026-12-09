import { useSyncExternalStore } from 'react'
import { api, session } from './api'
import { storageKeys } from './flavor'

/**
 * Where posters, frames, subtitles and video come from. '' is the page's own origin (the public URL through a
 * tunnel, or the LAN address itself). At home, with `[network] lan_url` set on the server, it is that trusted
 * LAN name instead: the page stays where it is and only media skips the trip out to the internet and back.
 *
 * Self-managing: checked at start, when the network changes, when the tab comes back and every 5 minutes; any
 * media load that fails on the LAN name drops back to '' at once (left home, Wi-Fi changed) and checks again.
 */
function stored(): string {
  try {
    return sessionStorage.getItem(storageKeys.mediaRoute) ?? ''
  } catch {
    return ''
  }
}

// The last route that worked in this tab: a reload plays from the LAN name at once instead of waiting for the
// check, and a stale one (left home meanwhile) is dropped by the first failed load's probe.
let base = stored()
const listeners = new Set<() => void>()
let checking: Promise<void> | null = null
let lastCheck = 0

const MIN_GAP_MS = 15_000
const RECHECK_MS = 5 * 60_000
const PROBE_MS = 2_000

function set(next: string) {
  if (next === base) return
  base = next
  try {
    sessionStorage.setItem(storageKeys.mediaRoute, next)
  } catch {
    /* private mode: the route is checked again on the next load */
  }
  listeners.forEach((l) => l())
}

/** `/api/...` on the current media route; on the LAN name it carries the session token (no cookie there). */
export function mediaUrl(path: string): string {
  if (!base) return path
  const token = session.token
  if (!token) return path
  return `${base}${path}${path.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`
}

let health: Promise<boolean> | null = null

/**
 * A media load on the LAN name failed: a missing poster (404) or the LAN name gone (left home). One quick probe
 * tells them apart; only a dead LAN name moves the route back to the page's origin (and subscribers re-render
 * with new URLs). Resolves true when the route was dropped, so the caller loads the same thing again.
 */
export function mediaFailed(url: string | null | undefined): Promise<boolean> {
  if (!base || !url?.startsWith(base)) return Promise.resolve(false)
  if (!health) {
    const lan = base
    health = fetch(`${lan}/api/server/info`, { signal: AbortSignal.timeout(PROBE_MS) })
      .then((r) => r.ok)
      .catch(() => false)
      .then((ok) => {
        if (ok || base !== lan) return false
        set('')
        window.setTimeout(() => void recheck(true), MIN_GAP_MS)
        return true
      })
      .finally(() => {
        health = null
      })
  }
  return health
}

/** Re-renders the caller when the route changes, so new loads use it. */
export function useMediaRoute(): string {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => base,
  )
}

async function sameServer(lan: string): Promise<boolean> {
  try {
    const [own, there] = await Promise.all([
      fetch('/api/server/info').then((r) => r.json()),
      fetch(`${lan}/api/server/info`, { signal: AbortSignal.timeout(PROBE_MS) }).then((r) => r.json()),
    ])
    return own.name === there.name && own.version === there.version && own.tls_fingerprint === there.tls_fingerprint
  } catch {
    return false
  }
}

/** Asks the server whether this browser is at home, and if so whether the LAN name answers from here. */
export function recheck(force = false): Promise<void> {
  if (checking) return checking
  if (!force && Date.now() - lastCheck < MIN_GAP_MS) return Promise.resolve()
  lastCheck = Date.now()
  checking = (async () => {
    try {
      const { lan_url } = await api.localAddress()
      set(lan_url && (await sameServer(lan_url)) ? lan_url : '')
    } catch {
      set('')
    } finally {
      checking = null
    }
  })()
  return checking
}

let started = false

/** Once, after sign-in. The desktop app finds the home address itself and loads the whole page from it. */
export function startMediaRoute() {
  if (started || window.kinema || window.desktop) return
  started = true
  void recheck(true)
  window.addEventListener('online', () => void recheck())
  ;(navigator as Navigator & { connection?: EventTarget }).connection?.addEventListener('change', () => void recheck())
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void recheck()
  })
  window.setInterval(() => void recheck(), RECHECK_MS)
}
