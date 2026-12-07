/**
 * Notifications — device side.
 *
 * Privacy model: the device computes the schedule locally and sends the push
 * server only opaque { timestamp, code } pairs — never cycle dates or moods. The
 * service worker (and the local fallback) turn a `code` into text using the static
 * templates below, so no health data ever leaves the phone.
 *
 * Without the Cloudflare Worker configured (PUSH_API empty), reminders still work
 * as a LOCAL fallback: when the app is opened, any due reminder is shown.
 */

export const VAPID_PUBLIC_KEY =
  'BBMcgitsg2wGUfmFfwIWQInRI_MVHPMEypVJBWb_adQVWZLWNpMEjb2E52W6Ivbjpnu7DKWSPTrZaQS4kEv-J20'

// Deployed Cloudflare Worker that delivers push with the app closed.
export const PUSH_API = 'https://ciclo-push.ciclo-1dcf1859.workers.dev'

const ICON = import.meta.env.BASE_URL + 'icon-192.png'
const APP_URL = import.meta.env.BASE_URL

export type ReminderCode =
  | 'period_tomorrow'
  | 'period_today'      // = menstrual phase starting
  | 'fase_folicular'
  | 'fertile_start'
  | 'ovulation'         // = ovulatory phase
  | 'mood_heads_up'     // = luteal phase starting (where PMS shows up)
  | 'log_daily'

export interface Reminder {
  at: string // ISO datetime
  code: ReminderCode
}

export interface ReminderText { title: string; body: string }

/**
 * The texts live in public/ciclo-text.js, loaded by index.html AND imported into
 * the service worker. One file, so what she reads with the app closed is exactly
 * what the app would have said with it open — they used to be two copies that
 * could drift apart silently.
 */
const FALLBACK: ReminderText = { title: 'Ciclo 💜', body: 'Toque para ver seu ciclo hoje.' }

export function reminderText(code: ReminderCode | 'teste'): ReminderText {
  const table = (globalThis as { CICLO_TEXT?: Record<string, ReminderText> }).CICLO_TEXT
  return table?.[code] ?? FALLBACK
}

export interface NotifPrefs {
  enabled: boolean
  periodo: boolean
  fertil: boolean
  humor: boolean
  fases: boolean
  registrar: boolean
}
const DEFAULT_PREFS: NotifPrefs = {
  enabled: false, periodo: true, fertil: true, humor: true, fases: true, registrar: false,
}
const PREFS_KEY = 'notifPrefs'

export function getPrefs(): NotifPrefs {
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') }
  } catch {
    return DEFAULT_PREFS
  }
}
export function setPrefs(p: NotifPrefs) {
  localStorage.setItem(PREFS_KEY, JSON.stringify(p))
}

export type PermState = NotificationPermission | 'unsupported'
export function permissionState(): PermState {
  if (typeof Notification === 'undefined') return 'unsupported'
  return Notification.permission
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(base64)
  const arr = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i)
  return arr
}

export async function ensurePermission(): Promise<boolean> {
  if (typeof Notification === 'undefined') return false
  if (Notification.permission === 'granted') return true
  if (Notification.permission === 'denied') return false
  const res = await Notification.requestPermission()
  return res === 'granted'
}

export async function getSubscription(): Promise<PushSubscription | null> {
  if (!('serviceWorker' in navigator)) return null
  const reg = await navigator.serviceWorker.ready
  if (!('pushManager' in reg)) return null
  let sub = await reg.pushManager.getSubscription()
  if (!sub) {
    try {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) as BufferSource,
      })
    } catch {
      return null
    }
  }
  return sub
}

function isoAt(dateStr: string, hour = 8): string {
  const d = new Date(dateStr + 'T00:00:00')
  d.setHours(hour, 0, 0, 0)
  return d.toISOString()
}
function toISODate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
function shiftDate(dateStr: string, days: number): string {
  const d = new Date(dateStr + 'T00:00:00')
  d.setDate(d.getDate() + days)
  return toISODate(d)
}

function daysBetween(fromISO: string, toISO: string): number {
  return Math.round(
    (new Date(toISO + 'T00:00:00').getTime() - new Date(fromISO + 'T00:00:00').getTime()) / 86400000,
  )
}

/** How far ahead the schedule is projected, so reminders survive long absences. */
const CYCLES_AHEAD = 3
const LOG_DAYS_AHEAD = 30

/** Builds upcoming reminders from the current prediction + preferences. */
export function buildReminders(opts: {
  prefs: NotifPrefs
  nextPeriodStart: string | null
  fertileStart: string | null
  ovulation: string | null
  lutealStart: string | null
  cycleLen: number
  periodLen: number
}): Reminder[] {
  const { prefs, nextPeriodStart, fertileStart, ovulation, lutealStart, cycleLen, periodLen } = opts
  const out: Reminder[] = []
  const len = Math.max(15, Math.round(cycleLen) || 28)

  // Project several cycles ahead. The server only holds what we send it, so a
  // single-cycle schedule would run dry if she doesn't open the app for a month —
  // exactly when the reminders matter most.
  for (let i = 0; i < CYCLES_AHEAD; i++) {
    const off = i * len
    if (prefs.periodo && nextPeriodStart) {
      out.push({ at: isoAt(shiftDate(nextPeriodStart, off - 1)), code: 'period_tomorrow' })
      out.push({ at: isoAt(shiftDate(nextPeriodStart, off)), code: 'period_today' })
    }
    // Follicular phase opens when the bleeding ends — the one transition with no
    // event of its own, so without this she'd hear nothing for about a week.
    // On a short cycle the fertile window can open while she is still bleeding;
    // announcing "follicular" two days after "fertile window" reads backwards and
    // says less, so in that case the fertile notice stands alone.
    if (prefs.fases && nextPeriodStart) {
      const dias = Math.min(10, Math.max(2, Math.round(periodLen) || 5))
      // Compare by DAY OF CYCLE, not by date: fertileStart belongs to the
      // current cycle while nextPeriodStart opens the next one, so comparing
      // the two dates directly compares different cycles.
      const inicioAtual = shiftDate(nextPeriodStart, -len)
      const diaFertil = fertileStart ? daysBetween(inicioAtual, fertileStart) : null
      const atropelado = prefs.fertil && diaFertil != null && dias >= diaFertil
      if (!atropelado) out.push({ at: isoAt(shiftDate(nextPeriodStart, off + dias)), code: 'fase_folicular' })
    }
    if (prefs.fertil && fertileStart) out.push({ at: isoAt(shiftDate(fertileStart, off)), code: 'fertile_start' })
    if (prefs.fertil && ovulation) out.push({ at: isoAt(shiftDate(ovulation, off)), code: 'ovulation' })
    // PMS belongs to the LATE luteal phase. Firing on the first luteal day put
    // this on the very same date as the ovulation notice (luteal starts the day
    // after ovulation) — two contradictory messages at once — and warned her
    // about symptoms some ten days before they turn up. Four days before the
    // period is when it is actually useful; never earlier than luteal start.
    if (prefs.humor && lutealStart) {
      const alvo = nextPeriodStart ? shiftDate(nextPeriodStart, -4) : lutealStart
      const dia = alvo > lutealStart ? alvo : lutealStart
      out.push({ at: isoAt(shiftDate(dia, off)), code: 'mood_heads_up' })
    }
  }

  // Daily "how are you today?" nudge, in the evening.
  if (prefs.registrar) {
    const today = toISODate(new Date())
    for (let d = 0; d < LOG_DAYS_AHEAD; d++) {
      out.push({ at: isoAt(shiftDate(today, d), 21), code: 'log_daily' })
    }
  }

  const cutoff = Date.now() - 12 * 3600 * 1000
  return out
    .filter((r) => new Date(r.at).getTime() > cutoff)
    .sort((a, b) => (a.at < b.at ? -1 : 1))
}

/** Local fallback: on app open, show any due reminder not already shown. */
export async function runDueRemindersLocally(
  reminders: Reminder[],
  skipCodes: ReminderCode[] = [],
): Promise<void> {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
  if (!('serviceWorker' in navigator)) return
  const reg = await navigator.serviceWorker.ready
  const shown: Record<string, number> = JSON.parse(localStorage.getItem('notifShown') || '{}')
  const now = Date.now()
  // Prune old bookkeeping so this map doesn't grow forever.
  const keepAfter = now - 60 * 24 * 3600 * 1000
  for (const k of Object.keys(shown)) if (shown[k] < keepAfter) delete shown[k]
  for (const r of reminders) {
    if (skipCodes.includes(r.code)) continue
    const t = new Date(r.at).getTime()
    const id = `${r.code}@${r.at.slice(0, 10)}`
    if (t <= now && now - t < 18 * 3600 * 1000 && !shown[id]) {
      const text = reminderText(r.code)
      await reg.showNotification(text.title, {
        body: text.body, icon: ICON, badge: ICON, tag: r.code, data: { url: APP_URL },
      })
      shown[id] = now
    }
  }
  localStorage.setItem('notifShown', JSON.stringify(shown))
}

/**
 * Why this reports a reason instead of a boolean: the result used to be thrown
 * away, so "the server has her schedule" and "the server never heard of her"
 * looked exactly the same on screen — the app seemed set up while nothing would
 * arrive with it closed. The screen now shows which of the two it is.
 */
export type SyncState =
  | 'ok'                // server holds the schedule: notifications arrive with the app closed
  | 'sem-servidor'      // no push server configured
  | 'sem-inscricao'     // the browser refused to create a push subscription
  | 'falhou'            // server unreachable or rejected it
  | 'pendente'

const SYNC_KEY = 'notifSync'

export function lastSync(): { state: SyncState; at: string | null } {
  try {
    const v = JSON.parse(localStorage.getItem(SYNC_KEY) || 'null')
    if (v && typeof v.state === 'string') return v
  } catch { /* fall through */ }
  return { state: 'pendente', at: null }
}

function rememberSync(state: SyncState) {
  const at = state === 'ok' ? new Date().toISOString() : lastSync().at
  localStorage.setItem(SYNC_KEY, JSON.stringify({ state, at }))
}

export async function syncToServer(
  sub: PushSubscription | null,
  reminders: Reminder[],
): Promise<SyncState> {
  if (!PUSH_API) { rememberSync('sem-servidor'); return 'sem-servidor' }
  if (!sub) { rememberSync('sem-inscricao'); return 'sem-inscricao' }
  try {
    const res = await fetch(`${PUSH_API}/schedule`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subscription: sub, reminders }),
    })
    const state: SyncState = res.ok ? 'ok' : 'falhou'
    rememberSync(state)
    return state
  } catch {
    rememberSync('falhou')
    return 'falhou'
  }
}

/** Show a one-off test notification (used by the settings screen). */
export async function showTestNotification(): Promise<void> {
  if (!('serviceWorker' in navigator)) return
  const reg = await navigator.serviceWorker.ready
  const t = reminderText('teste')
  await reg.showNotification(t.title, {
    body: t.body, icon: ICON, badge: ICON, tag: 'teste', data: { url: APP_URL },
  })
}
