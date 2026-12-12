import { describe, expect, it } from 'vitest'
import { makeSim } from '@/lib/sim'
import { poke } from './control'
import { SimRunner, stepSizeFor } from './runner'
import { bedGarden, fixedWeather, plant, pumpedGarden, START } from './testkit'
import { tzOffsetMin, makeWeather, sunAt, typicalDay } from './weather'
import { createWorld } from './world'
import { step } from './step'

describe('runner and store', () => {
  it('speeds map to sim seconds per real second', () => {
    const r = new SimRunner()
    r.load(bedGarden(), { startMs: START, weather: { hourly: fixedWeather() }, seed: 1 })
    const t0 = r.world!.t
    r.play(60)
    r.advance(500)
    r.advance(500)
    expect((r.world!.t - t0) / 1000).toBeCloseTo(60, 0)
    r.setSpeed(86400)
    const t1 = r.world!.t
    r.advance(100)
    expect((r.world!.t - t1) / 1000).toBeGreaterThan(8000)
    expect(stepSizeFor(1)).toBe(1)
    expect(stepSizeFor(86400)).toBe(60)
  })

  it('the store plays, pauses, resets and keeps a log (sync mode)', () => {
    const sim = makeSim({ sync: true, manual: true })
    const g = pumpedGarden()
    plant(g, 'p', 'bed', 'lettuce-butterhead')
    sim.getState().load(g, { startMs: START, seed: 2, weather: { hourly: fixedWeather() }, options: { gardener: false } })
    expect(sim.getState().ready).toBe(true)
    sim.getState().play(60)
    sim.getState().poke('pump', { on: true })
    sim.getState().tick(2000)
    const s = sim.getState()
    expect(s.running).toBe(true)
    expect(s.snap!.items.pump!.on).toBe(true)
    expect(s.snap!.items.pump!.flowLpm).toBeGreaterThan(1)
    expect(Object.keys(s.snap!.flows).length).toBeGreaterThan(0)
    expect(s.snap!.items.tank!.level).toBeLessThan(0.7)
    s.pause()
    expect(sim.getState().running).toBe(false)
    sim.getState().reset()
    expect(sim.getState().snap!.items.tank!.level).toBe(0.7)
  })

  it('the snapshot is plain JSON and compact', () => {
    const r = new SimRunner()
    r.load(pumpedGarden(), { startMs: START, weather: { hourly: fixedWeather() } })
    r.run(3600, 60)
    const snap = r.snapshot()
    expect(JSON.parse(JSON.stringify(snap))).toEqual(snap)
    expect(JSON.stringify(snap).length).toBeLessThan(6000)
    expect(snap.v).toBe(1)
    expect(snap.clock).toMatch(/^\d\d:\d\d$/)
  })

  it('setTime fast-forwards and the gardener does the morning rounds', () => {
    const g = bedGarden()
    plant(g, 'p', 'bed', 'kale')
    const r = new SimRunner()
    r.load(g, { startMs: START, weather: { hourly: fixedWeather({ tempC: 30 }) }, seed: 1 })
    poke(r.world!, 'bed', { moisture: 25 })
    r.setTime(START + 9 * 3600_000)
    expect(r.snapshot().events.map((e) => e.text).join(' ')).toMatch(/You watered raised bed/)
    expect(r.snapshot().items.bed!.moisture).toBeGreaterThan(55)
    // going back restarts
    expect(r.setTime(START - 3600_000)).toBe(true)
    expect(r.world!.t).toBe(START - 3600_000)
  })

  it('on holiday (gardener off) nobody waters', () => {
    const g = bedGarden()
    plant(g, 'p', 'bed', 'kale')
    const r = new SimRunner()
    r.load(g, { startMs: START, weather: { hourly: fixedWeather({ tempC: 30 }) }, seed: 1, options: { gardener: false } })
    poke(r.world!, 'bed', { moisture: 25 })
    r.run(86400, 60)
    expect(r.snapshot().events.map((e) => e.text).join(' ')).not.toMatch(/You watered/)
  })
})

describe('weather and sun', () => {
  it('typical weather is believable by latitude and season', () => {
    const july = Date.UTC(2026, 6, 15, 12)
    const jan = Date.UTC(2026, 0, 15, 12)
    const avg = (lat: number, t0: number) => {
      const wx = makeWeather(lat, 0, 4)
      let s = 0
      for (let d = 0; d < 20; d++) for (let h = 0; h < 24; h += 4) s += wx.at(t0 + d * 86400000 + h * 3600000, 0).tempC
      return s / (20 * 6)
    }
    expect(avg(51, july)).toBeGreaterThan(avg(51, jan) + 8)
    expect(avg(-34, jan)).toBeGreaterThan(avg(-34, july) + 5)
    expect(avg(0, july)).toBeGreaterThan(avg(60, july) + 8)
    expect(avg(51, july)).toBeGreaterThan(12)
    expect(avg(51, july)).toBeLessThan(27)
    const d = typicalDay(51, 3, 150, 9)
    expect(d.rainMm).toBeGreaterThanOrEqual(0)
  })

  it('a day has night and day, and the sun is higher in summer', () => {
    const wx = makeWeather(48, 2, 1)
    const noon = wx.at(Date.UTC(2026, 5, 21, 11, 0), 0)
    const night = wx.at(Date.UTC(2026, 5, 21, 0, 30), 0)
    expect(noon.solarWm2).toBeGreaterThan(300)
    expect(night.solarWm2).toBe(0)
    expect(sunAt(48, 2, Date.UTC(2026, 5, 21, 11)).elevation).toBeGreaterThan(sunAt(48, 2, Date.UTC(2026, 11, 21, 11)).elevation + 20)
  })

  it('uses real hourly numbers when given, and the daily forecast otherwise', () => {
    const hourly = fixedWeather({ tempC: 30 })
    const wx = makeWeather(45, 0, 1, { hourly })
    expect(wx.source).toBe('real')
    expect(wx.at(START + 15 * 3600_000, 0).tempC).toBeGreaterThan(30)
    const daily = makeWeather(45, 0, 1, { days: [{ date: '2026-06-10', tMax: 30, tMin: 10, rainMm: 6, et0Mm: 4 }] })
    expect(daily.source).toBe('forecast')
    const day = Array.from({ length: 24 }, (_, h) => daily.at(START + h * 3600_000, 0))
    expect(Math.max(...day.map((x) => x.tempC))).toBeCloseTo(30, 0)
    expect(day.reduce((a, b) => a + b.rainMmH, 0)).toBeCloseTo(6, 0)
    expect(day.reduce((a, b) => a + b.et0MmH, 0)).toBeCloseTo(4, 0)
  })

  it('time zones: the clock shows local time', () => {
    expect(tzOffsetMin('America/New_York', Date.UTC(2026, 6, 1, 12))).toBe(-240)
    expect(tzOffsetMin('Asia/Kolkata', Date.UTC(2026, 6, 1, 12))).toBe(330)
    const g = bedGarden()
    g.place = { name: 'x', lat: 40, lon: -74, timezone: 'America/New_York', source: 'default' }
    const w = createWorld(g, { startMs: Date.UTC(2026, 5, 10, 11, 0), seed: 1, weather: { hourly: fixedWeather() } })
    step(w, 60)
    const r = new SimRunner()
    r.world = w
    expect(r.snapshot().clock).toBe('07:01')
  })
})
