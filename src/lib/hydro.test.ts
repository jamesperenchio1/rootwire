import { describe, expect, it } from 'vitest'
import '@/catalog/smart'
import { getMedium, growingMethods, getMethod } from '@/catalog'
import { getPipeType, pipeTypes } from '@/catalog/pipes'
import { getSmart } from '@/catalog/smart'
import { getThing } from '@/catalog/things'
import { newGarden } from '@/model/garden'
import { allOn, solveNetwork } from './hydraulics'
import {
  boreFor,
  headForFlow,
  hydroDefaults,
  hydroFit,
  hydroGardenItems,
  hydroGeometry,
  hydroPlan,
  hydroSpot,
  PIPE_MM,
  TUBE_MM,
  type HydroConfig,
} from './hydro'

const cfg = (over: Partial<HydroConfig> = {}): HydroConfig => ({ ...hydroDefaults('nft'), ...over })

const plan = (over: Partial<HydroConfig> = {}) => hydroPlan(cfg(over))
const topLevel = (p: ReturnType<typeof hydroPlan>) => p.items.filter((i) => !i.parent)
const plants = (p: ReturnType<typeof hydroPlan>) => p.items.filter((i) => i.plantId)

describe('hydroDefaults', () => {
  it('gives every catalog method a sensible starting config', () => {
    for (const m of growingMethods) {
      const c = hydroDefaults(m.id)
      expect(c.method, m.id).toBe(m.id)
      expect(c.sites, m.id).toBeGreaterThan(0)
      expect(c.rows, m.id).toBeGreaterThan(0)
      expect(c.lengthM, m.id).toBeGreaterThan(0)
      expect(c.spacingM, m.id).toBeGreaterThan(0)
      expect(PIPE_MM, m.id).toContain(c.pipeMm)
      expect(TUBE_MM, m.id).toContain(c.tubeMm)
      expect(getMedium(c.medium), `${m.id} medium`).toBeDefined()
      // a method that needs neither a pump nor a reservoir should not start with one
      if (!m.needsPump) expect(c.flowLph, m.id).toBe(0)
      if (!m.needsReservoir) expect(c.reservoirL, m.id).toBe(0)
    }
  })

  it('starts NFT as channels and DWC as buckets, not the same build', () => {
    expect(hydroPlan(hydroDefaults('nft')).shape).toBe('nft')
    expect(hydroPlan(hydroDefaults('dwc')).shape).toBe('dwc')
    expect(plan().items.filter((i) => i.thing === 'nft-channel').length).toBeGreaterThan(0)
    expect(hydroPlan(hydroDefaults('dwc')).items.filter((i) => i.thing === 'dwc-bucket').length).toBeGreaterThan(0)
  })

  it('falls back instead of throwing on an unknown method', () => {
    const c = hydroDefaults('not-a-method')
    expect(c.method).toBe('nft')
    expect(getMethod(c.method)).toBeDefined()
  })
})

describe('hydroPlan geometry', () => {
  it('builds every method in the catalog without throwing', () => {
    for (const m of growingMethods) {
      const p = hydroPlan(hydroDefaults(m.id))
      expect(p.items.length, m.id).toBeGreaterThan(0)
      expect(p.sites, m.id).toBeGreaterThanOrEqual(1)
      expect(plants(p).length, m.id).toBe(p.sites)
      expect(p.parts.length, m.id).toBeGreaterThan(0)
    }
  })

  it('every planned thing exists in the catalogue (or is a smart part)', () => {
    for (const m of growingMethods) {
      for (const it of hydroPlan(hydroDefaults(m.id)).items) {
        if (it.thing === 'plant') continue
        expect(getThing(it.thing) ?? getSmart(it.thing), `${m.id}: ${it.thing}`).toBeDefined()
      }
    }
  })

  it('every planned pipe kind exists in the pipe catalogue', () => {
    for (const m of growingMethods)
      for (const pipe of hydroPlan(hydroDefaults(m.id)).pipes) expect(getPipeType(pipe.kind), `${m.id}: ${pipe.kind}`).toBeDefined()
  })

  it('rows, length and spacing change the layout', () => {
    const a = plan({ rows: 2, lengthM: 2 })
    const b = plan({ rows: 5, lengthM: 2 })
    const long = plan({ rows: 2, lengthM: 4 })
    expect(topLevel(b).filter((i) => i.thing === 'nft-channel').length).toBe(5)
    expect(topLevel(a).filter((i) => i.thing === 'nft-channel').length).toBe(2)
    const w = (p: ReturnType<typeof hydroPlan>) => topLevel(p).find((i) => i.thing === 'nft-channel')?.w
    expect(w(long)).toBe(4)
    expect(w(a)).toBe(2)
  })

  it('sites follow the run length and the spacing, and are spread over the rows', () => {
    const g = hydroGeometry(cfg({ rows: 4, lengthM: 1.5, sites: 6, spacingM: 0.2 }))
    expect(g.rows).toBe(4)
    expect(g.sites).toBe(6)
    expect(g.maxPerRow).toBe(7) // (1.5 - 0.24) / 0.2 + 1
    const p = plan({ rows: 4, lengthM: 1.5, sites: 6, spacingM: 0.2 })
    expect(plants(p).length).toBe(6)
    expect(topLevel(p).filter((i) => i.thing === 'nft-channel').length).toBe(4)
  })

  it('caps sites at what the channels can hold instead of stacking plants on top of each other', () => {
    const g = hydroGeometry(cfg({ rows: 2, lengthM: 1, sites: 40, spacingM: 0.3 }))
    expect(g.maxPerRow).toBe(3)
    expect(g.sites).toBe(6)
    expect(plan({ rows: 2, lengthM: 1, sites: 40, spacingM: 0.3 }).sites).toBe(6)
  })

  it('is deterministic: the same config gives the same plan', () => {
    const a = plan({ rows: 3, sites: 12 })
    const b = plan({ rows: 3, sites: 12 })
    expect(b).toEqual(a)
    expect(JSON.stringify(b)).toBe(JSON.stringify(a))
  })

  it('puts everything inside its own bounds', () => {
    const p = plan({ rows: 3, sites: 12 })
    for (const it of topLevel(p)) {
      expect(Math.abs(it.x) + (it.w ?? 0.3) / 2, it.key).toBeLessThanOrEqual(p.bounds.w / 2 + 1e-6)
      expect(Math.abs(it.z) + (it.d ?? 0.3) / 2, it.key).toBeLessThanOrEqual(p.bounds.d / 2 + 1e-6)
    }
  })
})

describe('hydroPlan parts', () => {
  const part = (p: ReturnType<typeof hydroPlan>, name: string) => p.parts.find((x) => x.name === name)

  it('counts channels, net pots and plants from the config', () => {
    const p = plan({ rows: 3, sites: 9, lengthM: 2 })
    expect(part(p, 'NFT channel')?.qty).toBe(3)
    expect(part(p, 'Net pots')?.qty).toBe(9)
    expect(part(p, 'Plants')?.qty).toBe(9)
  })

  it('sizes the reservoir and the pump from the config', () => {
    const p = plan({ reservoirL: 250, flowLph: 1500 })
    expect(part(p, 'Reservoir')?.qty).toBe(250)
    expect(part(p, 'Reservoir')?.unit).toBe('L')
    expect(part(p, 'Pump')?.note).toContain('1500 L/h')
  })

  it('lists medium litres for a medium method, and none for bare-root aero', () => {
    const p = plan({ medium: 'leca', sites: 12 })
    expect(part(p, getMedium('leca')?.name ?? '')?.unit).toBe('L')
    expect(part(p, getMedium('leca')?.name ?? '')?.qty).toBeGreaterThan(0)
    const aero = hydroPlan({ ...hydroDefaults('aeroponics-lpa'), medium: 'none', sites: 8 })
    expect(aero.parts.some((x) => x.name === (getMedium('none')?.name ?? 'none'))).toBe(false)
  })

  it('counts pipe metres by type, and they grow with the run', () => {
    const short = plan({ rows: 2, lengthM: 1 })
    const long = plan({ rows: 2, lengthM: 4 })
    const metres = (p: ReturnType<typeof hydroPlan>) => p.parts.filter((x) => /pipe|tube|line/i.test(x.name) && x.unit === 'm').reduce((n, x) => n + x.qty, 0)
    expect(metres(short)).toBeGreaterThan(0)
    expect(metres(long)).toBeGreaterThan(metres(short))
  })

  it('adds one timer for a pumped build and none for a passive one', () => {
    expect(plan().parts.some((x) => x.name.includes('Timer'))).toBe(true)
    const kratky = hydroPlan(hydroDefaults('kratky'))
    expect(kratky.parts.some((x) => x.name.includes('Timer'))).toBe(false)
    expect(kratky.parts.some((x) => x.name === 'Pump')).toBe(false)
  })
})

describe('hydroFit', () => {
  it('is quiet about a sensible NFT build', () => {
    expect(hydroFit(cfg({ rows: 3, lengthM: 2, sites: 18, reservoirL: 100, flowLph: 900 })).warnings).toEqual([])
  })

  it('flags spacing wider than the run', () => {
    const f = hydroFit(cfg({ lengthM: 0.6, spacingM: 0.9, sites: 6 }))
    expect(f.warnings.join(' ')).toMatch(/apart|fit/i)
  })

  it('flags a pump too small for the sites', () => {
    const f = hydroFit(cfg({ sites: 18, flowLph: 20 }))
    expect(f.warnings.join(' ')).toMatch(/pump/i)
  })

  it('flags a reservoir too small for the sites (~2 L a site, more for raft and aquaponics)', () => {
    const f = hydroFit(cfg({ sites: 18, reservoirL: 5 }))
    expect(f.warnings.join(' ')).toMatch(/reservoir|fish tank/i)
    const raft = hydroFit({ ...hydroDefaults('deep-flow-raft'), sites: 24, reservoirL: 40 })
    expect(raft.warnings.join(' ')).toMatch(/reservoir/i)
  })

  it('flags a feed pipe too narrow for the pump', () => {
    const f = hydroFit(cfg({ pipeMm: 13, flowLph: 900 }))
    expect(f.warnings.join(' ')).toMatch(/feed|m\/s/i)
    expect(hydroFit(cfg({ pipeMm: 25, flowLph: 900 })).warnings.join(' ')).not.toMatch(/m\/s/i)
  })

  it('flags a tower you cannot reach the top of', () => {
    const f = hydroFit({ ...hydroDefaults('vertical-tower'), lengthM: 3 })
    expect(f.warnings.join(' ')).toMatch(/tower|ladder/i)
  })

  it('reports the clamped site count and the range it was clamped to', () => {
    const f = hydroFit(cfg({ rows: 2, lengthM: 1, sites: 40, spacingM: 0.3 }))
    expect(f.sites).toBe(6)
    expect(f.minSites).toBe(2)
    expect(f.maxSites).toBe(6)
  })

  it('never throws for any method, however silly the numbers', () => {
    for (const m of growingMethods) {
      const f = hydroFit({ ...hydroDefaults(m.id), sites: 999, lengthM: 0.2, rows: 12, spacingM: 3, flowLph: 0, reservoirL: 0 })
      expect(Number.isFinite(f.sites), m.id).toBe(true)
      expect(f.warnings.length, m.id).toBeGreaterThan(0)
    }
  })
})

describe('hydroGardenItems', () => {
  const garden = () => newGarden('backyard', { w: 12, d: 8 })

  it('places the plan with real ids, ports and params', () => {
    const g = garden()
    const c = cfg({ rows: 4, lengthM: 1.5, sites: 6, spacingM: 0.2, pipeMm: 25, flowLph: 900 })
    const placed = hydroGardenItems(g, c, { x: 0, z: 0 })
    expect(placed.ok).toBe(true)
    expect(placed.reason).toBeUndefined()
    const channels = placed.items.filter((i) => i.thing === 'nft-channel')
    expect(channels.length).toBe(4)
    expect(placed.items.filter((i) => i.plantId).length).toBe(6)
    const tank = placed.items.find((i) => i.thing === 'tank')
    expect(tank).toBeDefined()
    expect(placed.reservoirId).toBe(tank?.id)
    const pump = placed.items.find((i) => i.thing === 'pump-submersible')
    expect(pump?.parent).toBe(tank?.id)
    expect(pump?.params?.maxFlowLph).toBe(900)
    expect(Number(pump?.params?.maxHeadM)).toBe(headForFlow(900))
    // every item has a unique id, every child points at a real parent
    const ids = new Set(placed.items.map((i) => i.id))
    expect(ids.size).toBe(placed.items.length)
    for (const it of placed.items) if (it.parent) expect(ids.has(it.parent), it.id).toBe(true)
    // pipes: one feed and one drain per channel, attached at both ends and carrying the bore
    expect(placed.pipes.length).toBe(8)
    for (const p of placed.pipes) {
      expect(p.from.item && ids.has(p.from.item), p.id).toBe(true)
      expect(p.to.item && ids.has(p.to.item), p.id).toBe(true)
      expect(p.params?.pipeMm).toBe(boreFor(25))
      expect(getPipeType(p.kind)).toBeDefined()
    }
  })

  it('keeps the build inside the plot and off existing beds', () => {
    const g = garden()
    g.items.push({ id: 'bed', thing: 'raised-bed', x: 0, z: 0, rot: 0 })
    const placed = hydroGardenItems(g, cfg({ rows: 2, lengthM: 1.5, sites: 4 }), { x: 0, z: 0 })
    expect(placed.ok).toBe(false)
    expect(placed.reason).toMatch(/room/i)
  })

  it('refuses a build that is bigger than the plot, in plain words', () => {
    const g = newGarden('balcony', { w: 3, d: 1.5 })
    const placed = hydroGardenItems(g, cfg({ rows: 6, lengthM: 2, sites: 12 }), { x: 0, z: 0 })
    expect(placed.ok).toBe(false)
    expect(placed.reason).toMatch(/outside the plot|room/i)
  })

  it('finds a free spot in a big plot and none in a tiny one', () => {
    const big = garden()
    expect(hydroSpot(big, cfg({ rows: 2, lengthM: 1.6, sites: 6 }))).toBeDefined()
    const tiny = newGarden('balcony', { w: 1.2, d: 1 })
    expect(hydroSpot(tiny, cfg({ rows: 3, lengthM: 2, sites: 9 }))).toBeUndefined()
  })

  it('round-trips through the garden schema (survives a save)', async () => {
    const { Garden } = await import('@/model/garden')
    const g = garden()
    const placed = hydroGardenItems(g, cfg({ rows: 4, lengthM: 1.5, sites: 6 }), { x: 0, z: 0 })
    g.items.push(...placed.items)
    g.pipes.push(...placed.pipes)
    const parsed = Garden.safeParse(g)
    expect(parsed.success).toBe(true)
  })
})

describe('flows and sizes are real', () => {
  it('boreFor and headForFlow rise with the nominal size', () => {
    for (let i = 1; i < PIPE_MM.length; i++) expect(boreFor(PIPE_MM[i] as number)).toBeGreaterThan(boreFor(PIPE_MM[i - 1] as number))
    expect(headForFlow(300)).toBeLessThan(headForFlow(900))
    expect(headForFlow(900)).toBeLessThan(headForFlow(3000))
  })

  it('a placed NFT build actually moves water: pump flow > 0 and channels get deliveries', () => {
    const g = newGarden('backyard', { w: 12, d: 8 })
    const placed = hydroGardenItems(g, cfg({ rows: 3, lengthM: 1.6, sites: 9, flowLph: 900, pipeMm: 25 }), { x: 0, z: 0 })
    g.items.push(...placed.items)
    g.pipes.push(...placed.pipes)
    const s = solveNetwork(g, allOn(g))
    const pumpId = placed.items.find((i) => i.thing === 'pump-submersible')?.id as string
    expect(s.pumps[pumpId]).toBeDefined()
    expect(s.pumps[pumpId]?.lpm).toBeGreaterThan(0)
    expect(s.pumps[pumpId]?.lpm).toBeLessThanOrEqual(900 / 60)
    const channels = placed.items.filter((i) => i.thing === 'nft-channel')
    const fed = Object.values(s.deliveries).filter((v) => v > 0)
    expect(fed.length).toBeGreaterThan(0)
    expect(channels.length).toBe(3)
    expect(s.converged).toBe(true)
  })

  it('a drip build waters its pots: the line has emitters over them', () => {
    const g = newGarden('backyard', { w: 12, d: 8 })
    const placed = hydroGardenItems(g, { ...hydroDefaults('drip'), rows: 2, lengthM: 2, sites: 4, flowLph: 600 }, { x: 0, z: 0 })
    expect(placed.ok).toBe(true)
    g.items.push(...placed.items)
    g.pipes.push(...placed.pipes)
    const s = solveNetwork(g, allOn(g))
    const bags = placed.items.filter((i) => i.thing === 'grow-bag').map((i) => i.id)
    expect(bags.length).toBe(4)
    expect(bags.filter((id) => (s.deliveries[id] ?? 0) > 0).length).toBeGreaterThan(0)
    // one micro tube per bag, each ending at the bag's feed port
    expect(placed.pipes.some((p) => p.kind === 'micro-4')).toBe(true)
    expect(placed.pipes.every((p) => p.to.item)).toBe(true)
  })

  it('a passive build (kratky) lays no pipes at all', () => {
    const p = hydroPlan(hydroDefaults('kratky'))
    expect(p.pipes.length).toBe(0)
    expect(p.items.some((i) => i.thing.startsWith('pump'))).toBe(false)
  })

  it('a per-pipe params.pipeMm overrides the catalogue bore', () => {
    const garden = () => {
      const g = newGarden('backyard', { w: 12, d: 8 })
      g.items.push({ id: 'tank', thing: 'tank', x: -4, z: 0, rot: 0 })
      g.items.push({ id: 'pump', thing: 'pump-submersible', x: 0, z: 0, rot: 0, parent: 'tank', y: 0.02, params: { maxFlowLph: 1500, maxHeadM: 4 } })
      g.items.push({ id: 'bed', thing: 'raised-bed', x: 2, z: 0, rot: 0 })
      return g
    }
    expect(pipeTypes.find((p) => p.id === 'pvc-25')?.innerMm).toBe(22)
    // the same 25 mm pipe kind, one laid in a pinched 10 mm bore: less water gets through
    const flows = [22, 10].map((bore) => {
      const g = garden()
      const pipe = {
        id: `w${bore}`,
        kind: 'pvc-25',
        auto: false,
        from: { item: 'pump', port: 'out', x: 0, z: 0, y: 0 },
        to: { item: 'bed', port: 'in', x: 2, z: 0, y: 0 },
        bends: [],
        fittings: [],
        params: { pipeMm: bore },
      }
      g.pipes.push(pipe)
      return solveNetwork(g, allOn(g)).flows[pipe.id] ?? 0
    })
    expect(flows[0]).toBeGreaterThan(0)
    expect(flows[1]).toBeLessThan(flows[0] as number)
  })
})
