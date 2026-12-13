import { describe, expect, it } from 'vitest'
import type { ItemState } from '@/engine/types'
import { NO_SYMPTOMS, symptomsOf } from './look'

const sign = (id: string, sev: number, part = 'old leaves') => ({ id, label: id, text: '', part: part as never, sev, cause: '' })

describe('symptomsOf', () => {
  it('a healthy plant shows nothing', () => {
    expect(symptomsOf({ wilt: 0, health: 1 })).toEqual(NO_SYMPTOMS)
    expect(symptomsOf(undefined)).toEqual(NO_SYMPTOMS)
  })
  it('wilt and death carry over', () => {
    expect(symptomsOf({ wilt: 0.6 }).wilt).toBe(0.6)
    expect(symptomsOf({ dead: true, wilt: 1 }).dead).toBe(1)
  })
  it('short of nitrogen yellows the old leaves; short of calcium burns the new ones', () => {
    const n = symptomsOf({ signs: [sign('low-N', 0.6)] } as ItemState)
    expect(n.chlorosis).toBeGreaterThan(0.5)
    expect(n.young).toBe(0)
    const ca = symptomsOf({ signs: [sign('low-Ca', 0.6, 'new leaves')] } as ItemState)
    expect(ca.burn).toBeGreaterThan(0.4)
    expect(ca.young).toBe(1)
  })
  it('phosphorus goes purple, a strong feed burns the tips', () => {
    expect(symptomsOf({ signs: [sign('low-P', 0.5)] } as ItemState).purple).toBeGreaterThan(0.4)
    expect(symptomsOf({ signs: [sign('salt', 0.5, 'tips')] } as ItemState).burn).toBeGreaterThan(0.4)
  })
  it('words in a plain problem still count', () => {
    expect(symptomsOf({ problem: 'root rot in the bucket', health: 0.5 } as ItemState).rot).toBeGreaterThan(0.3)
    expect(symptomsOf({ problem: 'aphids on the new growth', health: 0.5 } as ItemState).pests).toBeGreaterThan(0.3)
  })
  it('an override wins and is clamped', () => {
    expect(symptomsOf({ wilt: 0.1 }, { wilt: 5, mould: 0.4 })).toMatchObject({ wilt: 1, mould: 0.4 })
  })
  it('a dead plant shows no sign of what killed it, just dead', () => {
    const s = symptomsOf({ dead: true, signs: [sign('low-N', 1)] } as ItemState)
    expect(s.chlorosis).toBe(0)
    expect(s.dead).toBe(1)
  })
})
