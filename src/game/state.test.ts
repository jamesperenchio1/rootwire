import { describe, expect, it } from 'vitest'
import { produce } from 'immer'
import { cropOf } from './balance'
import { advance, buyUpgrade, DAY_MS, fillContracts, incomePerDay, landPrice, newGame, offerFor, sell } from './state'

const fresh = () => produce(newGame('g1', 1_000_000_000), (d) => void fillContracts(d))

describe('selling', () => {
  it('pays the crop price and gives XP and a market step', () => {
    const s = fresh()
    const base = cropOf('lettuce-butterhead')!.unit
    const r = produce(s, (d) => void sell(d, 'lettuce-butterhead', 1))
    expect(r.coins - s.coins).toBeCloseTo(base, 5)
    expect(r.xp).toBeGreaterThan(0)
    expect(r.heat['lettuce-butterhead']).toBe(1)
    expect(r.picked).toBe(1)
  })

  it('pays less for a smaller crop', () => {
    const s = fresh()
    expect(offerFor(s, 'spinach', 0.5)).toBeCloseTo(offerFor(s, 'spinach', 1) / 2, 5)
  })

  it('flooding the market drops the price, and time brings it back', () => {
    let s = fresh()
    const first = offerFor(s, 'spinach')
    s = produce(s, (d) => void sell(d, 'spinach', 1, 80))
    expect(offerFor(s, 'spinach')).toBeLessThan(first * 0.5)
    s = produce(s, (d) => void advance(d, d.clock + 30 * DAY_MS))
    expect(offerFor(s, 'spinach')).toBeGreaterThan(first * 0.8)
  })

  it('finishes a contract with the matching crop, pays the bonus and posts a new one', () => {
    const s = fresh()
    const k = s.contracts[0]!
    const r = produce(s, (d) => void sell(d, k.plantId, 1, k.need))
    expect(r.contractsDone).toBe(1)
    expect(r.contracts.length).toBe(3)
    expect(r.contracts.find((c) => c.id === k.id)).toBeUndefined()
    expect(r.coins - s.coins).toBeGreaterThan(k.reward)
  })

  it('reports the income per day from recent sales', () => {
    let s = fresh()
    s = produce(s, (d) => {
      advance(d, d.clock + 2 * DAY_MS)
      sell(d, 'lettuce-butterhead', 1, 10)
    })
    expect(incomePerDay(s)).toBeGreaterThan(0)
  })
})

describe('buying', () => {
  it('buys an upgrade once there are the coins and the level, and the next costs more', () => {
    let s = fresh()
    let err: string | undefined
    s = produce(s, (d) => void (err = buyUpgrade(d, 'stall')))
    expect(err).toMatch(/unlocks at level/)
    s = produce(s, (d) => void (d.xp = 400, d.coins = 10_000))
    const c0 = s.coins
    s = produce(s, (d) => void (err = buyUpgrade(d, 'stall')))
    expect(err).toBeUndefined()
    expect(s.up.stall).toBe(1)
    const c1 = s.coins
    s = produce(s, (d) => void buyUpgrade(d, 'stall'))
    expect(c0 - c1).toBeLessThan(c1 - s.coins)
  })

  it('refuses what it cannot afford', () => {
    const s = produce(fresh(), (d) => void (d.xp = 400, d.coins = 1))
    let err: string | undefined
    produce(s, (d) => void (err = buyUpgrade(d, 'stall')))
    expect(err).toMatch(/Need/)
  })

  it('land gets dearer every time', () => {
    const s = fresh()
    const a = landPrice(s)
    const b = landPrice({ ...s, land: 1 })
    expect(b).toBeGreaterThan(a)
  })
})
