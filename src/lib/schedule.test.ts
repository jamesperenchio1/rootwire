import { describe, expect, it } from 'vitest'
import { getPlant } from '@/catalog'
import { frostStats, hardinessZone } from '@/lib/climate'
import { fillContainer } from '@/lib/layout'
import { moveTo, overlapping, preview } from '@/lib/placement'
import { goodNow, harvestTotals, pickPlant, plantingWindows, pruneDone, todayTasks, waterPlan } from '@/lib/schedule'
import { templateGarden } from '@/lib/templates'
import { newGarden } from '@/model/garden'

const DAY = 86_400_000
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY)

function series(lat: number, minFor: (doy: number, year: number) => number) {
  const dates: string[] = []
  const mins: number[] = []
  for (let y = 2015; y < 2025; y++)
    for (let d = 0; d < 365; d++) {
      const dt = new Date(Date.UTC(y, 0, 1) + d * 86_400_000)
      dates.push(dt.toISOString().slice(0, 10))
      mins.push(minFor(d, y))
    }
  return { dates, mins, lat }
}

describe('frost dates', () => {
  it('finds last spring and first autumn frost in the north', () => {
    // cold until ~day 100 (10 Apr), cold again from ~day 300 (27 Oct)
    const s = series(51, (d) => (d < 100 || d >= 300 ? -2 : 8))
    const f = frostStats(s.dates, s.mins, s.lat)
    expect(f.lastSpring).toBe('04-10')
    expect(f.firstAutumn).toBe('10-28')
    expect(f.freeDays).toBe(200)
    expect(f.hemisphere).toBe('N')
  })
  it('handles the southern hemisphere season (Jul–Jun)', () => {
    // frosts in June–August only
    const s = series(-37, (d) => (d >= 152 && d < 243 ? -1 : 9))
    const f = frostStats(s.dates, s.mins, s.lat)
    expect(f.hemisphere).toBe('S')
    expect(f.lastSpring).toBe('08-31')
  })
  it('calls tropical places frost-free', () => {
    const s = series(13.7, () => 22)
    const f = frostStats(s.dates, s.mins, s.lat)
    expect(f.lastSpring).toBeUndefined()
    expect(f.frostYears).toBe(0)
    expect(f.zone).toBe('13b')
  })
  it('maps cold minimums to USDA zones', () => {
    expect(hardinessZone(-30)).toBe('4b')
    expect(hardinessZone(-8)).toBe('8b')
  })
})

describe('calendar', () => {
  const frost = { lastSpring: '04-15', firstAutumn: '10-20', freeDays: 187, frostYears: 10, extremeMinC: -8, zone: '8b', hemisphere: 'N' as const }
  it('puts tomatoes out after the last frost and lettuce before it', () => {
    const today = new Date(Date.UTC(2026, 1, 1))
    const tom = plantingWindows(getPlant('tomato-cherry') as never, frost, today)
    const out = tom.find((w) => w.what === 'plant-out')
    expect(out?.from.toISOString().slice(5, 10)).toBe('04-25')
    const let_ = plantingWindows(getPlant('lettuce-butterhead') as never, frost, today)
    const sow = let_.find((w) => w.what === 'sow')
    expect(sow && sow.from < new Date(Date.UTC(2026, 3, 15))).toBe(true)
  })
  it('says what is good to plant now', () => {
    expect(goodNow(getPlant('tomato-cherry') as never, frost, new Date(Date.UTC(2026, 4, 10)))).toBe('plant-out')
    expect(goodNow(getPlant('tomato-cherry') as never, frost, new Date(Date.UTC(2026, 11, 10)))).toBeUndefined()
  })
})

describe('watering', () => {
  const days = Array.from({ length: 7 }, (_, i) => ({ date: `2026-06-0${i + 1}`, tMax: 26, tMin: 14, rainMm: i === 3 ? 20 : 0, rainChance: i === 3 ? 90 : 5, et0Mm: 5, uvMax: 7, code: 0 }))
  it('waters a planted bed and skips when rain is coming', () => {
    const g = newGarden('backyard', { w: 8, d: 6 })
    const bed = { id: 'b1', thing: 'raised-bed', x: 0, z: 0, rot: 0 }
    g.items.push(bed)
    fillContainer(g, bed, 'tomato-cherry', '2026-04-01T00:00:00Z')
    const [plan] = waterPlan(g, days, new Date('2026-06-01T08:00:00Z'))
    expect(plan?.dailyL).toBeGreaterThan(1)
    expect(plan?.events.length).toBeGreaterThan(0)
    // never schedules watering on the rainy day
    expect(plan?.events.some((e) => e.date === '2026-06-04')).toBe(false)
  })
  it('a pot needs water more often than a big bed', () => {
    const g = newGarden('backyard', { w: 8, d: 6 })
    const pot = { id: 'p', thing: 'pot-m', x: -2, z: 0, rot: 0 }
    const bed = { id: 'b', thing: 'raised-bed-xl', x: 2, z: 0, rot: 0 }
    g.items.push(pot, bed)
    fillContainer(g, pot, 'basil-sweet', '2026-04-01T00:00:00Z')
    fillContainer(g, bed, 'basil-sweet', '2026-04-01T00:00:00Z')
    const dry = days.map((d) => ({ ...d, rainMm: 0, rainChance: 0 }))
    const plans = waterPlan(g, dry, new Date('2026-06-01T08:00:00Z'))
    const p = plans.find((x) => x.itemId === 'p')
    const b = plans.find((x) => x.itemId === 'b')
    expect((p?.events.length ?? 0) >= (b?.events.length ?? 0)).toBe(true)
  })
  it('today list includes watering and frost warnings', () => {
    const g = newGarden('backyard', { w: 8, d: 6 })
    const bed = { id: 'b1', thing: 'pot-m', x: 0, z: 0, rot: 0 }
    g.items.push(bed)
    fillContainer(g, bed, 'tomato-cherry', '2026-04-01T00:00:00Z')
    const cold = days.map((d, i) => ({ ...d, et0Mm: 8, rainMm: 0, rainChance: 0, tMin: i === 1 ? -2 : 10 }))
    const t = todayTasks(g, cold, undefined, new Date('2026-06-01T08:00:00Z'))
    expect(t.some((x) => x.kind === 'frost')).toBe(true)
  })
})

describe('harvest', () => {
  const now = new Date(Date.UTC(2026, 5, 10, 9))
  /** a bed planted `days` ago (whole-cycle ages are what the engine calls harvest-ready) */
  const aged = (plantId: string, days: number) => {
    const g = newGarden('backyard', { w: 8, d: 6 })
    const bed = { id: 'b1', thing: 'raised-bed', x: 0, z: 0, rot: 0 }
    g.items.push(bed)
    fillContainer(g, bed, plantId, new Date(now.getTime() - days * DAY).toISOString())
    return g
  }

  it('gives each ripe plant exactly one harvest task, carrying its item and its crop', () => {
    const g = aged('lettuce-butterhead', 200)
    const items = g.items.filter((i) => i.plantId)
    expect(items.length).toBeGreaterThan(1)
    const harvest = todayTasks(g, undefined, undefined, now).filter((t) => t.kind === 'harvest')
    // one per plant, not one per species and not one per day
    expect(harvest.map((t) => t.itemId).sort()).toEqual(items.map((i) => i.id).sort())
    expect(harvest.every((t) => t.plantId === 'lettuce-butterhead')).toBe(true)
    // the key does not change with the date, so `garden.done` cannot grow a key a day
    const later = todayTasks(g, undefined, undefined, addDays(now, 3)).filter((t) => t.kind === 'harvest')
    expect(later.map((t) => t.key).sort()).toEqual(harvest.map((t) => t.key).sort())
  })

  it('a plant still growing gets no harvest task, and a picked one stops getting one', () => {
    const young = aged('lettuce-butterhead', 5)
    expect(todayTasks(young, undefined, undefined, now).some((t) => t.kind === 'harvest')).toBe(false)

    const g = aged('lettuce-butterhead', 200)
    const before = todayTasks(g, undefined, undefined, now).filter((t) => t.kind === 'harvest')
    const first = before[0]!
    // the app calls this inside useGarden.edit(); here the garden is a plain draft
    const r = pickPlant(g, first.itemId!, 180, now)
    expect(r?.picked.g).toBe(180)
    expect(r?.perennial).toBe(false)
    // an annual ends its run: the spot is free again
    expect(g.items.some((i) => i.id === first.itemId)).toBe(false)
    const after = todayTasks(g, undefined, undefined, now).filter((t) => t.kind === 'harvest')
    expect(after).toHaveLength(before.length - 1)
    expect(after.some((t) => t.itemId === first.itemId)).toBe(false)
    expect(harvestTotals(g, now)).toEqual({ count: 1, g: 180, week: 180 })
  })

  it('a perennial stays in the bed and starts its next cycle', () => {
    const g = aged('strawberry-day-neutral', 200)
    const item = g.items.find((i) => i.plantId)!
    const r = pickPlant(g, item.id, 90, now)
    expect(r?.perennial).toBe(true)
    expect(g.items.some((i) => i.id === item.id)).toBe(true)
    expect(g.items.find((i) => i.id === item.id)?.plantedAt).toBe(now.toISOString())
    // picked today, so that plant has nothing on it again yet
    expect(todayTasks(g, undefined, undefined, now).some((t) => t.itemId === item.id)).toBe(false)
  })

  it('the running sim decides what is ripe and how much is on the plant', () => {
    const g = aged('tomato-cherry', 5)
    expect(todayTasks(g, undefined, undefined, now).some((t) => t.kind === 'harvest')).toBe(false)
    const live = todayTasks(g, undefined, undefined, now, () => ({ stage: 'harvest-ready', yieldG: 240 })).filter((t) => t.kind === 'harvest')
    expect(live.length).toBe(g.items.filter((i) => i.plantId).length)
    expect(live.every((t) => t.grams === 240)).toBe(true)
    // a frosted plant is not ready, however old the calendar says it is
    expect(todayTasks(g, undefined, undefined, now, () => ({ stage: 'dead', dead: true })).some((t) => t.kind === 'harvest')).toBe(false)
  })

  it('forgets ticked-off tasks older than a month and keeps the rest', () => {
    const g = aged('lettuce-butterhead', 200)
    g.done['water:b1:2026-01-01'] = new Date(now.getTime() - 40 * DAY).toISOString()
    g.done['feed:b1:2026-06-09'] = new Date(now.getTime() - DAY).toISOString()
    expect(pruneDone(g, now)).toBe(1)
    expect(Object.keys(g.done)).toEqual(['feed:b1:2026-06-09'])
    expect(pruneDone(g, now)).toBe(0)
  })
})

describe('placement', () => {
  it('drops a plant on bare lawn into a new patch, and into a bed when over one', () => {
    const g = newGarden('backyard', { w: 8, d: 6 })
    const pv = preview(g, { kind: 'plant', id: 'lettuce-butterhead' }, 1, 1)
    expect(pv.ok).toBe(true)
    expect(pv.adds.map((a) => a.thing)).toEqual(['row', 'plant'])
    g.items.push({ id: 'b', thing: 'raised-bed', x: -2, z: 0, rot: 0 })
    const pv2 = preview(g, { kind: 'plant', id: 'lettuce-butterhead' }, -2.1, 0.05)
    expect(pv2.adds[0]?.parent).toBe('b')
  })
  it('balconies get pots instead of patches', () => {
    const g = newGarden('balcony', { w: 3, d: 1.5 })
    const pv = preview(g, { kind: 'plant', id: 'tomato-cherry' }, 0, 0)
    expect(pv.adds[0]?.thing).toBe('pot-l')
  })
  it('refuses overlaps and outside the plot, with a reason', () => {
    const g = newGarden('backyard', { w: 8, d: 6 })
    g.items.push({ id: 'b', thing: 'raised-bed', x: 0, z: 0, rot: 0 })
    const pv = preview(g, { kind: 'thing', id: 'tank' }, 0.1, 0)
    expect(pv.ok).toBe(false)
    expect(pv.say).toMatch(/overlap the raised bed/)
    expect(preview(g, { kind: 'thing', id: 'tank' }, 20, 0).ok).toBe(false)
    expect(overlapping(g, { thing: 'tank', x: 2, z: 2, rot: 0, w: 0.5, d: 0.35 })).toBeUndefined()
  })
  it('moves plants between beds and keeps them in soil', () => {
    const g = newGarden('backyard', { w: 8, d: 6 })
    g.items.push({ id: 'a', thing: 'raised-bed', x: -2, z: 0, rot: 0 }, { id: 'b', thing: 'raised-bed', x: 2, z: 0, rot: 0 })
    g.items.push({ id: 'p', thing: 'plant', plantId: 'kale', parent: 'a', x: 0, z: 0, rot: 0 })
    expect(moveTo(g, 'p', 2, 0)).toBeUndefined()
    expect(g.items.find((i) => i.id === 'p')?.parent).toBe('b')
    expect(moveTo(g, 'p', 0, 2)).toMatch(/bed or pot/)
  })
  it('example gardens fit their plots without overlaps', () => {
    for (const k of ['balcony', 'backyard', 'indoor', 'greenhouse', 'farm'] as const) {
      const g = templateGarden(k)
      expect(g.place).toBeUndefined()
      for (const it of g.items.filter((i) => !i.parent && i.thing !== 'plant')) {
        expect(Math.abs(it.x) <= g.size.w / 2 && Math.abs(it.z) <= g.size.d / 2, `${k} ${it.thing}`).toBe(true)
      }
      expect(g.items.filter((i) => i.plantId).length).toBeGreaterThan(3)
    }
  })
})
