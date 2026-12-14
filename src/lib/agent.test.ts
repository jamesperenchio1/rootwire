import { describe, expect, it } from 'vitest'
import '@/catalog/smart'
import { newGarden } from '@/model/garden'
import { validateGarden } from './validate'
import { parseRequest, runActions, sanitizeActions } from './agent'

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

  it('builds a whole tent from one sentence', () => {
    const g = newGarden('backyard', { w: 12, d: 10 })
    const text = 'I want a 4x4 grow tent with 4 plants, two lights, a DWC setup, a trellis, a fan, temperature/humidity sensors'
    const { actions } = parseRequest(text, { garden: g })
    expect(actions).toHaveLength(1)
    expect(actions[0]).toMatchObject({ type: 'BUILD_TENT', config: { size: 1.2, plants: 4, lights: 2, fans: 1, method: 'dwc', trellis: true, airSensor: true } })
    const r = runActions(g, actions)
    expect(r.ok).toBe(true)
    const n = (t: string) => g.items.filter((i) => i.thing === t).length
    expect([n('tent'), n('plant'), n('light-bar'), n('fan-tent'), n('net-trellis')]).toEqual([1, 4, 2, 1, 1])
    expect(r.say).toMatch(/grow tent/)
  })

  it('runs a quick start and resizes the selected tent', () => {
    const g = garden()
    expect(parseRequest('set up a balcony herb garden', { garden: g }).actions).toEqual([{ type: 'QUICK_START', id: 'herb-balcony' }])
    const big = parseRequest('make this tent huge', { garden: g, selected: 'tent' }).actions
    expect(big).toEqual([{ type: 'RESIZE_OBJECT', id: 'tent', scale: 2 }])
    runActions(g, big)
    expect(g.items.find((i) => i.id === 'tent')!.w).toBeCloseTo(2.4, 1)
  })
})

describe('model output is checked before it runs', () => {
  it('drops unknown types, ids and catalog entries and clamps numbers', async () => {
    const { sanitizeActions } = await import('./agent')
    const g = newGarden('backyard', { w: 12, d: 10 })
    g.items.push({ id: 'bed', thing: 'raised-bed', x: 0, z: 0, rot: 0 })
    const out = sanitizeActions(
      [
        { type: 'DROP_TABLE' },
        { type: 'REMOVE_OBJECT', id: 'nope' },
        { type: 'REMOVE_OBJECT', id: 'bed' },
        { type: 'ADD_OBJECT', thing: 'not-a-thing' },
        { type: 'MOVE_OBJECT', id: 'bed', x: 99999, z: 1 },
        { type: 'BUILD_TENT', config: { size: 50, method: 'evil', plants: 3 } },
      ],
      g,
    )
    expect(out).toEqual([
      { type: 'REMOVE_OBJECT', id: 'bed' },
      { type: 'MOVE_OBJECT', id: 'bed', x: 200, z: 1 },
      { type: 'BUILD_TENT', config: { size: 6, plants: 3 } },
    ])
  })
})

describe('BUILD_HYDRO', () => {
  it('places a hydroponic system the assistant asks for', async () => {
    const g = newGarden('indoor', { w: 6, d: 4 })
    const rep = runActions(g, sanitizeActions([{ type: 'BUILD_HYDRO', method: 'nft', config: { sites: 12, rows: 2 } }], g))
    expect(g.items.length).toBeGreaterThan(5)
    expect(g.pipes.length).toBeGreaterThan(0)
    expect(JSON.stringify(rep)).not.toContain('"ok":false')
  })
  it('drops an unknown method', () => {
    const g = newGarden('indoor', { w: 6, d: 4 })
    expect(sanitizeActions([{ type: 'BUILD_HYDRO', method: 'nope' }], g)).toHaveLength(0)
  })
})
