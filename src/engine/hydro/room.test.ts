import { describe, expect, it } from 'vitest'
import { ahSat, co2Factor, rhFrom, type RoomState, stepRoom } from './room'

const base = (o: Partial<RoomState> = {}): RoomState => ({
  volumeM3: 3, tempC: 22, ah: ahSat(22) * 0.55, co2ppm: 450, leakAch: 0.5, fanM3h: 0, ua: 20, baseTempC: 21, baseAh: ahSat(21) * 0.5, baseCo2: 450,
  heatW: 0, solarW: 0, vaporGh: 0, co2UseMgS: 0, devices: [], ...o,
})

describe('room physics', () => {
  it('warming air without adding water drops the relative humidity', () => {
    const ah = ahSat(20) * 0.7
    expect(rhFrom(ah, 28)).toBeLessThan(70 * 0.65)
  })

  it('transpiration raises humidity until the vents carry it away', () => {
    const r = base({ vaporGh: 150 })
    for (let i = 0; i < 600; i++) stepRoom(r, 60)
    expect(rhFrom(r.ah, r.tempC)).toBeGreaterThan(75)
    const vented = base({ vaporGh: 150, fanM3h: 150 })
    for (let i = 0; i < 600; i++) stepRoom(vented, 60)
    expect(rhFrom(vented.ah, vented.tempC)).toBeLessThan(rhFrom(r.ah, r.tempC) - 10)
  })

  it('CO2 falls in a sealed room as plants take it, and recovers with a fan', () => {
    const r = base({ co2UseMgS: 2, leakAch: 0.05 })
    for (let i = 0; i < 300; i++) stepRoom(r, 60)
    expect(r.co2ppm).toBeLessThan(300)
    const fanned = base({ co2UseMgS: 2, leakAch: 0.05, fanM3h: 120 })
    for (let i = 0; i < 300; i++) stepRoom(fanned, 60)
    expect(fanned.co2ppm).toBeGreaterThan(r.co2ppm + 100)
  })

  it('starved plants grow slower, enriched ones faster', () => {
    expect(co2Factor(420)).toBeCloseTo(1, 1)
    expect(co2Factor(200)).toBeLessThan(0.85)
    expect(co2Factor(1000)).toBeGreaterThan(1.2)
  })

  it('a circulation fan moves the air even when nothing is exchanged', () => {
    const quiet = stepRoom(base(), 60)
    const fan = stepRoom(base({ devices: [{ id: 'f', kind: 'circ-fan', setpoint: 0, enabled: true, running: false }] }), 60)
    expect(fan.airflow).toBeGreaterThan(quiet.airflow + 0.3)
  })
})
