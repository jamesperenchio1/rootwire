import { describe, expect, it } from 'vitest'
import { type Lamp, ppfdAt, lightStats } from './lightmap'

const lamp = (x = 0, z = 0, y = 1, flux = 500): Lamp => ({ id: 'l', x, y, z, flux })

describe('ppfdAt', () => {
  it('is brightest straight under the lamp and falls away to the side', () => {
    const l = [lamp()]
    const under = ppfdAt(l, 0, 0, 0)
    expect(under).toBeGreaterThan(ppfdAt(l, 0.5, 0, 0))
    expect(ppfdAt(l, 0.5, 0, 0)).toBeGreaterThan(ppfdAt(l, 1.5, 0, 0))
  })
  it('hanging the lamp higher dims the middle and spreads the light', () => {
    const low = [lamp(0, 0, 0.5)]
    const high = [lamp(0, 0, 1.5)]
    expect(ppfdAt(low, 0, 0, 0)).toBeGreaterThan(ppfdAt(high, 0, 0, 0))
    // and the share that lands far to the side grows
    expect(ppfdAt(high, 1, 0, 0) / ppfdAt(high, 0, 0, 0)).toBeGreaterThan(ppfdAt(low, 1, 0, 0) / ppfdAt(low, 0, 0, 0))
  })
  it('conserves the light: all the flux lands on a big enough canopy', () => {
    const l = [lamp(0, 0, 1, 600)]
    // integrate over a wide square at 1 cm cells would be slow; 5 cm is plenty
    let sum = 0
    const step = 0.05
    for (let x = -12; x <= 12; x += step) for (let z = -12; z <= 12; z += step) sum += ppfdAt(l, x, 0, z) * step * step
    expect(sum / 600).toBeGreaterThan(0.97)
    expect(sum / 600).toBeLessThan(1.03)
  })
  it('two lamps add; a lamp below the canopy adds nothing', () => {
    const a = lamp(-0.5)
    const b = lamp(0.5)
    expect(ppfdAt([a, b], 0, 0, 0)).toBeCloseTo(ppfdAt([a], 0, 0, 0) + ppfdAt([b], 0, 0, 0), 6)
    expect(ppfdAt([lamp(0, 0, -0.5)], 0, 0, 0)).toBe(0)
  })
})

describe('lightStats', () => {
  it('finds dead corners under one lamp in a big tent, fewer with two', () => {
    const rect = { x0: -1, x1: 1, z0: -1, z1: 1 }
    const one = lightStats([lamp(0, 0, 0.8, 1600)], 0.2, rect, 150)
    const four = lightStats([lamp(-0.5, -0.5, 0.8, 400), lamp(0.5, -0.5, 0.8, 400), lamp(-0.5, 0.5, 0.8, 400), lamp(0.5, 0.5, 0.8, 400)], 0.2, rect, 150)
    expect(one.deadShare).toBeGreaterThan(four.deadShare)
    expect(four.evenness).toBeGreaterThan(one.evenness)
  })
})
