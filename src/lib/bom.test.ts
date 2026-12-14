import { describe, expect, it } from 'vitest'
import '@/catalog/smart'
import { getBoard, getPart } from '@/catalog'
import { bomFor, bomText } from './bom'
import { addFitting } from './pipes'
import { connectPipe } from './pipes'
import { templateGarden } from './templates'
import type { Garden } from '@/model/garden'

/** the backyard template plus the electronics and the water run a real build would have */
function build(): Garden {
  const g = templateGarden('backyard')
  g.items.push({ id: 'board', thing: 'board-uno', x: 0, z: 0, rot: 0 })
  g.items.push({ id: 'soil', thing: 'sensor-soil', x: 0.2, z: 0, rot: 0 })
  g.items.push({ id: 'light', thing: 'light-bar', x: 0, z: 1, rot: 0 })
  g.items.push({ id: 'psu', thing: 'psu-12v', x: 1, z: 1, rot: 0 })
  const barrel = g.items.find((i) => i.thing === 'rain-barrel')!
  const bed = g.items.find((i) => i.thing === 'raised-bed-xl')!
  const a = connectPipe(g, { item: barrel.id, x: 0, z: 0 }, { item: bed.id, x: 0, z: 0 }, 'hose-13')
  const b = connectPipe(g, { item: barrel.id, x: 0, z: 0 }, { x: 3, z: 3 }, 'hose-13')
  addFitting(g, a.id, 'valve', 0.4)
  addFitting(g, a.id, 'dripper', 0.7)
  addFitting(g, a.id, 'dripper', 0.8)
  addFitting(g, b.id, 'end-cap', 0.98)
  return g
}

const group = (g: Garden, id: string) => bomFor(g).groups.find((grp) => grp.id === id)
const row = (g: Garden, groupId: string, name: string) => group(g, groupId)?.rows.find((r) => r.name.startsWith(name))

describe('shopping list', () => {
  it('groups what you would have to buy and puts the exact model on each part', () => {
    const g = build()
    const board = row(g, 'boards', 'Arduino Uno R3')!
    expect(board).toBeTruthy()
    expect(board.model).toBe(getBoard('arduino-uno-r3')!.model)
    expect(board.vendor).toBe('Arduino')
    expect(board.qty).toBe(1)
    expect(board.thumb).toBe('board-uno')

    const soil = row(g, 'sensors', 'Soil moisture sensor')!
    expect(soil.model).toBe(getPart('dfrobot-sen0193')!.model)
    expect(soil.vendor).toBe('DFRobot')

    expect(row(g, 'lights', 'LED grow light bar')).toBeTruthy()
    expect(row(g, 'power', '12 V power supply')).toBeTruthy()
  })

  it('counts structure by quantity and leaves decorative paths off', () => {
    const g = build()
    const bed = row(g, 'structure', 'Big raised bed')!
    expect(bed.qty).toBe(2)
    expect(row(g, 'structure', 'Rain barrel')!.qty).toBe(1)
    // the template has a gravel path: decoration, so not a purchase
    expect(group(g, 'structure')!.rows.some((r) => r.name === 'Gravel path' || r.name === 'Path')).toBe(false)
  })

  it('lists plants one seed packet at a time, with how many are in the beds', () => {
    const g = build()
    const plants = group(g, 'plants')!
    const planted = g.items.filter((i) => i.thing === 'plant').length
    expect(planted).toBeGreaterThan(10)
    expect(bomFor(g).plantCount).toBe(planted)
    // one row per species, not one per seedling
    expect(plants.rows.length).toBeLessThan(planted)
    expect(plants.rows.every((r) => r.qty === 1)).toBe(true)
    expect(plants.rows.every((r) => /\d+ in the beds/.test(r.note ?? ''))).toBe(true)
    const counted = plants.rows.reduce((n, r) => n + Number((r.note ?? '0').split(' ')[0]), 0)
    expect(counted).toBe(planted)
  })

  it('totals pipe by type and length, and fittings by type', () => {
    const g = build()
    const bom = bomFor(g)
    const hose = bom.pipes.find((p) => p.name === 'Garden hose 1/2"')!
    expect(hose.qty).toBe(2)
    expect(hose.lengthM).toBeGreaterThan(0)
    expect(hose.boreMm).toBe(12.7)

    const valves = bom.fittings.find((f) => f.name.includes('inline valve'))!
    expect(valves.qty).toBe(1)
    expect(bom.fittings.find((f) => f.name.startsWith('Dripper'))!.qty).toBe(2)
    expect(bom.fittings.find((f) => f.name.includes('end cap'))!.qty).toBe(1)
    expect(bom.fittings.every((f) => f.hint.length > 0)).toBe(true)
  })

  it('writes a plain-text list with the model strings in it', () => {
    const g = build()
    const text = bomText(g)
    expect(text).toMatch(/Shopping list for/)
    expect(text).toContain(getBoard('arduino-uno-r3')!.model)
    expect(text).toContain(getPart('dfrobot-sen0193')!.model)
    expect(text).toMatch(/PIPE/)
    expect(text).toMatch(/FITTINGS/)
  })

  it('is empty and honest for a bare garden', () => {
    const g = templateGarden('balcony')
    const bom = bomFor(g)
    expect(bom.pipes).toHaveLength(0)
    expect(bom.fittings).toHaveLength(0)
    expect(bom.groups.some((grp) => grp.id === 'boards')).toBe(false)
  })
})

describe('hydro supplies', () => {
  it('lists nutrients, meters and net pots for a hydroponic build', () => {
    const b = bomFor(templateGarden('greenhouse' as never))
    const sup = b.groups.find((x) => x.id === 'supplies')
    expect(sup?.rows.map((r) => r.key)).toEqual(expect.arrayContaining(['nutrient-a', 'ph-meter', 'ec-meter', 'net-pots']))
  })
})
