import { describe, expect, it } from 'vitest'
import { newGarden } from '@/model/garden'
import { poke } from '../control'
import { step } from '../step'
import { START, DAY, fixedWeather, plant } from '../testkit'
import { makeSnapshot } from '../snapshot'
import type { World } from '../types'
import { createWorld } from '../world'

const snapshot = (w: World) => makeSnapshot(w, { speed: 1, running: true, sinceSeq: 0 })

const run = (w: World, sec: number, h = 600) => {
  for (let left = sec; left > 1e-9; left -= h) step(w, Math.min(h, left))
}
function trayWorld(opts: { clone?: boolean; tempC?: number; rh?: number; age?: number }) {
  const g = newGarden('backyard', { w: 12, d: 8 }, { name: 'T', lat: 45, lon: 0, source: 'default' })
  g.items.push({ id: 'tray', thing: 'seed-tray', x: 0, z: 0, rot: 0 })
  plant(g, 'p', 'tray', 'lettuce-butterhead', 0, 0, opts.age ?? 1)
  if (opts.clone) (g.items.find((i) => i.id === 'p') as { propagation?: string }).propagation = 'clone'
  return createWorld(g, { seed: 3, startMs: START, weather: { hourly: fixedWeather({ tempC: opts.tempC ?? 20, rhPct: opts.rh ?? 45, days: 60 }) }, options: { gardener: false } })
}

describe('seed-to-harvest lifecycle', () => {
  it('a dome keeps the tray humid and exposes its state', () => {
    const w = trayWorld({})
    const snap = snapshot(w)
    expect(snap.items.tray?.dome).toBe(true)
    poke(w, 'tray', { dome: false })
    expect(snapshot(w).items.tray?.dome).toBe(false)
  })

  it('a cutting roots under a dome, and the rooting stage ends', () => {
    const w = trayWorld({ clone: true, age: 0 })
    expect(w.plants[0]?.rooting).toBeGreaterThan(5)
    poke(w, 'tray', { moisture: 70 })
    for (let d = 0; d < 20; d++) {
      poke(w, 'tray', { moisture: 70 })
      run(w, DAY / 1000, 900)
    }
    expect(w.plants[0]?.dead).toBe(false)
    expect(w.plants[0]?.rooting ?? 0).toBe(0)
  })

  it('a cutting with no dome in dry air dries out', () => {
    const w = trayWorld({ clone: true, age: 0, rh: 30 })
    poke(w, 'tray', { dome: false })
    run(w, 6 * DAY / 1000, 900)
    expect(w.plants[0]?.dead).toBe(true)
    expect(w.plants[0]?.problem).toBe('cutting dried out')
  })

  it('harvest quality falls with disease', () => {
    const w = trayWorld({ age: 30 })
    run(w, 600, 600)
    const good = snapshot(w).items.p?.quality
    expect(good?.grade).toBe('A')
    ;(w.plants[0] as { ail?: Record<string, number> }).ail = { botrytis: 0.9 }
    const bad = snapshot(w).items.p?.quality
    expect(bad!.score).toBeLessThan(good!.score)
  })
})

describe('city climate', () => {
  it('a hot dry city is warmer and drier than a cold wet one, in the same month', async () => {
    const { getCity } = await import('../cities')
    const { makeWeather } = await import('../weather')
    const at = (id: string) => {
      const c = getCity(id)!
      const m = makeWeather(c.lat, c.lon, 7, { normals: c.normals })
      let t = 0
      let rh = 0
      const n = 24 * 20
      for (let i = 0; i < n; i++) {
        const x = m.at(Date.UTC(2026, 6, 1) + i * 3_600_000, 0)
        t += x.tempC
        rh += x.rhPct
      }
      return { t: t / n, rh: rh / n }
    }
    const phoenix = at('phoenix')
    const reykjavik = at('reykjavik')
    expect(phoenix.t).toBeGreaterThan(reykjavik.t + 15)
    expect(phoenix.rh).toBeLessThan(reykjavik.rh - 20)
  })
})
