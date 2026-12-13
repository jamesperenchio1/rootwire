import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newGarden } from '@/model/garden'
import {
  deleteRemote,
  fmtWhen,
  listGardens,
  loadSession,
  pullGarden,
  pushGarden,
  reconcileWith,
  saveSession,
  say,
  setSyncConfig,
  signIn,
  signOut,
  syncConfig,
  syncHost,
  syncReady,
} from './sync'

const CFG = { url: 'http://sync.test', key: 'anon-key' }
const TOKEN = 'tok'
const session = { access: TOKEN, refresh: 'ref', expires: Date.now() + 3_600_000, email: 'me@example.com', userId: 'u1' }

type Call = { url: string; init: RequestInit }
let calls: Call[] = []

function reply(status: number, body?: unknown) {
  // 204 and friends may not carry a body at all
  if (status === 204 || status === 205 || status === 304) return new Response(null, { status })
  return new Response(body === undefined ? '' : JSON.stringify(body), { status })
}

function mock(routes: (url: string, init: RequestInit) => Response | undefined) {
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return routes(url, init) ?? reply(404)
  })
}

beforeEach(() => {
  calls = []
  setSyncConfig(CFG)
  saveSession(undefined)
})

afterEach(() => {
  vi.unstubAllGlobals()
  setSyncConfig(undefined)
})

describe('configuration', () => {
  it('is ready only with both halves of a server', () => {
    expect(syncReady()).toBe(true)
    expect(syncConfig()).toEqual(CFG)
    expect(syncHost()).toBe('sync.test')
    setSyncConfig(undefined)
    expect(syncReady()).toBe(false)
    expect(syncHost()).toBe('')
  })

  it('trims trailing slashes so paths never double up', () => {
    setSyncConfig({ url: 'https://x.test//', key: 'k' })
    expect(syncConfig()?.url).toBe('https://x.test')
  })
})

describe('plain english', () => {
  it('turns the common failures into something a gardener can act on', () => {
    expect(say(new Error('Failed to fetch'))).toMatch(/could not reach the sync server/i)
    expect(say(new Error('Invalid login credentials'))).toMatch(/do not match an account/i)
    expect(say(new Error('Email not confirmed'))).toMatch(/confirmation link/i)
    expect(say(new Error('new row violates row-level security policy'))).toMatch(/refused the write/i)
    expect(say(new Error('JWT expired'))).toMatch(/session expired/i)
    expect(say(new Error('something else entirely'))).toBe('something else entirely')
  })

  it('formats the last sync time', () => {
    expect(fmtWhen(undefined)).toBe('not yet')
    expect(fmtWhen(Date.now())).toMatch(/^today at /)
    expect(fmtWhen(Date.now() - 86_400_000 * 3)).toContain(' at ')
    expect(fmtWhen(Date.now() - 86_400_000 * 3)).not.toMatch(/^today/)
  })
})

describe('signing in', () => {
  it('posts the password grant to /auth/v1 and keeps the session', async () => {
    mock(() =>
      reply(200, {
        access_token: TOKEN,
        refresh_token: 'ref',
        expires_in: 3600,
        user: { id: 'u1', email: 'me@example.com' },
      }),
    )
    const s = await signIn('me@example.com', 'hunter22')
    expect(s.userId).toBe('u1')
    expect(calls[0].url).toBe('http://sync.test/auth/v1/token?grant_type=password')
    expect((calls[0].init.headers as Record<string, string>).apikey).toBe('anon-key')
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ email: 'me@example.com', password: 'hunter22' })
    expect(loadSession()?.email).toBe('me@example.com')
  })

  it('passes the server’s reason through', async () => {
    mock(() => reply(400, { error_description: 'Invalid login credentials' }))
    await expect(signIn('me@example.com', 'nope')).rejects.toThrow('Invalid login credentials')
    expect(loadSession()).toBeUndefined()
  })

  it('drops the session on sign out, even if the revoke call fails', async () => {
    saveSession(session)
    mock(() => reply(500))
    await signOut()
    expect(loadSession()).toBeUndefined()
  })
})

describe('garden rows', () => {
  it('uploads the whole document and asks for an upsert', async () => {
    saveSession(session)
    mock(() => reply(201))
    const g = newGarden('backyard', { w: 6, d: 4 })
    await pushGarden(g)
    expect(calls[0].url).toBe('http://sync.test/rest/v1/rootwire_gardens?on_conflict=id')
    const headers = calls[0].init.headers as Record<string, string>
    expect(headers.Authorization).toBe(`Bearer ${TOKEN}`)
    expect(headers.Prefer).toMatch(/merge-duplicates/)
    const body = JSON.parse(String(calls[0].init.body))
    expect(body.id).toBe(g.id)
    expect(body.updated_at).toBe(Date.parse(g.updatedAt))
    expect(body.doc).toEqual(g)
  })

  it('lists what the account holds, newest first', async () => {
    saveSession(session)
    mock(() => reply(200, [{ id: 'a', name: 'Back yard', updated_at: 5 }]))
    expect(await listGardens()).toEqual([{ id: 'a', name: 'Back yard', updatedAt: 5 }])
  })

  it('downloads and validates the document', async () => {
    saveSession(session)
    const g = newGarden('balcony', { w: 3, d: 2 })
    mock(() => reply(200, [{ doc: g, updated_at: 7 }]))
    const got = await pullGarden(g.id)
    expect(got?.garden.name).toBe(g.name)
    expect(got?.updatedAt).toBe(7)
  })

  it('refuses a document this version cannot read', async () => {
    saveSession(session)
    mock(() => reply(200, [{ doc: { nope: true }, updated_at: 7 }]))
    await expect(pullGarden('x')).rejects.toThrow(/different version/)
  })

  it('returns nothing when the row is missing', async () => {
    saveSession(session)
    mock(() => reply(200, []))
    expect(await pullGarden('x')).toBeUndefined()
  })

  it('deletes by id', async () => {
    saveSession(session)
    mock(() => reply(204))
    await deleteRemote('g1')
    expect(calls[0].url).toBe('http://sync.test/rest/v1/rootwire_gardens?id=eq.g1')
    expect(calls[0].init.method).toBe('DELETE')
  })

  it('refreshes an expired token once and retries the same request', async () => {
    saveSession({ ...session, expires: Date.now() - 1000 })
    mock((url) => {
      if (url.includes('grant_type=refresh_token')) {
        return reply(200, { access_token: 'fresh', refresh_token: 'ref2', expires_in: 3600, user: { id: 'u1', email: 'me@example.com' } })
      }
      if (url.includes('/rest/v1/')) {
        const authz = (calls[calls.length - 1].init.headers as Record<string, string>).Authorization
        return authz === 'Bearer fresh' ? reply(200, []) : reply(401, { message: 'JWT expired' })
      }
      return undefined
    })
    expect(await listGardens()).toEqual([])
    expect(calls.some((c) => c.url.includes('grant_type=refresh_token'))).toBe(true)
    expect(loadSession()?.access).toBe('fresh')
  })

  it('gives up clearly when the refresh itself is refused', async () => {
    saveSession({ ...session, expires: Date.now() - 1000 })
    mock((url) => (url.includes('grant_type=refresh_token') ? reply(400, { error_description: 'Invalid Refresh Token' }) : undefined))
    await expect(listGardens()).rejects.toThrow(/session expired/i)
    expect(loadSession()).toBeUndefined()
  })
})

describe('reconciling two copies', () => {
  // the garden stamp is an ISO string; the column is epoch ms
  const g = { ...newGarden('backyard', { w: 6, d: 4 }), updatedAt: new Date(100_000).toISOString() }

  it('uploads when the account has nothing yet', async () => {
    saveSession(session)
    mock((url) => (url.includes('select=id,name,updated_at') ? reply(200, []) : reply(201)))
    expect(await reconcileWith(g)).toEqual({ action: 'pushed' })
  })

  it('uploads when this device is newer', async () => {
    saveSession(session)
    mock((url) => (url.includes('select=id,name,updated_at') ? reply(200, [{ id: g.id, name: g.name, updated_at: 99_000 }]) : reply(201)))
    expect(await reconcileWith(g)).toEqual({ action: 'pushed' })
  })

  it('reports the newer copy on the account instead of overwriting it', async () => {
    saveSession(session)
    mock(() => reply(200, [{ id: g.id, name: 'Account copy', updated_at: 200_000 }]))
    const r = await reconcileWith(g)
    expect(r.action).toBe('conflict')
    expect(r.action === 'conflict' && r.remote.name).toBe('Account copy')
    expect(calls.filter((c) => c.init.method === 'POST').length).toBe(0)
  })

  it('does nothing without a session', async () => {
    expect(await reconcileWith(g)).toEqual({ action: 'signed-out' })
  })
})
