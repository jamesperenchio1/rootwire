import { describe, expect, it } from 'vitest'
import { pumpedGarden } from '@/engine/testkit'
import { describeRule } from './say'
import { parseRule } from './english'

function rig() {
  const g = pumpedGarden()
  g.items.push({ id: 'esp', thing: 'board-esp32', x: -3, z: 3.6, rot: 0 })
  g.items.push({ id: 'probe', thing: 'sensor-ph', x: 0.1, z: 0.1, rot: 0, parent: 'tank', y: 0.1 })
  g.items.push({ id: 'down', thing: 'doser-ph-down', x: -2.4, z: 2.2, rot: 0 })
  g.items.push({ id: 'light', thing: 'light-bar', x: 0, z: 0, rot: 0 })
  return g
}

describe('plain-English rules', () => {
  const g = rig()
  it('turns the pH example into a rule that doses and waits', () => {
    const r = parseRule(g, 'If pH is above 6.2, dose pH down for 3 seconds', 'esp')
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.rule.when).toMatchObject({ type: 'sensor', op: '>', value: 6.2, sensor: { item: 'probe', channel: 'ph' } })
    expect(r.rule.do[0]).toMatchObject({ do: 'run', target: { item: 'down' }, forS: 3 })
    expect(r.rule.cooldownS).toBe(1800)
    expect(describeRule(g, r.rule)).toMatch(/6\.2/)
  })
  it('understands below, minutes and an explicit wait', () => {
    const r = parseRule(g, 'when the ph drops below 5.5 run the pump for 2 minutes, wait 1 hour', 'esp')
    expect(r.ok && r.rule.when).toMatchObject({ op: '<', value: 5.5 })
    expect(r.ok && r.rule.cooldownS).toBe(3600)
  })
  it('reads times of day, intervals and windows', () => {
    const t = parseRule(g, 'every day at 7:30am run the pump for 90 seconds')
    expect(t.ok && t.rule.when).toEqual({ type: 'time', at: '07:30' })
    expect(t.ok && t.rule.do[0]).toMatchObject({ forS: 90 })
    const e = parseRule(g, 'every 6 hours run the pump for 20 seconds')
    expect(e.ok && e.rule.when).toEqual({ type: 'every', everyS: 21600 })
    const w = parseRule(g, 'keep the light on from 6am to 10pm')
    expect(w.ok && w.rule.when).toEqual({ type: 'window', from: '06:00', to: '22:00' })
    expect(w.ok && w.rule.do[0]).toMatchObject({ do: 'hold', target: { item: 'light' } })
  })
  it('says what it did not follow', () => {
    expect(parseRule(g, 'make it nice').ok).toBe(false)
    const none = parseRule(g, 'if the humidity is above 80 run the pump')
    expect(none.ok).toBe(false)
  })
  it('can warn instead of switching', () => {
    const r = parseRule(g, 'when the ph is above 7 warn me', 'esp')
    expect(r.ok && r.rule.do[0]).toMatchObject({ do: 'notify' })
  })
})
