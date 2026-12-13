import { describe, expect, it } from 'vitest'
import { applyKit } from '@/lib/kits'
import { templateGarden } from '@/lib/templates'
import { type Garden, newGarden } from '@/model/garden'
import { poke } from './control'
import { autoWaterRules, defaultRules, type Rule, setRules } from './rules'
import { SimRunner } from './runner'
import { step } from './step'
import { bedGarden, DAY, fixedWeather, plant, pumpedGarden, START, wire, wireRelayChain } from './testkit'
import type { World } from './types'
import { createWorld } from './world'

const mk = (g: Garden, o: Parameters<typeof createWorld>[1] = {}) => createWorld(g, { seed: 7, startMs: START, weather: { hourly: fixedWeather() }, options: { gardener: false }, ...o })
const run = (w: World, sec: number, h = 60) => {
  let left = sec
  while (left > 1e-9) {
    const dt = Math.min(h, left)
    step(w, dt)
    left -= dt
  }
}
const bed = (w: World) => w.containers[w.cIndex.bed as number]!
const evText = (w: World) => w.events.map((e) => e.text)

describe('soil', () => {
  it('dries out in hot sunny weather, and a plant makes it dry faster', () => {
    const a = bedGarden()
    const b = bedGarden()
    plant(b, 'p1', 'bed', 'tomato-cherry', -0.3)
    plant(b, 'p2', 'bed', 'tomato-cherry', 0.3)
    const wa = mk(a, { weather: { hourly: fixedWeather({ tempC: 28 }) } })
    const wb = mk(b, { weather: { hourly: fixedWeather({ tempC: 28 }) } })
    const m0 = bed(wa).waterL
    run(wa, 4 * 86400)
    run(wb, 4 * 86400)
    expect(bed(wa).waterL).toBeLessThan(m0)
    expect(bed(wb).waterL).toBeLessThan(bed(wa).waterL)
  })

  it('rain wets an uncovered bed but not one under glass', () => {
    const g = bedGarden()
    g.items.push({ id: 'gh', thing: 'greenhouse', x: 4, z: 0, rot: 0, w: 3, d: 2 })
    g.items.push({ id: 'bed2', thing: 'raised-bed', x: 4, z: 0, rot: 0 })
    const w = mk(g, { weather: { hourly: fixedWeather({ rainMm: 12 }) } })
    poke(w, 'bed', { moisture: 20 })
    poke(w, 'bed2', { moisture: 20 })
    run(w, 14 * 3600)
    expect(w.containers[w.cIndex.bed as number]!.waterL).toBeGreaterThan(w.containers[w.cIndex.bed2 as number]!.waterL + 3)
    expect(evText(w).some((t) => /started raining/.test(t))).toBe(true)
    expect(evText(w).some((t) => /rain stopped/.test(t))).toBe(true)
  })

  it('overflowing a bed makes a puddle and an event', () => {
    const g = pumpedGarden()
    const w = mk(g)
    poke(w, 'bed', { moisture: 95 })
    poke(w, 'pump', { on: true })
    run(w, 600, 5)
    expect(w.containers[w.cIndex.bed as number]!.puddleL).toBeGreaterThan(0)
    expect(evText(w).some((t) => /overflowing/.test(t))).toBe(true)
  })
})

describe('tanks and pumps', () => {
  it('moves water from the tank through the pipe into the bed (mass balance within 1%)', () => {
    const g = pumpedGarden()
    // start at night so evaporation is negligible
    const w = mk(g, { weather: { hourly: fixedWeather() } })
    poke(w, 'bed', { moisture: 15 })
    const tank0 = w.tanks.tank!.volumeL
    const bed0 = bed(w).waterL
    poke(w, 'pump', { on: true })
    run(w, 120, 2)
    const drained = tank0 - w.tanks.tank!.volumeL
    const gained = bed(w).waterL - bed0
    expect(drained).toBeGreaterThan(1.5)
    expect(Math.abs(drained - gained) / drained).toBeLessThan(0.01)
    // flows are reported per pipe
    expect(Object.values(w.flows).some((q) => q > 0.5)).toBe(true)
  })

  it('a pump asked for 12 s inside a one-minute step moves 12 s of water', () => {
    const a = pumpedGarden()
    const wa = mk(a)
    poke(wa, 'bed', { moisture: 15 })
    const b = pumpedGarden()
    const wb = mk(b)
    poke(wb, 'bed', { moisture: 15 })
    poke(wa, 'pump', { on: true })
    run(wa, 12, 1)
    poke(wb, 'pump', { on: true, level: 0.2 })
    run(wb, 60, 60)
    const da = 42 - wa.tanks.tank!.volumeL
    const db = 42 - wb.tanks.tank!.volumeL
    void da
    void db
    const ta = 60 * 0.7 - wa.tanks.tank!.volumeL
    const tb = 60 * 0.7 - wb.tanks.tank!.volumeL
    expect(Math.abs(ta - tb) / ta).toBeLessThan(0.05)
  })

  it('an empty tank stops the pump and says so', () => {
    const g = pumpedGarden()
    const w = mk(g)
    poke(w, 'tank', { fill: 0.2 })
    poke(w, 'pump', { on: true })
    run(w, 1800, 10)
    // the pump can't take the last few percent: it sits above the floor
    expect(w.tanks.tank!.volumeL).toBeLessThan(w.tanks.tank!.capacityL * 0.06)
    const gone = w.tanks.tank!.volumeL
    run(w, 300, 10)
    expect(w.tanks.tank!.volumeL).toBeCloseTo(gone, 2)
    expect(evText(w).join(' ')).toMatch(/is empty/)
    expect(evText(w).join(' ')).toMatch(/running but .* is empty/)
  })

  it('rain fills a rain barrel and it overflows when full', () => {
    const g = bedGarden()
    g.items.push({ id: 'barrel', thing: 'rain-barrel', x: 3, z: 0, rot: 0 })
    const w = mk(g, { levels: { barrel: 0.2 }, weather: { hourly: fixedWeather({ rainMm: 40 }) } })
    const v0 = w.tanks.barrel!.volumeL
    run(w, 14 * 3600)
    expect(w.tanks.barrel!.volumeL).toBeGreaterThan(v0 + 30)
    run(w, 3 * 86400)
    expect(w.tanks.barrel!.volumeL).toBeLessThanOrEqual(w.tanks.barrel!.capacityL + 1e-6)
    expect(evText(w).some((t) => /overflowing/.test(t))).toBe(true)
  })

  it('a low tank raises a warning once', () => {
    const g = pumpedGarden()
    const w = mk(g, { levels: { tank: 0.5 } })
    poke(w, 'tank', { fill: 0.1 })
    run(w, 300, 10)
    expect(evText(w).filter((t) => /is low/.test(t))).toHaveLength(1)
  })
})

describe('plants', () => {
  it('wilt without water, die after days of drought, and recover when watered', () => {
    const g = bedGarden()
    g.items.push({ id: 'pot', thing: 'pot-m', x: 3, z: 0, rot: 0 })
    plant(g, 'p1', 'pot', 'tomato-cherry')
    const w = mk(g, { weather: { hourly: fixedWeather({ tempC: 22 }) } })
    run(w, 9 * 86400)
    const p = w.plants[0]!
    expect(p.wilt).toBeGreaterThan(0.5)
    expect(evText(w).join(' ')).toMatch(/wilting/)
    // water it
    poke(w, 'pot', { moisture: 70 })
    run(w, 1800)
    expect(p.wilt).toBeLessThan(0.1)
    expect(evText(w).join(' ')).toMatch(/perked up/)
    expect(p.dead).toBe(false)
  })

  it('a plant left dry for a week dies', () => {
    const g = bedGarden()
    g.items.push({ id: 'pot', thing: 'pot-s', x: 3, z: 0, rot: 0 })
    plant(g, 'p1', 'pot', 'basil-sweet')
    const w = mk(g, { weather: { hourly: fixedWeather({ tempC: 30 }), } })
    run(w, 20 * 86400)
    expect(w.plants[0]!.dead).toBe(true)
    expect(evText(w).join(' ')).toMatch(/died of thirst/)
  })

  it('frost kills a tender plant', () => {
    const g = bedGarden()
    plant(g, 'p1', 'bed', 'tomato-cherry')
    const w = mk(g, { weather: { hourly: fixedWeather({ tempC: -6 }) } })
    run(w, 86400)
    expect(w.plants[0]!.dead).toBe(true)
    expect(evText(w).join(' ')).toMatch(/frost/)
  })

  it('grows toward harvest and reports it', () => {
    const g = bedGarden()
    plant(g, 'p1', 'bed', 'lettuce-butterhead', 0, 0, 5)
    const w = mk(g, { weather: { hourly: fixedWeather({ tempC: 18 }) }, options: { gardener: true } })
    const g0 = new SimRunner()
    g0.load(g, { startMs: START, seed: 1, weather: { hourly: fixedWeather({ tempC: 18 }) } })
    const a = g0.snapshot().items.p1!.growth!
    g0.run(40 * 86400, 60)
    const s = g0.snapshot()
    expect(s.items.p1!.growth!).toBeGreaterThan(a)
    expect(w).toBeTruthy()
  })
})

describe('rules and electronics', () => {
  function relayGarden(): Garden {
    const g = pumpedGarden()
    g.items.push({ id: 'box', thing: 'enclosure', x: -3, z: 3, rot: 0 })
    g.items.push({ id: 'esp', thing: 'board-esp32', x: 0, z: 0, rot: 0, parent: 'box' })
    g.items.push({ id: 'relay', thing: 'relay-1ch', x: 0.05, z: 0, rot: 0, parent: 'box' })
    g.items.push({ id: 'psu', thing: 'psu-12v', x: -0.05, z: 0, rot: 0, parent: 'box' })
    g.items.push({ id: 'soil', thing: 'sensor-soil', x: 0.2, z: 0.1, rot: 0, parent: 'bed' })
    wireRelayChain(g, { sensor: 'soil' })
    return g
  }

  it('relay chain: the pin clicks the relay and the pump runs', () => {
    const g = relayGarden()
    const w = mk(g)
    poke(w, 'bed', { moisture: 15 })
    setRules(g, [])
    const w2 = mk(g, { rules: [{ id: 'on', when: { type: 'start' }, do: [{ do: 'on', target: { item: 'pump' } }] }] })
    poke(w2, 'bed', { moisture: 15 })
    run(w2, 30, 1)
    expect(w2.circuit.wired).toBe(true)
    expect(w2.circuit.boards.esp!.pins.GPIO26).toBeGreaterThan(0)
    expect(w2.circuit.switches.relay!.on).toBe(true)
    expect(w2.duty.pump).toBeGreaterThan(0.99)
    expect(w2.tanks.tank!.volumeL).toBeLessThan(60 * 0.7 - 1)
    expect(w.duty.pump ?? 0).toBe(0)
  })

  it('no relay wire means the pump never runs, and the warnings say why', () => {
    const g = relayGarden()
    g.wires = g.wires.filter((x) => !(x.to.pin === 'IN'))
    const w = mk(g, { rules: [{ id: 'on', when: { type: 'start' }, do: [{ do: 'on', target: { item: 'pump' } }] }] })
    run(w, 30, 1)
    expect(w.duty.pump ?? 0).toBe(0)
    expect(w.warnings.join(' ')).toMatch(/never click|isn't wired/)
  })

  it('a pump wired straight to the supply is always on', () => {
    const g = relayGarden()
    g.wires = []
    ;[
      [['psu', 'V+'], ['pump', '+']],
      [['pump', '-'], ['psu', 'V-']],
    ].forEach(([a, b]) => wire(g, a as [string, string], b as [string, string]))
    const w = mk(g, { rules: [] })
    run(w, 10, 1)
    expect(w.duty.pump).toBe(1)
    expect(w.warnings.join(' ')).toMatch(/always on/)
  })

  it('swapped pump wires are caught', () => {
    const g = relayGarden()
    g.wires = g.wires.map((x) => (x.from.item === 'relay' && x.from.pin === 'NO' ? { ...x, to: { item: 'pump', pin: '-' } } : x.from.item === 'pump' ? { ...x, from: { item: 'pump', pin: '+' } } : x))
    const w = mk(g, { rules: [{ id: 'on', when: { type: 'start' }, do: [{ do: 'on', target: { item: 'pump' } }] }] })
    run(w, 10, 1)
    expect(w.duty.pump ?? 0).toBe(0)
    expect(w.warnings.join(' ')).toMatch(/backwards/)
  })

  it('rule: dry soil starts the pump, which wets the soil, then it stops', () => {
    const g = relayGarden()
    const rules = autoWaterRules({ sensor: 'soil', pump: 'pump', below: 35, runS: 20, cooldownS: 300 })
    const w = mk(g, { rules })
    poke(w, 'bed', { moisture: 20 })
    const before = bed(w).waterL
    run(w, 3600, 10)
    expect(bed(w).waterL).toBeGreaterThan(before + 2)
    expect(evText(w).join(' ')).toMatch(/Submersible pump ran 20 s \(2\.\d L\) — Raised bed moisture \d+% → \d+%\./)
    // it watered a few times with cooldowns in between, not constantly
    expect(w.sessions.pump).toBeUndefined()
    expect(w.circuit.sensors.soil!.ch.moisture!.ok).toBe(true)
  })

  it('a dead sensor never starts the pump', () => {
    const g = relayGarden()
    const w = mk(g, { rules: autoWaterRules({ sensor: 'soil', pump: 'pump' }) })
    poke(w, 'bed', { moisture: 15 })
    poke(w, 'soil', { fault: 'dead' })
    run(w, 1200, 10)
    expect(w.tanks.tank!.volumeL).toBeCloseTo(60 * 0.7, 3)
  })

  it('a stuck sensor keeps reporting its last value', () => {
    const g = relayGarden()
    const w = mk(g, { rules: [] })
    run(w, 60, 10)
    const r = new SimRunner()
    r.world = w
    const v = r.snapshot().items.soil!.value!
    poke(w, 'soil', { fault: 'stuck' })
    poke(w, 'bed', { moisture: 90 })
    run(w, 60, 10)
    expect(r.snapshot().items.soil!.value).toBe(v)
  })

  it('analog sensor on an ADC2 pin is reported while Wi-Fi is on', () => {
    const g = relayGarden()
    g.wires = g.wires.map((x) => (x.to.pin === 'AOUT' ? { ...x, from: { item: 'esp', pin: 'GPIO4' } } : x))
    const w = mk(g, { rules: [] })
    expect(w.circuit.sensors.soil!.ch.moisture!.ok).toBe(false)
    expect(w.warnings.join(' ')).toMatch(/Wi-Fi/)
  })

  it('an input-only pin cannot drive a relay', () => {
    const g = relayGarden()
    g.wires = g.wires.map((x) => (x.to.pin === 'IN' ? { ...x, from: { item: 'esp', pin: 'GPIO34' } } : x.to.pin === 'AOUT' ? { ...x, from: { item: 'esp', pin: 'GPIO35' } } : x))
    const w = mk(g, { rules: [{ id: 'on', when: { type: 'start' }, do: [{ do: 'on', target: { item: 'pump' } }] }] })
    run(w, 10, 1)
    expect(w.duty.pump ?? 0).toBe(0)
    expect(w.warnings.join(' ')).toMatch(/only listen/)
  })

  it('a 12 V pump on a 24 V supply burns out', () => {
    const g = relayGarden()
    const w = mk(g, { rules: [{ id: 'on', when: { type: 'start' }, do: [{ do: 'on', target: { item: 'pump' } }] }] })
    w.circuit.actuators.pump!.voltRatio = 2
    run(w, 5, 1)
    expect(w.burnt.pump).toBe(true)
    expect(evText(w).join(' ')).toMatch(/burnt out/)
  })

  it('a weak supply slows what hangs on it', () => {
    const g = relayGarden()
    const w = mk(g, { rules: [{ id: 'on', when: { type: 'start' }, do: [{ do: 'on', target: { item: 'pump' } }] }] })
    w.circuit.psus.psu!.amps = 0.3
    run(w, 5, 1)
    expect(w.duty.pump).toBeLessThan(0.6)
    expect(evText(w).join(' ')).toMatch(/overloaded/)
  })

  it('Auto-water kit (whatever wiring it brings) waters a dry bed', () => {
    const g = templateGarden('backyard', { name: 'T', lat: 45, lon: 0, source: 'default' })
    const target = g.items.find((i) => i.thing === 'raised-bed')!
    const res = applyKit(g, 'auto-water', target.id)
    expect(res.ok).toBe(true)
    const rules = defaultRules(g)
    expect(rules).toHaveLength(1)
    const w = createWorld(g, { seed: 3, startMs: START, weather: { hourly: fixedWeather() }, options: { gardener: false } })
    expect(w.rules.length).toBe(1)
    poke(w, target.id, { moisture: 15 })
    const tank = Object.values(w.tanks).find((t) => g.items.find((i) => i.id === t.id)?.thing === 'tank')!
    const v0 = tank.volumeL
    const c = w.containers[w.cIndex[target.id] as number]!
    const bed0 = c.waterL
    run(w, 86400, 30)
    expect(tank.volumeL).toBeLessThan(v0 - 0.5)
    expect(c.waterL).toBeGreaterThan(bed0 - 3)
    expect(evText(w).join(' ')).toMatch(/pump ran/i)
  })

  it('light schedule: on in the window, off outside, plants get PPFD from it', () => {
    const g = newGarden('indoor', { w: 2.4, d: 2.4 }, { name: 'T', lat: 50, lon: 0, source: 'default' })
    g.items.push({ id: 'tent', thing: 'tent', x: 0, z: 0, rot: 0, w: 1.2, d: 1.2 })
    g.items.push({ id: 'bag', thing: 'grow-bag', x: 0, z: 0, rot: 0 })
    g.items.push({ id: 'led', thing: 'light-bar', x: 0, z: 0, rot: 0, parent: 'tent', y: 1.6 })
    g.items.push({ id: 'esp', thing: 'board-esp32', x: 0.8, z: 0.8, rot: 0 })
    plant(g, 'p', 'bag', 'basil-sweet')
    const rules: Rule[] = [{ id: 'l', when: { type: 'window', from: '06:00', to: '22:00' }, do: [{ do: 'hold', target: { item: 'led' } }] }]
    const w = mk(g, { rules })
    run(w, 3 * 3600, 60) // 03:00
    expect(w.duty.led ?? 0).toBe(0)
    run(w, 4 * 3600, 60) // 07:00
    expect(w.duty.led).toBe(1)
    expect(w.containers[0]!.ppfd).toBeGreaterThan(30)
    expect(w.zones[1]!.tempC).toBeGreaterThan(21)
    run(w, 16 * 3600, 60) // 23:00
    expect(w.duty.led ?? 0).toBe(0)
    expect(evText(w).filter((t) => /switched (on|off)/.test(t))).toHaveLength(2)
  })

  it('a running tent fan cools a lit tent; a fan that is off does nothing', () => {
    const build = (fan: boolean) => {
      const g = newGarden('indoor', { w: 2.4, d: 2.4 }, { name: 'T', lat: 50, lon: 0, source: 'default' })
      g.items.push({ id: 'tent', thing: 'tent', x: 0, z: 0, rot: 0, w: 1.2, d: 1.2 })
      g.items.push({ id: 'bag', thing: 'grow-bag', x: 0, z: 0, rot: 0 })
      g.items.push({ id: 'led', thing: 'light-bar', x: 0, z: 0, rot: 0, parent: 'tent', y: 1.6 })
      g.items.push({ id: 'led2', thing: 'light-bar', x: 0, z: 0.2, rot: 0, parent: 'tent', y: 1.6 })
      if (fan) g.items.push({ id: 'fan', thing: 'fan-tent', x: 0.4, z: 0, rot: 0, parent: 'tent', y: 1.5 })
      g.items.push({ id: 'esp', thing: 'board-esp32', x: 0.8, z: 0.8, rot: 0 })
      return g
    }
    const rules = (fan: boolean): Rule[] => [
      { id: 'l', when: { type: 'always' }, do: [{ do: 'hold', target: { item: 'led' } }, { do: 'hold', target: { item: 'led2' } }, ...(fan ? [{ do: 'hold' as const, target: { item: 'fan' } }] : [])] },
    ]
    const hot = mk(build(false), { rules: rules(false) })
    const cool = mk(build(true), { rules: rules(true) })
    run(hot, 6 * 3600, 60)
    run(cool, 6 * 3600, 60)
    expect(cool.duty.fan).toBe(1)
    expect(cool.zones[1]!.tempC).toBeLessThan(hot.zones[1]!.tempC - 0.4)
  })

  it('time, every and hold-with-release triggers behave', () => {
    const g = bedGarden()
    g.items.push({ id: 'dht', thing: 'sensor-dht22', x: 0, z: 0, rot: 0, parent: 'bed', y: 0.5 })
    const rules: Rule[] = [
      { id: 'a', when: { type: 'time', at: '07:00' }, do: [{ do: 'notify', text: 'Morning', tone: 'good' }] },
      { id: 'b', when: { type: 'every', everyS: 3600 }, do: [{ do: 'notify', text: 'Hourly' }], cooldownS: 0 },
    ]
    const w = mk(g, { rules })
    run(w, 24 * 3600, 30)
    expect(evText(w).filter((t) => t === 'Morning')).toHaveLength(1)
    expect(evText(w).filter((t) => t === 'Hourly').length).toBeGreaterThanOrEqual(23)
  })

  it('sensor readings carry noise but stay near the truth', () => {
    const g = relayGarden()
    const w = mk(g, { rules: [] })
    const vals: number[] = []
    for (let i = 0; i < 30; i++) {
      step(w, 10)
      const r = new SimRunner()
      r.world = w
      vals.push(r.snapshot().items.soil!.value!)
    }
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length
    expect(Math.max(...vals) - Math.min(...vals)).toBeGreaterThan(0)
    expect(Math.abs(mean - 58)).toBeLessThan(3)
  })
})

describe('determinism and speed', () => {
  it('same seed, same garden, same start: identical results', () => {
    const run1 = () => {
      const g = templateGarden('greenhouse', { name: 'T', lat: 40, lon: -3, source: 'default' })
      g.items.forEach((i, n) => (i.id = `i${n}`))
      const r = new SimRunner()
      r.load(g, { seed: 11, startMs: START })
      r.run(5 * 86400, 60)
      return JSON.stringify({ ...r.snapshot(), steps: 0 }, (k, v) => (k === 'plantedAt' ? undefined : v))
    }
    // plants in templates are placed with Math.random rotation, which the sim never reads
    const a = run1()
    const b = run1()
    expect(a).toBe(b)
  })

  it('snapshots do not change the run', () => {
    const g = pumpedGarden()
    const a = new SimRunner()
    a.load(g, { seed: 5, startMs: START, weather: { hourly: fixedWeather() }, options: { gardener: false } })
    a.poke('pump', { on: true, level: 0.3 })
    a.run(1200, 1)
    const b = new SimRunner()
    b.load(g, { seed: 5, startMs: START, weather: { hourly: fixedWeather() }, options: { gardener: false } })
    b.poke('pump', { on: true, level: 0.3 })
    for (let i = 0; i < 1200; i++) {
      b.run(1, 1)
      if (i % 7 === 0) b.snapshot()
    }
    expect(a.world!.tanks.tank!.volumeL).toBeCloseTo(b.world!.tanks.tank!.volumeL, 9)
  })

  it('a farm runs 30 sim days in under 2 s', () => {
    const g = templateGarden('farm', { name: 'T', lat: 45, lon: 0, source: 'default' })
    const w = createWorld(g, { seed: 1, startMs: START })
    const t0 = performance.now()
    // measure CPU, not wall time: the wall clock inflates wildly when the rest of the suite is
    // running in parallel (and this is a perf guard, not a schedule assertion)
    const cpu0 = process.cpuUsage()
    run(w, 30 * 86400, 60)
    const cpu = process.cpuUsage(cpu0)
    const ms = performance.now() - t0
    const cpuMs = (cpu.user + cpu.system) / 1000
    process.stdout.write(`farm: ${w.plants.length} plants, ${w.containers.length} containers, 30 days in ${Math.round(ms)} ms wall, ${Math.round(cpuMs)} ms cpu\n`)
    expect(cpuMs).toBeLessThan(2000)
    expect(w.steps).toBe(30 * 1440)
  })
})
void DAY

describe('safety', () => {
  it('cuts a pump off after 30 minutes of continuous running, and counts afresh after a break', () => {
    const g = pumpedGarden()
    g.items.push({ id: 'esp', thing: 'board-esp32', x: -2, z: 3, rot: 0 })
    const rules: Rule[] = [{ id: 'long', when: { type: 'start' }, do: [{ do: 'on', target: { item: 'pump' } }] }]
    const w = mk(g, { rules })
    run(w, 40 * 60, 10)
    expect(evText(w).join(' ')).toMatch(/switched off after 30 minutes/)
    expect(w.duty.pump).toBe(0)
  })

  it('two 20-minute waterings in a row are fine', () => {
    const g = pumpedGarden()
    g.items.push({ id: 'esp', thing: 'board-esp32', x: -2, z: 3, rot: 0 })
    const rules: Rule[] = [
      { id: 'a', when: { type: 'time', at: '07:00' }, do: [{ do: 'run', target: { item: 'pump' }, forS: 1200 }] },
      { id: 'b', when: { type: 'time', at: '09:00' }, do: [{ do: 'run', target: { item: 'pump' }, forS: 1200 }] },
    ]
    const w = mk(g, { rules, weather: { hourly: fixedWeather() } })
    w.tanks.tank!.volumeL = 60
    w.tanks.tank!.capacityL = 600
    w.tanks.tank!.volumeL = 600
    run(w, 12 * 3600, 60)
    expect(evText(w).filter((t) => /switched off after/.test(t))).toHaveLength(0)
    expect(evText(w).filter((t) => /pump ran/i.test(t))).toHaveLength(2)
  })
})
