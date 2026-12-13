import { describe, expect, it } from 'vitest'
import '@/catalog/smart'
import { newGarden } from '@/model/garden'
import { validateGarden } from './validate'
import { parseRequest, runActions } from './agent'

const garden = () => {
  const g = newGarden('backyard', { w: 10, d: 8 })
  g.items.push({ id: 'bed', thing: 'raised-bed', x: 0, z: 0, rot: 0 }, { id: 'tent', thing: 'tent', x: 3, z: 2, rot: 0, w: 1.2, d: 1.2 })
  return g
}

describe('agent: plain requests become real edits', () => {
  it('"automate watering for this bed" builds a tank, pump, pipe and brain, and reports on it', () => {
    const g = garden()
    const { actions } = parseRequest('Add an automatic watering system to this garden bed', { garden: g, selected: 'bed' })
    expect(actions).toEqual([{ type: 'AUTOMATE_WATERING', target: 'bed' }])
    const r = runActions(g, actions)
    expect(r.ok).toBe(true)
    expect(g.items.some((i) => i.thing === 'pump-submersible')).toBe(true)
    expect(g.items.some((i) => i.thing === 'tank')).toBe(true)
    expect(g.pipes.length).toBeGreaterThan(0)
    expect(r.say).toMatch(/\w/)
    // everything the kit built is valid: no part in the wrong place, nothing orphaned
    expect(validateGarden(g).filter((f) => f.level === 'problem')).toEqual([])
  })

  it('"two lights in this tent" adds two powered lights', () => {
    const g = garden()
    const { actions } = parseRequest('I want two lights in this tent', { garden: g, selected: 'tent' })
    expect(actions).toEqual([{ type: 'ADD_LIGHT', target: 'tent', count: 2 }])
    const r = runActions(g, actions)
    expect(g.items.filter((i) => i.thing === 'light-bar').length).toBeGreaterThanOrEqual(2)
    expect(g.items.some((i) => i.thing.startsWith('board-'))).toBe(true)
    expect(r.ok).toBe(true)
  })

  it('"put a pump here" with a tank selected puts a pump in the tank', () => {
    const g = garden()
    g.items.push({ id: 'tank', thing: 'tank', x: -3, z: 0, rot: 0 })
    const { actions } = parseRequest('Put a pump here', { garden: g, selected: 'tank' })
    const r = runActions(g, actions)
    expect(r.ok).toBe(true)
    expect(g.items.filter((i) => i.thing === 'pump-submersible' && i.parent === 'tank')).toHaveLength(1)
    // the pump has no pipe and no controller: the agent says so
    expect(r.say).toMatch(/not piped|no power|controller/i)
  })

  it('a pump with no water source is refused in plain words', () => {
    const g = newGarden('backyard', { w: 10, d: 8 })
    const r = runActions(g, [{ type: 'ADD_PUMP' }])
    expect(r.ok).toBe(false)
    expect(r.say).toMatch(/tank/i)
  })

  it('refuses nonsense connections and unknown requests', () => {
    const g = garden()
    g.items.push({ id: 'l', thing: 'tank', x: -3, z: 0, rot: 0 })
    expect(runActions(g, [{ type: 'CONNECT_OBJECTS', from: 'bed', to: 'tent' }]).ok).toBe(false)
    expect(parseRequest('sing me a song', { garden: g }).reply).toMatch(/didn’t catch/)
  })

  it('moves, turns, removes', () => {
    const g = garden()
    expect(runActions(g, [{ type: 'MOVE_OBJECT', id: 'bed', x: 2, z: 1 }, { type: 'ROTATE_OBJECT', id: 'bed', rot: 1 }]).ok).toBe(true)
    expect(g.items.find((i) => i.id === 'bed')).toMatchObject({ x: 2, z: 1, rot: 1 })
    runActions(g, [{ type: 'REMOVE_OBJECT', id: 'bed' }])
    expect(g.items.find((i) => i.id === 'bed')).toBeUndefined()
  })
})
