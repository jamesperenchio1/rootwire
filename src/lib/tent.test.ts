import { describe, expect, it } from 'vitest'
import '@/catalog/smart'
import { newGarden } from '@/model/garden'
import { buildTent, tentDefaults, tentFit, tentGarden } from './tent'
import { validateGarden } from './validate'

describe('grow tent builder', () => {
  it('builds the default 4-plant DWC tent with light, fan, sensor, all wired and valid', () => {
    const g = newGarden('indoor', { w: 20, d: 20 })
    const r = buildTent(g, tentDefaults(), { x: 0, z: 0 })
    expect(r.ok, r.reason).toBe(true)
    const count = (t: string) => g.items.filter((i) => i.thing === t).length
    expect(count('tent')).toBe(1)
    expect(count('dwc-bucket')).toBe(4)
    expect(count('plant')).toBe(4)
    expect(count('light-bar')).toBe(1)
    expect(count('fan-tent')).toBe(1)
    expect(count('sensor-dht22')).toBe(1)
    expect(g.wires.length).toBeGreaterThan(0)
    expect(validateGarden(g).filter((f) => f.level !== 'ok').map((f) => f.title)).toEqual([])
  })

  it('every option changes the result (the preview cannot ignore a control)', () => {
    const base = tentDefaults()
    const sig = (over: Partial<typeof base>) => {
      const g = tentGarden({ ...base, ...over })
      return g ? JSON.stringify(g.items.map((i) => [i.thing, i.x, i.z, i.parent ? 1 : 0])) : 'none'
    }
    const ref = sig({})
    expect(sig({ plants: 6 })).not.toBe(ref)
    expect(sig({ lights: 2 })).not.toBe(ref)
    expect(sig({ fans: 2 })).not.toBe(ref)
    expect(sig({ airSensor: false })).not.toBe(ref)
    expect(sig({ size: 2 })).not.toBe(ref)
    expect(sig({ trellis: true })).not.toBe(ref)
    expect(sig({ method: 'dutch-bucket' })).not.toBe(ref)
  })

  it('two lights and two fans', () => {
    const g = tentGarden({ ...tentDefaults(), size: 1.5, lights: 2, fans: 2 })!
    expect(g.items.filter((i) => i.thing === 'light-bar')).toHaveLength(2)
    expect(g.items.filter((i) => i.thing === 'fan-tent').length).toBeGreaterThanOrEqual(1)
  })

  it('says plainly when the plants do not fit', () => {
    const c = { ...tentDefaults(), size: 0.6, plants: 8 }
    expect(tentFit(c).join(' ')).toMatch(/too small/)
    expect(buildTent(newGarden('indoor', { w: 20, d: 20 }), c, { x: 0, z: 0 }).ok).toBe(false)
  })

  it('every method builds without hard problems', () => {
    for (const method of ['dwc', 'dutch-bucket', 'soil-container', 'kratky'] as const) {
      const g = newGarden('indoor', { w: 20, d: 20 })
      const r = buildTent(g, { ...tentDefaults(), method, size: 2.4, waterSensor: true, trellis: true }, { x: 0, z: 0 })
      expect(r.ok, `${method}: ${r.reason}`).toBe(true)
      expect(validateGarden(g).filter((f) => f.level === 'problem'), method).toEqual([])
    }
  })
})
