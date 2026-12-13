import { describe, expect, it } from 'vitest'
import '@/catalog/smart'
import { newGarden } from '@/model/garden'
import { parseRequest, runActions } from './agent'
import { validateGarden } from './validate'
import { needsSupport, supportProblem, tiePlants, untiePlant } from './support'

const bed = () => {
  const g = newGarden('backyard', { w: 10, d: 8 })
  g.items.push({ id: 'bed', thing: 'raised-bed', x: 0, z: 0, rot: 0 })
  g.items.push({ id: 'tom', thing: 'plant', plantId: 'tomato-cherry', parent: 'bed', x: 0, z: 0, rot: 0 })
  g.items.push({ id: 'let', thing: 'plant', plantId: 'lettuce-butterhead', parent: 'bed', x: 0.3, z: 0, rot: 0 })
  return g
}

describe('plant supports', () => {
  it('knows which plants need one', () => {
    expect(needsSupport('tomato-cherry')).toBe(true)
    expect(needsSupport('lettuce-butterhead')).toBe(false)
  })

  it('warns that a climbing plant has nothing to climb, then clears once it is tied', () => {
    const g = bed()
    expect(supportProblem(g, g.items.find((i) => i.id === 'tom')!)).toMatch(/nothing to climb/)
    expect(validateGarden(g).some((f) => f.id === 'plant:support:tom')).toBe(true)
    const r = runActions(g, parseRequest('add a trellis', { garden: g, selected: 'bed' }).actions)
    expect(r.ok).toBe(true)
    const tom = g.items.find((i) => i.id === 'tom')!
    expect(tom.params?.supportId).toBeTruthy()
    expect(Number(tom.params?.ties)).toBeGreaterThanOrEqual(2)
    expect(g.items.find((i) => i.id === 'let')?.params).toBeUndefined()
    expect(validateGarden(g).some((f) => f.id.startsWith('plant:support'))).toBe(false)
  })

  it('says when a trellis is too far away, or gone', () => {
    const g = bed()
    g.items.push({ id: 'far', thing: 'trellis', x: 4, z: 3, rot: 0 })
    const tom = g.items.find((i) => i.id === 'tom')!
    tom.params = { supportId: 'far', ties: 3 }
    expect(supportProblem(g, tom)).toMatch(/too far/)
    g.items = g.items.filter((i) => i.id !== 'far')
    expect(supportProblem(g, tom)).toMatch(/gone/)
  })

  it('a net trellis trains as a screen of green, and a plant can be untied', () => {
    const g = bed()
    runActions(g, [{ type: 'ADD_TRELLIS', target: 'bed', net: true }])
    const tom = g.items.find((i) => i.id === 'tom')!
    expect(tom.params?.training).toBe('scrog')
    untiePlant(g, 'tom')
    expect(tom.params).toBeUndefined()
    const sup = g.items.find((i) => i.thing === 'net-trellis')!
    expect(tiePlants(g, sup.id, 'vertical')).toBe(1)
  })
})
