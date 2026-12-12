import { describe, expect, it } from 'vitest'
import { getSmart, smartParts } from '@/catalog/smart'
import { getBoard, getPart } from '@/catalog'
import { type Garden, type Item, newGarden } from '@/model/garden'
import { itemsFor, moveSmart, placeSmart, portWorld, snapToSpot, spotWorld, validSpots, whyNot } from './mount'

let n = 0
function garden(kind: Garden['kind'] = 'backyard', ...items: Partial<Item>[]): Garden {
  const g = newGarden(kind, { w: 8, d: 6 })
  for (const i of items) g.items.push({ id: `t${n++}`, x: 0, z: 0, rot: 0, thing: 'tank', ...i })
  return g
}
const first = (g: Garden, id: string) => {
  const s = snapToSpot(g, id, 0, 0)
  if (!s.ok) throw new Error(s.reason)
  return s.spot
}

describe('catalog', () => {
  it('every smart part maps to a real catalog entry and has a hint', () => {
    for (const s of smartParts) {
      expect(getPart(s.catalogId) ?? getBoard(s.catalogId), s.id).toBeDefined()
      expect(s.hint.length).toBeGreaterThan(0)
      expect(s.size.w).toBeGreaterThan(0)
    }
    expect(smartParts.map((s) => s.group)).toEqual(expect.arrayContaining(['boards', 'sensors', 'water', 'lights', 'power']))
  })
})

describe('submersible pump', () => {
  it('goes on the bottom of a tank, with a friendly label', () => {
    const g = garden('backyard', { id: 'tk', thing: 'tank' })
    const spots = validSpots(g, 'pump-submersible')
    expect(spots.length).toBeGreaterThan(0)
    expect(spots[0]).toMatchObject({ parent: 'tk', label: 'Bottom of Water tank' })
    expect(spots[0].y).toBeLessThan(0.05)
  })
  it('works in a rain barrel and explains itself without a tank', () => {
    expect(validSpots(garden('backyard', { thing: 'rain-barrel' }), 'pump-submersible').length).toBeGreaterThan(0)
    const s = snapToSpot(garden(), 'pump-submersible', 1, 1)
    expect(s).toEqual({ ok: false, reason: 'Pumps go in a tank. Add a water tank first.' })
  })
  it('snaps to the nearest tank', () => {
    const g = garden('backyard', { id: 'a', thing: 'tank', x: -2 }, { id: 'b', thing: 'tank', x: 2 })
    const s = snapToSpot(g, 'pump-submersible', 1.8, 0.5)
    expect(s.ok && s.spot.parent).toBe('b')
  })
  it('does not stack two pumps on the same spot', () => {
    const g = garden('backyard', { id: 'tk', thing: 'tank' })
    const a = placeSmart(g, 'pump-submersible', 0, 0)
    const b = placeSmart(g, 'pump-submersible', 0, 0)
    expect(a.ok && b.ok).toBe(true)
    if (a.ok && b.ok) expect(a.spot.x).not.toBe(b.spot.x)
  })
  it('drag far from any tank is refused', () => {
    const g = garden('backyard', { thing: 'tank', x: -3 })
    const s = snapToSpot(g, 'pump-submersible', 3, 2, { maxDist: 1.6, strict: true })
    expect(s.ok).toBe(false)
  })
})

describe('inline pump', () => {
  it('sits on the ground beside a tank within 0.5 m', () => {
    const g = garden('backyard', { id: 'tk', thing: 'tank' })
    const spots = validSpots(g, 'pump-inline')
    expect(spots.length).toBeGreaterThan(0)
    for (const s of spots) {
      expect(s.parent).toBeUndefined()
      expect(s.label).toBe('Beside Water tank')
      // edge-to-edge distance from the tank's footprint
      const dx = Math.max(0, Math.abs(s.x) - 0.25 - 0.06)
      const dz = Math.max(0, Math.abs(s.z) - 0.175 - 0.025)
      expect(Math.hypot(dx, dz)).toBeLessThanOrEqual(0.5)
    }
  })
  it('needs a tank', () => expect(whyNot(garden(), 'pump-inline')).toMatch(/tank/))
})

describe('float switch', () => {
  it('is on the tank wall at the low mark', () => {
    const g = garden('backyard', { id: 'tk', thing: 'tank' })
    const s = validSpots(g, 'sensor-float')
    expect(s.length).toBe(4)
    for (const sp of s) {
      expect(sp.parent).toBe('tk')
      expect(sp.y).toBeGreaterThan(0.03)
      expect(sp.y).toBeLessThan(0.4 * 0.35)
      expect(sp.label).toBe('Low mark on Water tank')
    }
  })
})

describe('ultrasonic level sensor', () => {
  it('sits on the lid, centred', () => {
    const g = garden('backyard', { id: 'tk', thing: 'tank' })
    const s = validSpots(g, 'sensor-level')
    expect(s).toHaveLength(1)
    expect(s[0]).toMatchObject({ parent: 'tk', x: 0, z: 0, label: 'Lid of Water tank' })
    expect(s[0].y).toBeGreaterThanOrEqual(0.4)
  })
  it('refuses a bucket (no lid mount) with a reason', () => {
    expect(snapToSpot(garden('backyard', { thing: 'dwc-bucket' }), 'sensor-level', 0, 0).ok).toBe(false)
  })
})

describe('water probes', () => {
  it('pH, EC and water temperature go in the solution of a tank, bucket or tower', () => {
    for (const probe of ['sensor-ph', 'sensor-ec', 'sensor-watertemp']) {
      for (const host of ['tank', 'dwc-bucket', 'tower']) {
        const g = garden('backyard', { id: 'h', thing: host })
        const s = validSpots(g, probe)
        expect(s.length, `${probe} in ${host}`).toBeGreaterThan(0)
        expect(s.every((x) => x.parent === 'h' && x.y < 0.1), probe).toBe(true)
      }
      expect(snapToSpot(garden(), probe, 0, 0).ok).toBe(false)
      expect(snapToSpot(garden('backyard', { thing: 'raised-bed' }), probe, 0, 0).ok).toBe(false)
    }
  })
})

describe('soil sensor', () => {
  it('goes in the soil at root depth, between plants', () => {
    const g = garden('backyard', { id: 'bed', thing: 'raised-bed' })
    for (const x of [-0.3, 0, 0.3]) g.items.push({ id: `p${x}`, thing: 'plant', plantId: 'tomato', parent: 'bed', x, z: 0, rot: 0 })
    const s = validSpots(g, 'sensor-soil')
    expect(s.length).toBeGreaterThan(0)
    for (const sp of s) {
      expect(sp.parent).toBe('bed')
      expect(sp.y).toBeLessThan(0.3 * 0.92 - 0.05) // pushed down, not sitting on top
      for (const p of g.items.filter((i) => i.thing === 'plant')) expect(Math.hypot(p.x - sp.x, p.z - sp.z)).toBeGreaterThan(0.05)
    }
  })
  it('works in a pot and refuses a bucket of water', () => {
    expect(validSpots(garden('backyard', { thing: 'pot-l' }), 'sensor-soil').length).toBeGreaterThan(0)
    expect(snapToSpot(garden('backyard', { thing: 'dwc-bucket' }), 'sensor-soil', 0, 0)).toEqual({ ok: false, reason: 'Soil sensors go in soil. Add a bed or pot first.' })
  })
})

describe('grow light', () => {
  it('hangs above plants at plant height plus a gap', () => {
    const g = garden('backyard', { id: 'bed', thing: 'raised-bed' })
    const empty = first(g, 'light-bar')
    g.items.push({ id: 'p1', thing: 'plant', plantId: 'tomato', parent: 'bed', x: 0, z: 0, rot: 0 })
    const withTomato = first(g, 'light-bar')
    expect(withTomato.parent).toBe('bed')
    expect(withTomato.y).toBeGreaterThan(empty.y)
    expect(withTomato.y).toBeGreaterThan(0.3 * 0.92 + 0.3) // taller than the gap alone
  })
  it('works over pots, tents and NFT channels but not over a tank', () => {
    for (const t of ['pot-m', 'tent', 'nft-channel']) expect(validSpots(garden('indoor', { thing: t }), 'light-bar').length, t).toBeGreaterThan(0)
    expect(snapToSpot(garden('backyard', { thing: 'tank' }), 'light-bar', 0, 0).ok).toBe(false)
  })
  it('hangs inside a tent below the roof', () => {
    const s = first(garden('indoor', { thing: 'tent' }), 'light-bar')
    expect(s.y).toBeLessThan(2)
    expect(s.y).toBeGreaterThan(0.5)
  })
})

describe('air temperature / humidity', () => {
  it('goes on a stake at canopy height in or beside a bed', () => {
    const g = garden('backyard', { id: 'bed', thing: 'raised-bed' })
    g.items.push({ id: 'p1', thing: 'plant', plantId: 'tomato', parent: 'bed', x: 0, z: 0, rot: 0 })
    const s = validSpots(g, 'sensor-dht22')
    expect(s.some((x) => x.parent === 'bed')).toBe(true)
    expect(s.some((x) => !x.parent && x.label.includes('stake'))).toBe(true)
    for (const sp of s) expect(sp.h).toBeGreaterThan(0.25)
  })
})

describe('rain sensor', () => {
  it('stands in open ground, anywhere free you tap', () => {
    const g = garden()
    const s = snapToSpot(g, 'sensor-rain', 2.2, -1.1)
    expect(s.ok && s.spot.x).toBeCloseTo(2.2, 1)
  })
  it('is not allowed under a greenhouse or tent, or in a greenhouse/indoor garden', () => {
    const g = garden('backyard', { thing: 'greenhouse', x: 0, z: 0 })
    const strict = snapToSpot(g, 'sensor-rain', 0, 0, { strict: true })
    expect(strict.ok).toBe(false)
    const tapped = snapToSpot(g, 'sensor-rain', 0, 0)
    expect(tapped.ok).toBe(true)
    if (tapped.ok) expect(Math.abs(tapped.spot.x) > 1.5 || Math.abs(tapped.spot.z) > 1).toBe(true)
    expect(snapToSpot(garden('greenhouse'), 'sensor-rain', 0, 0).ok).toBe(false)
    expect(snapToSpot(garden('indoor'), 'sensor-rain', 0, 0).ok).toBe(false)
  })
})

describe('boards, relays, power', () => {
  const dry = ['board-uno', 'board-esp32', 'board-pico', 'board-pi5', 'relay-1ch', 'psu-12v', 'buck-5v', 'mosfet-driver']
  it('go inside an enclosure when there is one', () => {
    const g = garden('backyard', { id: 'box', thing: 'enclosure' })
    for (const id of dry) {
      const s = validSpots(g, id)
      expect(s.length, id).toBeGreaterThan(0)
      expect(s.every((x) => x.parent === 'box' && !x.box), id).toBe(true)
      expect(s[0].label).toBe('Inside Weatherproof box')
    }
  })
  it('add a box beside the nearest tank or bed when there is none', () => {
    const g = garden('backyard', { thing: 'raised-bed', x: -2 }, { thing: 'tank', x: 2 })
    const s = validSpots(g, 'board-esp32')
    expect(s.length).toBeGreaterThan(0)
    expect(s.every((x) => x.box)).toBe(true)
    expect(s.some((x) => x.label.includes('Water tank'))).toBe(true)
    const r = placeSmart(g, 'board-esp32', 2, 0)
    expect(r.ok).toBe(true)
    expect(g.items.filter((i) => i.thing === 'enclosure')).toHaveLength(1)
    const board = g.items.find((i) => i.thing === 'board-esp32')!
    expect(board.parent).toBe(g.items.find((i) => i.thing === 'enclosure')!.id)
  })
  it('fills up the box and then adds another', () => {
    const g = garden('backyard', { id: 'box', thing: 'enclosure' }, { thing: 'tank', x: 3, z: 2 })
    for (let i = 0; i < 8; i++) placeSmart(g, 'psu-12v', 0, 0)
    expect(g.items.filter((i) => i.thing === 'psu-12v').length).toBe(8)
    expect(g.items.filter((i) => i.thing === 'enclosure').length).toBeGreaterThan(1)
  })
})

describe('air pump, valve, box', () => {
  it('air pump goes beside a DWC bucket', () => {
    expect(validSpots(garden('backyard', { thing: 'dwc-bucket' }), 'pump-air').length).toBeGreaterThan(0)
    expect(snapToSpot(garden(), 'pump-air', 0, 0).ok).toBe(false)
  })
  it('valve goes on the ground next to a tap or tank', () => {
    expect(validSpots(garden('backyard', { thing: 'tap' }), 'valve-solenoid').every((s) => s.label === 'Beside Garden tap')).toBe(true)
    expect(validSpots(garden('backyard', { thing: 'tank' }), 'valve-solenoid').length).toBeGreaterThan(0)
    expect(snapToSpot(garden(), 'valve-solenoid', 0, 0).ok).toBe(false)
  })
  it('the box goes beside a tank or bed, or on open ground', () => {
    expect(validSpots(garden('backyard', { thing: 'tank' }), 'enclosure').length).toBeGreaterThan(0)
    expect(snapToSpot(garden(), 'enclosure', 1, 1).ok).toBe(true)
  })
})

describe('placing and moving', () => {
  it('itemsFor builds a child item with y', () => {
    const g = garden('backyard', { id: 'tk', thing: 'tank' })
    const spot = first(g, 'pump-submersible')
    const [it] = itemsFor('pump-submersible', spot)
    expect(it).toMatchObject({ thing: 'pump-submersible', parent: 'tk' })
    expect(it.y).toBe(spot.y)
  })
  it('moveSmart moves a pump to another tank and reports why it cannot', () => {
    const g = garden('backyard', { id: 'a', thing: 'tank', x: -2 }, { id: 'b', thing: 'tank', x: 2 })
    placeSmart(g, 'pump-submersible', -2, 0)
    const p = g.items.find((i) => i.thing === 'pump-submersible')!
    expect(p.parent).toBe('a')
    expect(moveSmart(g, p.id, 2.1, 0.1)).toBeUndefined()
    expect(p.parent).toBe('b')
    expect(moveSmart(g, p.id, 0, 2.8)).toMatch(/tank/)
    expect(p.parent).toBe('b')
  })
  it('world positions and pump ports follow the parent', () => {
    const g = garden('backyard', { id: 'tk', thing: 'tank', x: 2, z: 1, rot: Math.PI / 2 })
    const r = placeSmart(g, 'pump-submersible', 2, 1)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const w = spotWorld(g, r.spot)
    expect(Math.hypot(w.x - 2, w.z - 1)).toBeLessThan(0.2)
    const port = portWorld(g, r.items[0], 'out')!
    expect(port.y).toBeCloseTo(r.spot.y + (getSmart('pump-submersible')!.ports?.[0].y ?? 0), 3)
  })
})
