'use client'
// Sync keeps one garden on a Postgres row you own, behind Supabase's auth.
//
// It talks to GoTrue (/auth/v1) and PostgREST (/rest/v1) directly instead of pulling in
// @supabase/supabase-js: two endpoints and a bearer token is the whole protocol, and the app
// has no other client libraries. Any Supabase works — cloud or self-hosted — because both
// expose the same two paths.
//
// Configuration comes from NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY, which Next
// inlines at build time. Both are public by design (the key is what the browser is allowed to
// say), row level security is what actually protects the data: see supabase/migrations.

import { create } from 'zustand'
import { type Garden, Garden as GardenSchema } from '@/model/garden'

export type SyncConfig = { url: string; key: string }

export type Session = {
  access: string
  refresh: string
  /** ms since epoch */
  expires: number
  email: string
  userId: string
}

export type Remote = { id: string; name: string; updatedAt: number }

const SESSION_KEY = 'rootwire:session'
const TABLE = 'rootwire_gardens'

/** tests point this at a fake server instead of the real one */
let overrideCfg: SyncConfig | undefined
export function setSyncConfig(c: SyncConfig | undefined) {
  overrideCfg = c ? { url: c.url.replace(/\/+$/, ''), key: c.key } : undefined
}

/** env in the browser, `window.__sync` in e2e, `setSyncConfig` in unit tests */
export function syncConfig(): SyncConfig | undefined {
  if (overrideCfg?.url && overrideCfg.key) return overrideCfg
  const override = typeof window !== 'undefined' ? (window as unknown as { __sync?: SyncConfig }).__sync : undefined
  if (override?.url && override?.key) return override
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) return undefined
  return { url: url.replace(/\/+$/, ''), key }
}

export const syncReady = () => !!syncConfig()

/** host shown in the panel, so it is obvious which server the garden goes to */
export function syncHost(): string {
  const c = syncConfig()
  if (!c) return ''
  try {
    return new URL(c.url).host
  } catch {
    return c.url
  }
}

// localStorage does not exist in the node test environment; a Map keeps the module testable.
const mem = new Map<string, string>()
function read(key: string): string | undefined {
  if (typeof localStorage !== 'undefined') return localStorage.getItem(key) ?? undefined
  return mem.get(key)
}
function write(key: string, value: string | undefined) {
  if (typeof localStorage !== 'undefined') {
    if (value === undefined) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  }
  if (value === undefined) mem.delete(key)
  else mem.set(key, value)
}

export function loadSession(): Session | undefined {
  const raw = read(SESSION_KEY)
  if (!raw) return undefined
  try {
    const s = JSON.parse(raw) as Session
    if (!s.access || !s.refresh) return undefined
    return s
  } catch {
    return undefined
  }
}

export function saveSession(s: Session | undefined) {
  write(SESSION_KEY, s ? JSON.stringify(s) : undefined)
}

/** plain-English version of whatever the server said */
export function say(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e)
  if (/Failed to fetch|NetworkError|load failed/i.test(m)) {
    return 'Could not reach the sync server. Check your connection — and that this device can see it.'
  }
  if (/duplicate key|already registered|User already/i.test(m)) return 'That email already has an account. Sign in instead.'
  if (/Invalid login credentials/i.test(m)) return 'That email and password do not match an account.'
  if (/Email not confirmed/i.test(m)) return 'Check your email for the confirmation link first, then sign in.'
  if (/Password should be at least/i.test(m)) return 'Passwords need at least six characters.'
  if (/row-level security|permission denied/i.test(m)) return 'The server refused the write. Is the database policy applied?'
  if (/JWT expired/i.test(m)) return 'Your session expired. Sign in again.'
  return m
}

type Reply = { ok: boolean; status: number; body: unknown }
type Json = Record<string, unknown>

async function call(url: string, init: RequestInit): Promise<Reply> {
  const res = await fetch(url, init)
  const text = await res.text()
  let body: unknown = undefined
  if (text) {
    try {
      body = JSON.parse(text)
    } catch {
      body = text
    }
  }
  return { ok: res.ok, status: res.status, body }
}

function message(body: unknown): string {
  if (!body) return 'The server did not say why.'
  if (typeof body === 'string') return body
  const b = body as Json
  return String(b.error_description ?? b.msg ?? b.message ?? b.error ?? 'The server did not say why.')
}

function auth(cfg: SyncConfig, token: string): Record<string, string> {
  return { apikey: cfg.key, Authorization: `Bearer ${token}` }
}

function sessionFrom(body: unknown, email: string): Session {
  const b = body as { access_token?: string; refresh_token?: string; expires_in?: number; user?: { id?: string; email?: string } }
  if (!b?.access_token || !b?.refresh_token) throw new Error('Sign in did not return a session.')
  return {
    access: b.access_token,
    refresh: b.refresh_token,
    expires: Date.now() + (b.expires_in ?? 3600) * 1000,
    email: b.user?.email ?? email,
    userId: b.user?.id ?? '',
  }
}

export async function signIn(email: string, password: string): Promise<Session> {
  const cfg = syncConfig()
  if (!cfg) throw new Error('Sync is not set up in this build.')
  const r = await call(`${cfg.url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: cfg.key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  if (!r.ok) throw new Error(message(r.body))
  const s = sessionFrom(r.body, email)
  saveSession(s)
  return s
}

/** returns a session when the project does not require email confirmation, otherwise undefined */
export async function signUp(email: string, password: string): Promise<Session | undefined> {
  const cfg = syncConfig()
  if (!cfg) throw new Error('Sync is not set up in this build.')
  const r = await call(`${cfg.url}/auth/v1/signup`, {
    method: 'POST',
    headers: { apikey: cfg.key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  if (!r.ok) throw new Error(message(r.body))
  const b = r.body as Json | undefined
  if (!b || !('access_token' in b)) return undefined
  const s = sessionFrom(r.body, email)
  saveSession(s)
  return s
}

export async function signOut() {
  const s = loadSession()
  const cfg = syncConfig()
  saveSession(undefined)
  if (!s || !cfg) return
  // best effort: revoke the refresh token, but never block the UI on it
  await call(`${cfg.url}/auth/v1/logout`, {
    method: 'POST',
    headers: { ...auth(cfg, s.access), 'Content-Type': 'application/json' },
  }).catch(() => undefined)
}

async function fresh(s: Session): Promise<Session> {
  const cfg = syncConfig()
  if (!cfg) throw new Error('Sync is not set up in this build.')
  const r = await call(`${cfg.url}/auth/v1/token?grant_type=refresh_token`, {
    method: 'POST',
    headers: { apikey: cfg.key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: s.refresh }),
  })
  if (!r.ok) {
    saveSession(undefined)
    throw new Error('Your session expired. Sign in again.')
  }
  const next = sessionFrom(r.body, s.email)
  saveSession(next)
  return next
}

/** authenticated request that retries once after a token refresh */
async function authed(path: string, init: RequestInit = {}): Promise<Reply> {
  const cfg = syncConfig()
  let s = loadSession()
  if (!cfg) throw new Error('Sync is not set up in this build.')
  if (!s) throw new Error('Sign in first.')
  if (s.expires - 60_000 < Date.now()) s = await fresh(s)
  const headers = { ...auth(cfg, s.access), ...(init.headers as Record<string, string> | undefined) }
  let r = await call(`${cfg.url}${path}`, { ...init, headers })
  if (r.status === 401) {
    s = await fresh(s)
    r = await call(`${cfg.url}${path}`, { ...init, headers: { ...auth(cfg, s.access), ...(init.headers as Record<string, string> | undefined) } })
  }
  if (!r.ok) throw new Error(message(r.body))
  return r
}

const q = (id: string) => `id=eq.${encodeURIComponent(id)}`
/** the garden's `updatedAt` is an ISO string; the column is epoch ms so it sorts cheaply */
const stamp = (iso: string) => Date.parse(iso) || 0

export async function listGardens(): Promise<Remote[]> {
  const r = await authed(`/rest/v1/${TABLE}?select=id,name,updated_at&order=updated_at.desc`)
  const rows = (r.body ?? []) as { id: string; name: string; updated_at: number }[]
  return rows.map((x) => ({ id: x.id, name: x.name, updatedAt: Number(x.updated_at) }))
}

export async function pullGarden(id: string): Promise<{ garden: Garden; updatedAt: number } | undefined> {
  const r = await authed(`/rest/v1/${TABLE}?${q(id)}&select=doc,updated_at`)
  const rows = (r.body ?? []) as { doc: unknown; updated_at: number }[]
  const row = rows[0]
  if (!row) return undefined
  const parsed = GardenSchema.safeParse(row.doc)
  if (!parsed.success) throw new Error('The copy on your account was written by a different version of Rootwire.')
  return { garden: parsed.data, updatedAt: Number(row.updated_at) }
}

export async function pushGarden(g: Garden): Promise<void> {
  await authed(`/rest/v1/${TABLE}?on_conflict=id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ id: g.id, name: g.name, doc: g, updated_at: stamp(g.updatedAt) }),
  })
}

export async function deleteRemote(id: string): Promise<void> {
  await authed(`/rest/v1/${TABLE}?${q(id)}`, { method: 'DELETE' })
}

export type Reconciled =
  | { action: 'signed-out' }
  | { action: 'pushed' }
  | { action: 'conflict'; remote: Remote }

/** compare this device's copy with the account and never overwrite a newer one by accident */
export async function reconcileWith(g: Garden): Promise<Reconciled> {
  if (!loadSession()) return { action: 'signed-out' }
  const rows = await listGardens()
  const remote = rows.find((r) => r.id === g.id)
  if (!remote) {
    await pushGarden(g)
    return { action: 'pushed' }
  }
  if (remote.updatedAt > stamp(g.updatedAt)) return { action: 'conflict', remote }
  await pushGarden(g)
  return { action: 'pushed' }
}

// --- the panel's state -------------------------------------------------------------------

type Status = 'idle' | 'busy' | 'error'

type SyncStore = {
  session?: Session
  status: Status
  error?: string
  /** ms of the last successful upload or download */
  at?: number
  /** keep the device and the account in step without being asked */
  auto: boolean
  /** set when the account holds a newer copy than this device */
  conflict?: Remote
  /** the gardens on the account, newest first */
  remote?: Remote[]
  init: () => void
  setAuto: (on: boolean) => void
  emailIn: (email: string, password: string, create: boolean) => Promise<void>
  out: () => Promise<void>
  upload: () => Promise<void>
  download: () => Promise<void>
  /** read the list of gardens on the account */
  refreshList: () => Promise<void>
  /** open one of them on this device */
  loadRemote: (id: string) => Promise<void>
  /** compare with the account and either pull, push, or raise a conflict */
  reconcile: () => Promise<void>
}

export const useSync = create<SyncStore>((set, get) => ({
  session: undefined,
  status: 'idle',
  auto: true,
  init: () => set({ session: loadSession() }),
  setAuto: (on) => set({ auto: on }),

  emailIn: async (email, password, create) => {
    set({ status: 'busy', error: undefined })
    try {
      const s = create ? await signUp(email.trim(), password) : await signIn(email.trim(), password)
      if (!s) {
        set({ status: 'idle' })
        throw new Error('Check your email for the confirmation link first, then sign in.')
      }
      set({ session: s, status: 'idle' })
      await get().reconcile()
      await get().refreshList()
    } catch (e) {
      set({ status: 'error', error: say(e) })
      throw e
    }
  },

  out: async () => {
    await signOut()
    set({ session: undefined, status: 'idle', error: undefined, at: undefined, conflict: undefined })
  },

  upload: async () => {
    const g = gardenNow()
    if (!g) return
    set({ status: 'busy', error: undefined })
    try {
      await pushGarden(g)
      set({ status: 'idle', at: Date.now(), conflict: undefined })
    } catch (e) {
      set({ status: 'error', error: say(e) })
    }
  },

  download: async () => {
    const g = gardenNow()
    if (!g) return
    set({ status: 'busy', error: undefined })
    try {
      const remote = await pullGarden(g.id)
      if (remote) {
        apply(remote.garden)
        set({ status: 'idle', at: Date.now(), conflict: undefined })
        return
      }
      // this device is showing a garden the account has never seen (a new browser, a new
      // garden): open the newest one from the account instead of saying "nothing there"
      const rows = await listGardens()
      set({ remote: rows })
      const newest = rows[0]
      if (!newest) {
        set({ status: 'idle', error: 'Your account has no garden saved yet — press Save first.' })
        return
      }
      const copy = await pullGarden(newest.id)
      if (!copy) {
        set({ status: 'idle', error: 'That garden could not be read from your account.' })
        return
      }
      apply(copy.garden)
      set({ status: 'idle', at: Date.now(), conflict: undefined })
    } catch (e) {
      set({ status: 'error', error: say(e) })
    }
  },

  refreshList: async () => {
    if (!loadSession()) return
    try {
      set({ remote: await listGardens() })
    } catch {
      set({ remote: [] })
    }
  },

  loadRemote: async (id) => {
    set({ status: 'busy', error: undefined })
    try {
      const copy = await pullGarden(id)
      if (!copy) {
        set({ status: 'idle', error: 'That garden could not be read from your account.' })
        return
      }
      apply(copy.garden)
      set({ status: 'idle', at: Date.now(), conflict: undefined })
    } catch (e) {
      set({ status: 'error', error: say(e) })
    }
  },

  reconcile: async () => {
    const g = gardenNow()
    if (!g || !loadSession()) return
    set({ status: 'busy', error: undefined })
    try {
      const r = await reconcileWith(g)
      if (r.action === 'conflict') {
        set({ status: 'idle', conflict: r.remote })
        return
      }
      set({ status: 'idle', at: r.action === 'pushed' ? Date.now() : undefined, conflict: undefined })
    } catch (e) {
      set({ status: 'error', error: say(e) })
    }
  },
}))

/** the garden store is imported lazily so this module stays free of a cycle with store.ts */
type GardenStore = { getState: () => { garden?: Garden; set: (g: Garden) => void } }
let gardenStore: GardenStore | undefined
export function bindGarden(store: GardenStore) {
  gardenStore = store
}
function gardenNow(): Garden | undefined {
  return gardenStore?.getState().garden
}
function apply(g: Garden) {
  gardenStore?.getState().set(g)
}

export function fmtWhen(ms?: number): string {
  if (!ms) return 'not yet'
  const d = new Date(ms)
  const today = new Date()
  const sameDay = d.toDateString() === today.toDateString()
  const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  return sameDay ? `today at ${time}` : `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} at ${time}`
}
