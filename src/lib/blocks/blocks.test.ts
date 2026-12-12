import { describe, expect, it } from 'vitest'
import '@/catalog/smart'
import { autoWaterRules, defaultRules, lightRules, type Rule, watchTankRules } from '@/engine/rules'
import { applyKit } from '@/lib/kits'
import { type Garden, newGarden } from '@/model/garden'
import { fromRules } from './fromRules'
import { partsOf } from './parts'
import { loadProgram, saveProgram } from './program'
import { RECIPES, similarRule } from './recipes'
import { describeRule } from './say'
import { toRules } from './toRules'
import { validate } from './validate'

function kitGarden(): Garden {
  const g = newGarden('backyard', { w: 8, d: 6 })
  g.items.push({ id: 'bed', thing: 'raised-bed', x: 0, z: 0, rot: 0 })
  applyKit(g, 'auto-water', 'bed')
  return g
}
const strip = (r: Rule[]) => JSON.parse(JSON.stringify(r)) as Rule[]
const round = (rules: Rule[], g?: Garden) => toRules(fromRules(rules, { garden: g })).rules

describe('toRules / fromRules round trip, one rule per block type', () => {
  const S = { item: 'soil1', channel: 'moisture' }
  const T = { item: 'pump1' }
  const cases: Record<string, Rule> = {
    'when sensor + run + cooldown': { id: 'a', name: 'Water', when: { type: 'sensor', sensor: S, op: '<', value: 30 }, do: [{ do: 'run', target: T, forS: 10 }], cooldownS: 600 },
    'every day at': { id: 'b', when: { type: 'time', at: '07:05' }, do: [{ do: 'run', target: T, forS: 120 }] },
    'weekdays': { id: 'b2', when: { type: 'time', at: '07:00', days: [1, 2, 3, 4, 5] }, do: [{ do: 'on', target: T }] },
    'odd days kept': { id: 'b3', when: { type: 'time', at: '07:00', days: [1, 3] }, do: [{ do: 'off', target: T }] },
    'every n': { id: 'c', when: { type: 'every', everyS: 600 }, do: [{ do: 'notify', text: 'Hi', tone: 'good' }] },
    'every hours': { id: 'c2', when: { type: 'every', everyS: 7200 }, do: [{ do: 'notify', text: 'Hi', tone: 'info' }], cooldownS: 21600 },
    'window + hold': { id: 'd', when: { type: 'window', from: '06:00', to: '22:00' }, do: [{ do: 'hold', target: { item: 'light1' } }] },
    'start': { id: 'e', when: { type: 'start' }, do: [{ do: 'on', target: T, level: 0.5 }] },
    'always': { id: 'f', when: { type: 'always' }, do: [{ do: 'hold', target: T, level: 0.7, maxRunS: 100 }] },
    'checks: sensor, time, not, any': {
      id: 'g',
      when: { type: 'start' },
      if: [
        { kind: 'sensor', sensor: { item: 'dht1', channel: 'temperature' }, op: '>', value: 5 },
        { kind: 'time', from: '06:00', to: '22:00' },
        { kind: 'not', cond: { kind: 'sensor', sensor: S, op: '>=', value: 90 } },
        { kind: 'any', conds: [{ kind: 'time', from: '01:00', to: '02:00' }, { kind: 'sensor', sensor: S, op: '!=', value: 3 }] },
      ],
      do: [{ do: 'run', target: T, forS: 30, level: 0.5, maxRunS: 60 }],
    },
    'hold with band': { id: 'h', when: { type: 'sensor', sensor: { item: 'dht1', channel: 'temperature' }, op: '>', value: 28, release: 25 }, do: [{ do: 'hold', target: { item: 'fan' } }] },
    'hold without band': { id: 'h2', when: { type: 'sensor', sensor: S, op: '<', value: 30 }, do: [{ do: 'hold', target: T }] },
    'disabled': { id: 'i', enabled: false, when: { type: 'start' }, do: [{ do: 'on', target: T }] },
    'many actions': { id: 'j', when: { type: 'start' }, do: [{ do: 'notify', text: 'x', tone: 'warn' }, { do: 'run', target: T, forS: 5 }, { do: 'off', target: { item: 'light1' } }] },
  }
  for (const [name, rule] of Object.entries(cases))
    it(name, () => {
      expect(strip(round([rule]))).toEqual(strip([rule]))
    })
  it('keeps order and uses the block id when a rule has none', () => {
    const ws = fromRules([cases['every day at'] as Rule, cases['start'] as Rule])
    const r = toRules(ws).rules
    expect(r.map((x) => x.id)).toEqual(['b', 'e'])
    const bare = toRules({ blocks: { blocks: [{ type: 'rw_when_start', id: 'xyz', next: { block: { type: 'rw_turn', fields: { TARGET: 'p', STATE: 'on' } } } }] } })
    expect(bare.rules[0]?.id).toBe('rule:xyz')
  })
  it('a sensor hold gets a gap so it does not flicker', () => {
    const ws = fromRules([cases['hold without band'] as Rule])
    ;(ws.blocks?.blocks[0]?.next?.block as { data?: string }).data = undefined
    const r = toRules(ws).rules[0]
    expect(r?.when).toMatchObject({ op: '<', value: 30, release: 33 })
  })
})

describe('toRules reports what it skips', () => {
  const doBlock = { type: 'rw_turn', fields: { TARGET: 'p', STATE: 'on' } }
  it('loose blocks, advanced blocks, empty whens, checks below actions, blanks', () => {
    const ws = {
      blocks: {
        blocks: [
          { type: 'rw_run', x: 0, y: 0, fields: { TARGET: 'p', N: 5, UNIT: 's' } },
          { type: 'controls_if', x: 0, y: 100 },
          { type: 'rw_when_start', x: 0, y: 200 },
          { type: 'rw_when_start', x: 0, y: 300, next: { block: { ...doBlock, next: { block: { type: 'rw_and_time', fields: { FH: '1', FM: '0', TH: '2', TM: '0' }, next: { block: { type: 'controls_if' } } } } } } },
          { type: 'rw_when_sensor', x: 0, y: 400, fields: { SENSOR: '', OP: '<', VALUE: 1 }, next: { block: doBlock } },
        ],
      },
    }
    const r = toRules(ws)
    expect(r.rules).toHaveLength(2)
    const kinds = r.issues.map((i) => i.kind)
    for (const k of ['loose', 'advanced', 'empty', 'order', 'blank']) expect(kinds).toContain(k)
    expect(r.rules[0]?.if).toHaveLength(1)
  })
  it('a disabled action is skipped', () => {
    const ws = { blocks: { blocks: [{ type: 'rw_when_start', next: { block: { ...doBlock, enabled: false, next: { block: { type: 'rw_notify', fields: { TEXT: 'hi', TONE: 'info' } } } } } }] } }
    expect(toRules(ws).rules[0]?.do).toHaveLength(1)
  })
})

describe('kit rules appear as blocks', () => {
  it('defaultRules of an auto-water kit round trip and are read back in words', () => {
    const g = kitGarden()
    const rules = defaultRules(g)
    expect(rules.length).toBeGreaterThan(0)
    expect(strip(round(rules, g))).toEqual(strip(rules).map((r) => ({ ...r })))
    const text = describeRule(g, rules[0] as Rule)
    expect(text).toMatch(/^When soil in .* is below 35%, the .* runs for \d+/)
  })
  it('light and tank kits too', () => {
    const rs = [...lightRules({ light: 'l1' }), ...watchTankRules({ level: 'lv', float: 'fl' }), ...autoWaterRules({ sensor: 's', pump: 'p' })]
    expect(strip(round(rs))).toEqual(strip(rs))
  })
  it('loadProgram seeds from kit defaults, saveProgram stores workspace and rules', () => {
    const g = kitGarden()
    const board = g.items.find((i) => i.thing.startsWith('board-'))!
    const lp = loadProgram(g, board.id)
    expect(lp.seeded).toBe(true)
    const { rules } = toRules(lp.workspace, { boardId: board.id })
    expect(rules.length).toBe(defaultRules(g).length)
    saveProgram(g, board.id, lp.workspace, rules, lp.remainder)
    const stored = g.program.blocks[board.id] as { workspace: unknown; rules: Rule[] }
    expect(stored.workspace).toBeTruthy()
    expect(stored.rules[0]?.board).toBe(board.id)
    expect(loadProgram(g, board.id).seeded).toBe(false)
  })
})

describe('recipes', () => {
  it('every recipe works on a garden with the parts, and says what is missing otherwise', () => {
    const g = kitGarden()
    const board = g.items.find((i) => i.thing.startsWith('board-'))!
    const water = RECIPES.find((r) => r.id === 'water-when-dry')!.build(g, board.id)
    expect(water.ok).toBe(true)
    expect(water.rules[0]?.when).toMatchObject({ type: 'sensor', op: '<', value: 30 })
    const parts = partsOf(g)
    expect(parts.actuators.some((a) => a.item === (water.rules[0]?.do[0] as { target: { item: string } }).target.item)).toBe(true)
    for (const r of RECIPES) {
      const res = r.build(g, board.id)
      if (res.ok) {
        expect(res.rules.length).toBeGreaterThan(0)
        const back = toRules(fromRules(res.rules, { garden: g }))
        expect(back.issues).toEqual([])
        expect(back.rules).toHaveLength(res.rules.length)
        for (const rule of res.rules) for (const a of rule.do) if (a.do !== 'notify') expect(g.items.some((i) => i.id === a.target.item)).toBe(true)
      } else expect(res.missing).toMatch(/Needs/)
    }
    expect(RECIPES.find((r) => r.id === 'lights-timer')!.build(g).ok).toBe(false)
    expect(RECIPES.find((r) => r.id === 'lights-timer')!.build(g).kit?.id).toBe('light')
    expect(RECIPES.find((r) => r.id === 'fan-hot')!.build(g).ok).toBe(false)
  })
  it('spots a rule that already does the same job', () => {
    const g = kitGarden()
    const mine = defaultRules(g)
    const again = RECIPES.find((r) => r.id === 'water-when-dry')!.build(g).rules[0] as Rule
    expect(similarRule(g, mine, again)).toBe(0)
    const light = lightRules({ light: 'x' })[0] as Rule
    expect(similarRule(g, mine, light)).toBe(-1)
  })
  it('an empty garden offers kits where it can', () => {
    const g = newGarden('backyard', { w: 8, d: 6 })
    g.items.push({ id: 'bed', thing: 'raised-bed', x: 0, z: 0, rot: 0 })
    const res = RECIPES[0]!.build(g)
    expect(res.ok).toBe(false)
    expect(res.kit).toMatchObject({ id: 'auto-water', target: 'bed' })
  })
})

describe('validation', () => {
  it('warns about unwired and removed parts, impossible numbers, loose blocks', () => {
    const g = kitGarden()
    const board = g.items.find((i) => i.thing.startsWith('board-'))!
    // an extra pump with no wires and no kit
    g.items.push({ id: 'p2', thing: 'valve-solenoid', x: 3, z: 3, rot: 0 })
    const rules: Rule[] = [
      { id: 'x', when: { type: 'sensor', sensor: { item: 'gone' }, op: '<', value: 5 }, do: [{ do: 'run', target: { item: 'p2' }, forS: 4000 }] },
      { id: 'y', when: { type: 'sensor', sensor: { item: g.items.find((i) => i.thing === 'sensor-soil')!.id, channel: 'moisture' }, op: '<', value: 300 }, do: [{ do: 'notify', text: 'a' }] },
    ]
    const w = validate(g, rules, [], board.id).map((x) => x.text).join('\n')
    expect(w).toMatch(/removed from the garden/)
    expect(w).toMatch(/isn't wired to the board yet. Open Wire it/)
    expect(w).toMatch(/can never happen/)
    expect(w).toMatch(/30 minutes/)
    expect(validate(g, [], [], board.id)[0]?.text).toMatch(/Nothing here yet/)
  })
  it('a kit-wired garden has no wiring warnings', () => {
    const g = kitGarden()
    const board = g.items.find((i) => i.thing.startsWith('board-'))!
    const w = validate(g, defaultRules(g), [], board.id)
    expect(w.filter((x) => x.level !== 'info')).toEqual([])
  })
  it('advanced issues are labelled', () => {
    const w = validate(newGarden('backyard', { w: 5, d: 5 }), [], [{ kind: 'advanced', text: 'x' }])
    expect(w[0]?.text).toMatch(/^Advanced \(needs real code mode\)/)
  })
})
