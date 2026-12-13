import { describe, expect, it } from 'vitest'
import '@/catalog/smart'
import { getPlant } from '@/catalog'
import { getPipeType } from '@/catalog/pipes'
import { getThing, things } from '@/catalog/things'
import { type Garden, type Item, newGarden } from '@/model/garden'
import { allOn, solveNetwork } from './hydraulics'
import {
  IRR,
  irrigationDefaults,
  irrigationDemand,
  irrigationFit,
  irrigationLayout,
  irrigationParams,
  irrigationPlan,
  irrigationSchedule,
  irrigationSummary,
  isSoaker,
  mulchFactor,
  readIrrigation,
  soilDepthFactor,
  supplyLph,
  tubeBoreMm,
  tubeDefaults,
  wettedDiameterM,
  type IrrigationConfig,
} from './irrigation'
import { connectPipe } from './pipes'
import { waterPlan } from './schedule'

/** a soil container as the inspector sees it: catalogue size unless a width/depth is given */
const bed = (thing: string, w?: number, d?: number): Item => {
  const it: Item = { id: `item-${thing}`, thing, x: 0, z: 0, rot: 0 }
  if (w) it.w = w
  if (d) it.d = d
  return it
}

const cfg = (over: Partial<IrrigationConfig> = {}, thing = 'raised-bed', w?: number, d?: number): IrrigationConfig => ({
  ...irrigationDefaults(thing, { w, d }),
  ...over,
})

describe('defaults', () => {
  it('gives a 1.2 m raised bed two lines of 6 mm tube, 30 cm apart, with 2 L/h emitters every 30 cm', () => {
    const c = irrigationDefaults('raised-bed')
    expect(c.lines).toBe(2)
    expect(c.spacingM).toBe(0.3)
    expect(c.tubeMm).toBe(6)
    expect(c.emitterLph).toBe(2)
    expect(c.emitterSpacingM).toBe(0.3)
    expect(c.mulch).toBe('straw')
    expect(c.depthCm).toBe(30)
    expect(c.soilMix).toBe('loam')
    expect(c.wetting).toBe('even')
  })

  it('gives a pot one line and a single dripper', () => {
    for (const id of ['pot-s', 'pot-m', 'grow-bag']) {
      const c = irrigationDefaults(id)
      expect(c.lines, id).toBe(1)
      const l = irrigationLayout(bed(id), c)
      expect(l.emitters, id).toBe(1)
      expect(c.mulch, id).toBe('none')
      expect(c.soilMix, id).toBe('potting-mix')
    }
  })

  it('sizes the tube up for a long, big bed', () => {
    expect(irrigationDefaults('raised-bed-xl').tubeId).toBe('drip-16')
    expect(irrigationDefaults('raised-bed').tubeId).toBe('micro-4')
    expect(tubeDefaults('drip-16')).toMatchObject({ tubeMm: 16, emitterLph: 2, emitterSpacingM: 0.3 })
    expect(tubeDefaults('soaker').tubeMm).toBe(13)
  })

  it('never trips its own warnings on a stock bed or pot, at its catalogue size or resized', () => {
    const soil = things.filter((t) => t.holdsPlants)
    expect(soil.length).toBeGreaterThan(5)
    for (const t of soil)
      // resizing is only real for the things the inspector lets you drag; a 2.4 m pot is not a default anybody meets
      for (const size of t.resizable ? [undefined, { w: 0.6, d: 0.4 }, { w: 2.4, d: 1.2 }] : [undefined]) {
        const it: Item = { id: t.id, thing: t.id, x: 0, z: 0, rot: 0, ...(size ?? {}) }
        const fit = irrigationFit(it, irrigationDefaults(t.id, size))
        expect(fit.warnings, `${t.id} ${size ? `${size.w}×${size.d}` : 'stock'}`).toEqual([])
      }
  })
})

describe('layout', () => {
  it('counts emitters from the length and the spacing, not from a number typed in', () => {
    const it = bed('raised-bed')
    const a = irrigationLayout(it, cfg({ emitterSpacingM: 0.3 }))
    const b = irrigationLayout(it, cfg({ emitterSpacingM: 0.15 }))
    // the same line with half the spacing carries twice the emitters (give or take its short length)
    expect(b.emitters).toBeGreaterThanOrEqual(a.emitters * 2 - a.lines.length)
    expect(b.lph).toBeGreaterThan(a.lph * 1.8)
    // each line's emitters sit inside the line
    for (const line of a.lines) for (const e of line.emitters) expect(Math.abs(e.x)).toBeLessThanOrEqual(Math.abs(line.to.x) + 1e-6)
  })

  it('puts the promised metres of tube on the bed', () => {
    const l = irrigationLayout(bed('raised-bed-xl'), irrigationDefaults('raised-bed-xl'))
    const lineMetres = l.lines.reduce((s, line) => s + (line.to.x - line.from.x), 0)
    const header = l.lines.length > 1 ? (l.lines.length - 1) * l.lineGapM : 0
    expect(l.tubeM).toBeCloseTo(lineMetres + header + 0.35, 1)
  })

  it('a bed twice as wide needs twice the emitters', () => {
    const one = irrigationLayout(bed('raised-bed', 1.2, 0.6), irrigationDefaults('raised-bed', { w: 1.2, d: 0.6 }))
    const two = irrigationLayout(bed('raised-bed', 1.2, 1.2), irrigationDefaults('raised-bed', { w: 1.2, d: 1.2 }))
    expect(two.lines.length).toBe(one.lines.length * 2)
    expect(two.emitters).toBe(one.emitters * 2)
    expect(two.lph).toBeCloseTo(one.lph * 2, 1)
  })

  it('spreads the lines the way the wetting pattern asks', () => {
    const even = irrigationLayout(bed('raised-bed-xl'), cfg({ lines: 3, wetting: 'even', spacingM: 0.3 }, 'raised-bed-xl'))
    const centre = irrigationLayout(bed('raised-bed-xl'), cfg({ lines: 3, wetting: 'centre', spacingM: 0.3 }, 'raised-bed-xl'))
    const edge = irrigationLayout(bed('raised-bed-xl'), cfg({ lines: 3, wetting: 'edge', spacingM: 0.3 }, 'raised-bed-xl'))
    const span = (l: typeof even) => Math.abs(l.lines[l.lines.length - 1]!.from.z - l.lines[0]!.from.z)
    expect(span(centre)).toBeLessThan(span(even))
    expect(span(edge)).toBeGreaterThan(span(even))
  })

  it('measure wet coverage from the geometry', () => {
    const tight = irrigationLayout(bed('raised-bed'), cfg({ lines: 3, spacingM: 0.15, emitterSpacingM: 0.15 }))
    const sparse = irrigationLayout(bed('raised-bed'), cfg({ lines: 1, spacingM: 0.3, emitterSpacingM: 1.2 }))
    expect(tight.coverage).toBeGreaterThan(0.95)
    expect(sparse.coverage).toBeLessThan(0.6)
    expect(tight.coverage).toBeLessThanOrEqual(1)
  })

  it('treats a soaker as a line that seeps all along, with no emitters to count', () => {
    const c = cfg({ tubeId: 'soaker', tubeMm: 13, lines: 2 })
    const l = irrigationLayout(bed('raised-bed'), c)
    expect(isSoaker(c)).toBe(true)
    expect(l.emitters).toBe(0)
    expect(l.lph).toBeGreaterThan(10)
    expect(l.coverage).toBeGreaterThan(0.5)
    expect(irrigationSummary(c, l)).toContain('soaker hose')
    expect(irrigationDemand(bed('raised-bed'), c).lph).toBe(l.lph)
  })

  it('rounds water and tube figures the way the panel prints them', () => {
    const c = irrigationDefaults('raised-bed')
    const l = irrigationLayout(bed('raised-bed'), c)
    expect(irrigationSummary(c, l)).toBe('2 lines · 6 mm tube · 8 × 2 L/h · 16 L/h · straw mulch')
  })
})

describe('fit', () => {
  it('flags lines that cannot fit across the bed', () => {
    const fit = irrigationFit(bed('raised-bed'), cfg({ lines: 12 }))
    expect(fit.warnings.join(' ')).toMatch(/lines need at least/)
  })

  it('flags spacing coarser than the water spreads', () => {
    expect(irrigationFit(bed('raised-bed'), cfg({ emitterSpacingM: 0.6 })).warnings.join(' ')).toMatch(/dries in stripes/)
    const wide = irrigationFit(bed('raised-bed', 2.4, 1.2), cfg({ lines: 1 }, 'raised-bed', 2.4, 1.2))
    expect(wide.warnings.join(' ')).toMatch(/dry strip|outer row|ends up wet/)
  })

  it('flags more flow than the tube can pass at 0.1 bar', () => {
    const fit = irrigationFit(bed('raised-bed-xl'), cfg({ tubeMm: 4, lines: 8, emitterSpacingM: 0.1, emitterLph: 8 }, 'raised-bed-xl'))
    expect(fit.warnings.join(' ')).toMatch(/only passes about/)
  })

  it('flags mulch and depth combinations that waste water', () => {
    expect(irrigationFit(bed('raised-bed'), cfg({ mulch: 'none', depthCm: 10 })).warnings.join(' ')).toMatch(/Bare soil/)
    expect(irrigationFit(bed('raised-bed'), cfg({ mulch: 'plastic', depthCm: 10 })).warnings.join(' ')).toMatch(/Plastic over/)
    expect(irrigationFit(bed('raised-bed'), cfg({ depthCm: 90 })).warnings.join(' ')).toMatch(/above the rim/)
  })

  it('flags a run nobody would leave a valve open for', () => {
    // a big bed with one small, widely spaced emitter takes hours to put the day's water on
    const slow = irrigationFit(bed('raised-bed', 2.4, 1.2), { ...irrigationDefaults('raised-bed', { w: 2.4, d: 1.2 }), lines: 1, emitterSpacingM: 2, emitterLph: 0.5 })
    expect(slow.warnings.join(' ')).toMatch(/minutes of running/)
  })

  it('says what a mulch and a shallow depth are worth', () => {
    expect(mulchFactor('none')).toBe(1)
    expect(mulchFactor('plastic')).toBeLessThan(mulchFactor('straw'))
    expect(mulchFactor('straw')).toBeLessThan(mulchFactor('compost'))
    expect(soilDepthFactor(30)).toBe(1)
    expect(soilDepthFactor(10)).toBeGreaterThan(1)
    expect(soilDepthFactor(60)).toBeLessThan(1)
  })

  it('knows how wide one emitter wets and what a tube can carry', () => {
    expect(wettedDiameterM(2, 'loam')).toBeGreaterThan(0.3)
    expect(wettedDiameterM(4, 'loam')).toBeGreaterThan(wettedDiameterM(2, 'loam'))
    expect(wettedDiameterM(2, 'sandy')).toBeLessThan(wettedDiameterM(2, 'clay'))
    expect(supplyLph(16)).toBeGreaterThan(supplyLph(6))
    expect(supplyLph(6)).toBeGreaterThan(supplyLph(4))
    expect(tubeBoreMm(16)).toBe(13.6)
  })
})

describe('params', () => {
  it('round-trips a config through item.params', () => {
    const c = cfg({ lines: 3, spacingM: 0.25, emitterLph: 4, mulch: 'compost', depthCm: 45, soilMix: 'clay', wetting: 'centre', tubeMm: 8 })
    const it = { ...bed('raised-bed'), params: irrigationParams(c) }
    expect(readIrrigation(it)).toEqual(c)
    expect(Object.keys(irrigationParams(c))).toContain(IRR.tube)
  })

  it('is unset for a bed with no system, and tolerant of a partial one', () => {
    expect(readIrrigation(bed('raised-bed'))).toBeUndefined()
    const partial = { ...bed('raised-bed'), params: { [IRR.tube]: 'drip-16' } }
    const read = readIrrigation(partial) as IrrigationConfig
    expect(read.tubeId).toBe('drip-16')
    expect(read.lines).toBe(irrigationDefaults('raised-bed').lines)
    // a nonsense value falls back instead of poisoning the maths
    const junk = { ...bed('raised-bed'), params: { [IRR.tube]: 'drip-16', [IRR.lines]: 'many' as unknown as number, [IRR.mulch]: 'gravel' } }
    const fixed = readIrrigation(junk) as IrrigationConfig
    expect(fixed.lines).toBeGreaterThan(0)
    expect(fixed.mulch).toBe('straw')
  })
})

describe('plan and demand', () => {
  it('are the same numbers', () => {
    const it = bed('raised-bed')
    const c = cfg({ lines: 3 })
    const d = irrigationDemand(it, c)
    const p = irrigationPlan(it, c)
    expect(p.lph).toBe(d.lph)
    expect(p.emitters).toBe(d.emitters)
    expect(p.tubeM).toBe(d.tubeM)
    expect(p.minutes).toBe(Math.round((p.dailyL / p.lph) * 60))
  })

  it('uses less water under mulch and in deep soil, and more in a pot', () => {
    const it = bed('raised-bed')
    const bare = irrigationPlan(it, cfg({ mulch: 'none' })).dailyL
    const straw = irrigationPlan(it, cfg({ mulch: 'straw' })).dailyL
    expect(straw).toBeLessThan(bare)
    expect(straw).toBeCloseTo(bare * mulchFactor('straw'), 5)
    const deep = irrigationPlan(it, cfg({ depthCm: 60 })).dailyL
    expect(deep).toBeLessThan(bare)
    const pot = irrigationPlan(bed('pot-l'), cfg({}, 'pot-l')).dailyL
    const potBare = irrigationPlan(bed('pot-l'), cfg({ mulch: 'none' }, 'pot-l')).dailyL
    expect(pot).toBeLessThanOrEqual(potBare + 1e-9)
  })

  it('follows the weather and the crop it is handed', () => {
    const it = bed('raised-bed')
    const mild = irrigationPlan(it, cfg(), { et0Mm: 4.5 })
    const hot = irrigationPlan(it, cfg(), { et0Mm: 9 })
    // both figures are printed to a tenth of a litre, so compare the run length rather than the rounding
    expect(hot.minutes / mild.minutes).toBeGreaterThan(1.8)
    expect(hot.dailyL).toBeGreaterThan(mild.dailyL)
    const leafy = irrigationPlan(it, cfg(), { kc: 1.05 })
    expect(leafy.dailyL).toBeGreaterThan(mild.dailyL)
  })

  it('agrees with the watering calendar once the calendar hands over its weather', () => {
    const g = newGarden('backyard', { w: 8, d: 6 })
    const b: Item = { id: 'bedA', thing: 'raised-bed', x: 0, z: 0, rot: 0 }
    const b2: Item = { id: 'bedB', thing: 'raised-bed', x: 2, z: 0, rot: 0 }
    g.items.push(b, b2)
    const plantedAt = new Date(Date.now() - 50 * 86_400_000).toISOString()
    for (const parent of ['bedA', 'bedB'])
      for (let i = 0; i < 4; i++) g.items.push({ id: `p-${parent}-${i}`, thing: 'plant', plantId: 'lettuce-butterhead', plantedAt, parent, x: -0.45 + i * 0.3, z: 0, rot: 0 })
    const system = irrigationParams({ ...irrigationDefaults('raised-bed'), mulch: 'none', depthCm: 30 })
    const withSystem = g.items.find((i) => i.id === 'bedA') as Item
    withSystem.params = system
    const day = { date: new Date().toISOString().slice(0, 10), tMax: 24, tMin: 12, rainMm: 0, rainChance: 0, et0Mm: 4.5, uvMax: 6, code: 0 }
    const plans = waterPlan(g, [day])
    const a = plans.find((p) => p.itemId === 'bedA') as { dailyL: number }
    const bNoSystem = plans.find((p) => p.itemId === 'bedB') as { dailyL: number }
    // same bed, same plants: the configured one also applies its mulch and depth factors
    expect(a.dailyL).toBeGreaterThan(0)
    expect(bNoSystem.dailyL).toBeGreaterThan(0)
    // with straw the calendar's number drops by the mulch factor
    const strawBed = g.items.find((i) => i.id === 'bedA') as Item
    strawBed.params = irrigationParams({ ...irrigationDefaults('raised-bed'), mulch: 'straw' })
    const straw = waterPlan(g, [day]).find((p) => p.itemId === 'bedA') as { dailyL: number }
    expect(straw.dailyL / bNoSystem.dailyL).toBeCloseTo(mulchFactor('straw'), 1)
  })
})

describe('the solver draws a configured bed for real', () => {
  function garden(): Garden {
    const g = newGarden('backyard', { w: 12, d: 8 })
    g.items.push({ id: 'tap', thing: 'tap', x: -5, z: 0, rot: 0 })
    g.items.push({ id: 'bed', thing: 'raised-bed', x: 0, z: 0, rot: 0 })
    return g
  }
  const pipeTo = (g: Garden) => connectPipe(g, { item: 'tap', x: 0, z: 0 }, { item: 'bed', x: 0, z: 0 }, 'drip-16')

  it('takes the emitters × L/h from the params instead of the catalogue line', () => {
    const plain = garden()
    pipeTo(plain)
    const catalogue = solveNetwork(plain, allOn(plain)).deliveries.bed as number

    const configured = garden()
    pipeTo(configured)
    const b = configured.items.find((i) => i.id === 'bed') as Item
    b.params = irrigationParams({ ...irrigationDefaults('raised-bed'), lines: 2, spacingM: 0.3, emitterLph: 2, emitterSpacingM: 0.3 })
    const need = irrigationDemand(b, readIrrigation(b) as IrrigationConfig)
    const s = solveNetwork(configured, allOn(configured))
    expect(s.converged).toBe(true)
    const got = s.deliveries.bed as number
    // a pressure-compensating emitter gives most, not all, of its rated flow at mains pressure
    expect(got).toBeGreaterThan(need.lph / 60 * 0.7)
    expect(got).toBeLessThanOrEqual(need.lph / 60 * 1.02)
    // and it is not the figure the catalogue line would have produced
    expect(Math.abs(catalogue - got)).toBeGreaterThan(got * 0.1)

    // doubling the emitter rate doubles what the bed draws
    b.params = irrigationParams({ ...irrigationDefaults('raised-bed'), lines: 2, spacingM: 0.3, emitterLph: 4, emitterSpacingM: 0.3 })
    const twice = solveNetwork(configured, allOn(configured)).deliveries.bed as number
    expect(twice).toBeGreaterThan(got * 1.7)
  })

  it('uses the configured tube as the bore of the line', () => {
    const wide = garden()
    pipeTo(wide)
    const wb = wide.items.find((i) => i.id === 'bed') as Item
    const base = { ...irrigationDefaults('raised-bed'), lines: 4, spacingM: 0.25, emitterLph: 8, emitterSpacingM: 0.15 }
    wb.params = irrigationParams({ ...base, tubeMm: 16 })
    const fat = solveNetwork(wide, allOn(wide)).deliveries.bed as number

    const thin = garden()
    pipeTo(thin)
    const tb = thin.items.find((i) => i.id === 'bed') as Item
    tb.params = irrigationParams({ ...base, tubeMm: 4 })
    const narrow = solveNetwork(thin, allOn(thin)).deliveries.bed as number
    expect(fat).toBeGreaterThan(narrow)
    expect(narrow).toBeGreaterThan(0)
  })

  it('still uses the catalogue line for a bed with no system', () => {
    const g = garden()
    pipeTo(g)
    const s = solveNetwork(g, allOn(g))
    expect(s.converged).toBe(true)
    expect(s.deliveries.bed as number).toBeGreaterThan(0)
    expect(getPipeType('drip-16')?.emitterSpacingM).toBe(0.3)
  })
})

describe('on a schedule', () => {
  function garden(): Garden {
    const g = newGarden('backyard', { w: 8, d: 6 })
    g.items.push({ id: 'bed', thing: 'raised-bed', x: 0, z: 0, rot: 0 })
    g.items.push({ id: 'tank', thing: 'tank', x: -2, z: 1, rot: 0 })
    g.items.push({ id: 'pump', thing: 'pump-submersible', x: -2, z: 1, rot: 0, parent: 'tank', y: 0.02 })
    return g
  }

  it('refuses in plain words when there is no pump', () => {
    const g = garden()
    g.items = g.items.filter((i) => i.thing !== 'pump-submersible')
    const r = irrigationSchedule(g, g.items[0] as Item, irrigationDefaults('raised-bed'))
    expect(r.ok).toBe(false)
    expect(r.reason).toMatch(/No pump is connected/)
    expect(r.rules).toEqual([])
  })

  it('asks for a brain board before it promises a schedule', () => {
    const g = garden()
    connectPipe(g, { item: 'pump', x: 0, z: 0 }, { item: 'bed', x: 0, z: 0 })
    const r = irrigationSchedule(g, g.items[0] as Item, irrigationDefaults('raised-bed'))
    expect(r.ok).toBe(false)
    expect(r.reason).toMatch(/brain board/)
    expect(r.pumpId).toBe('pump')
  })

  it('writes a morning run long enough to put the day’s litres on', () => {
    const g = garden()
    connectPipe(g, { item: 'pump', x: 0, z: 0 }, { item: 'bed', x: 0, z: 0 })
    g.items.push({ id: 'box', thing: 'enclosure', x: 1, z: 1, rot: 0 })
    g.items.push({ id: 'board', thing: 'board-esp32', x: 1, z: 1, rot: 0, parent: 'box' })
    g.wires.push({ id: 'w1', from: { item: 'board', pin: 'D1' }, to: { item: 'pump', pin: '+' }, color: '#E53935', auto: false })
    const bedItem = g.items.find((i) => i.id === 'bed') as Item
    const c = irrigationDefaults('raised-bed')
    const r = irrigationSchedule(g, bedItem, c)
    expect(r.ok).toBe(true)
    expect(r.boardId).toBe('board')
    expect(r.pumpId).toBe('pump')
    expect(r.rules).toHaveLength(1)
    const rule = r.rules[0]!
    expect(rule.when).toEqual({ type: 'time', at: '07:00' })
    expect(rule.do[0]!.target.item).toBe('pump')
    expect(rule.do[0]!.forS).toBe(Math.round(irrigationPlan(bedItem, c).minutes * 60))
    expect(rule.do[0]!.maxRunS).toBeGreaterThan(rule.do[0]!.forS)
  })

  it('splits a long soak into two runs instead of leaving a valve open for hours', () => {
    const g = garden()
    connectPipe(g, { item: 'pump', x: 0, z: 0 }, { item: 'bed', x: 0, z: 0 })
    g.items.push({ id: 'board', thing: 'board-esp32', x: 1, z: 1, rot: 0 })
    g.wires.push({ id: 'w1', from: { item: 'board', pin: 'D1' }, to: { item: 'pump', pin: '+' }, color: '#E53935', auto: false })
    const bedItem = g.items.find((i) => i.id === 'bed') as Item
    const slow = { ...irrigationDefaults('raised-bed'), lines: 1, emitterSpacingM: 2, emitterLph: 0.5 }
    const r = irrigationSchedule(g, bedItem, slow)
    expect(r.ok).toBe(true)
    expect(r.rules.length).toBe(2)
    expect(r.rules.map((x) => x.when.at)).toEqual(['07:00', '19:00'])
    expect(r.rules[0]!.do[0]!.forS * 2).toBeCloseTo(Math.round(irrigationPlan(bedItem, slow).minutes * 60), -1)
  })

  it('writes the same kind of run for a soaker', () => {
    const g = garden()
    connectPipe(g, { item: 'pump', x: 0, z: 0 }, { item: 'bed', x: 0, z: 0 }, 'soaker')
    g.items.push({ id: 'board', thing: 'board-esp32', x: 1, z: 1, rot: 0 })
    g.wires.push({ id: 'w1', from: { item: 'board', pin: 'D1' }, to: { item: 'pump', pin: '+' }, color: '#E53935', auto: false })
    const bedItem = g.items.find((i) => i.id === 'bed') as Item
    const r = irrigationSchedule(g, bedItem, { ...irrigationDefaults('raised-bed'), tubeId: 'soaker', tubeMm: 13 })
    expect(r.ok).toBe(true)
    expect(r.rules[0]!.do[0]!.target.item).toBe('pump')
    expect(r.dailyL).toBeGreaterThan(0)
  })
})
