import { beforeEach, describe, expect, it, vi } from 'vitest'
import { newGarden, type Garden } from '@/model/garden'
import { bindGarden, loadSession, saveSession, setSyncConfig, useSync } from '@/lib/sync'

/**
 * The "Load" button has to work from a device that is showing a different garden — a fresh
 * browser, or a second garden. Matching on the local id alone would say "nothing there" forever,
 * so `download()` falls back to the newest garden on the account.
 */

const session = {
  access: 'token',
  refresh: 'refresh',
  expires: Date.now() + 3_600_000,
  email: 'me@example.com',
  userId: '00000000-0000-0000-0000-000000000001',
}

let applied: Garden | undefined
let rows: { id: string; name: string; updated_at: number }[] = []
let docs: Record<string, Garden> = {}

function serve() {
  return vi.fn(async (url: string | URL | Request) => {
    const u = String(url)
    if (u.includes('select=id,name,updated_at')) {
      const sorted = [...rows].sort((a, b) => b.updated_at - a.updated_at)
      return new Response(JSON.stringify(sorted), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    const id = /id=eq\.([^&]+)/.exec(u)?.[1]
    const doc = id ? docs[decodeURIComponent(id)] : undefined
    const body = doc ? [{ doc, updated_at: rows.find((r) => r.id === id)?.updated_at ?? 0 }] : []
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  }) as unknown as typeof fetch
}

beforeEach(() => {
  applied = undefined
  setSyncConfig({ url: 'http://example.test', key: 'anon' })
  saveSession(session)
  bindGarden({
    getState: () => ({ garden: newGarden('balcony', { w: 3, d: 2 }), set: (g: Garden) => void (applied = g) }),
  })
  useSync.setState({ session, status: 'idle', error: undefined, at: undefined, conflict: undefined, remote: undefined })
})

describe('loading from the account', () => {
  it('opens the newest garden when this device holds one the account has never seen', async () => {
    const saved = newGarden('backyard', { w: 6, d: 4 })
    saved.name = 'The big one'
    docs = { [saved.id]: saved }
    rows = [
      { id: 'older', name: 'An older one', updated_at: 1 },
      { id: saved.id, name: saved.name, updated_at: 2 },
    ]
    globalThis.fetch = serve()

    await useSync.getState().download()

    expect(applied?.id).toBe(saved.id)
    expect(applied?.items).toEqual(saved.items)
    expect(useSync.getState().error).toBeUndefined()
    expect(useSync.getState().remote?.map((r) => r.id)).toEqual([saved.id, 'older'])
  })

  it('says so plainly when the account is empty', async () => {
    docs = {}
    rows = []
    globalThis.fetch = serve()

    await useSync.getState().download()

    expect(applied).toBeUndefined()
    expect(useSync.getState().error).toMatch(/no garden saved yet/i)
  })

  it('keeps the session across a page load', () => {
    expect(loadSession()?.email).toBe('me@example.com')
  })
})
