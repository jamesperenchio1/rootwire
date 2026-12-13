/**
 * A starter property: a single-storey family house on a 30 × 40 m lot, front garden to the street (south, +z) and
 * the private garden behind (north): pool, lounge, outdoor dining, lawn. Built entirely from design operations, so
 * it is also the end-to-end exercise of the op layer — anything that breaks here breaks for the assistant too.
 */
import { type Garden, newGarden, type Place } from '@/model/garden'
import { emptyProperty, type Units } from '@/model/property'
import { applyOps, type Op, type OpResult } from './ops'
import { restyle } from './style'

const rect = (x0: number, z0: number, x1: number, z1: number) => ({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0 })

export function starterOps(): Op[] {
  const room = (ref: string, type: string, name: string, r: ReturnType<typeof rect>): Op => ({ op: 'CREATE_ROOM', type, name, rect: r, ref })
  const door = (a: string, b: string, kind: 'door' | 'opening' | 'double-door' | 'sliding' = 'door', w?: number): Op => ({ op: 'ADD_OPENING', kind, rooms: [a, b], ...(w ? { w } : {}) })
  const outside = (r: string, side: 'north' | 'south' | 'east' | 'west', kind: 'door' | 'window' | 'sliding' | 'garage', w?: number): Op => ({ op: 'ADD_OPENING', kind, room: r, side, ...(w ? { w } : {}) })
  const put = (r: string, object: string, ref?: string): Op => ({ op: 'ADD_OBJECT', object, room: r, ...(ref ? { ref } : {}) })
  const out = (z: string, object: string, ref?: string): Op => ({ op: 'ADD_OBJECT', object, zone: z, ...(ref ? { ref } : {}) })
  return [
    { op: 'SET_STYLE', style: 'contemporary', apply: false },
    { op: 'SET_BRIEF', brief: 'A calm single-storey family home that opens to the back garden: easy entertaining, a pool for summer, room to grow vegetables.' },
    // ---- house: north row (garden side), hall, south row (street side)
    room('master', 'master', 'Main bedroom', rect(-10, -9, -5.5, -3)),
    room('ensuite', 'ensuite', 'Ensuite', rect(-5.5, -9, -3, -3)),
    room('living', 'living', 'Living', rect(-3, -9, 3, -3)),
    room('dining', 'dining', 'Dining', rect(3, -9, 6.5, -3)),
    room('kitchen', 'kitchen', 'Kitchen', rect(6.5, -9, 10, -3)),
    room('hall', 'hall', 'Hall', rect(-10, -3, 0.5, -1.5)),
    room('bed2', 'bedroom', 'Bedroom 2', rect(-10, -1.5, -6, 4)),
    room('bath', 'bathroom', 'Bathroom', rect(-6, -1.5, -3.5, 4)),
    room('bed3', 'kids', 'Bedroom 3', rect(-3.5, -1.5, 0.5, 4)),
    room('entry', 'entry', 'Entry', rect(0.5, -3, 3.5, 4)),
    room('garage', 'garage', 'Garage', rect(3.5, -3, 10, 4)),
    { op: 'SET_ROOF', kind: 'hip', pitch: 22, overhang: 0.6, material: 'roof-metal-dark' },
    // ---- openings
    outside('entry', 'south', 'door', 1.0),
    door('entry', 'living', 'opening', 1.6),
    door('entry', 'hall'),
    door('hall', 'living'),
    door('hall', 'master'),
    door('master', 'ensuite', 'door', 0.8),
    door('hall', 'bed2'),
    door('hall', 'bath', 'door', 0.8),
    door('hall', 'bed3'),
    door('living', 'dining', 'opening', 2.4),
    door('dining', 'kitchen', 'opening', 2.0),
    door('garage', 'entry', 'door', 0.9),
    outside('garage', 'south', 'garage', 2.6),
    outside('living', 'north', 'sliding', 3.0),
    outside('dining', 'north', 'sliding', 2.0),
    outside('kitchen', 'north', 'window', 1.5),
    outside('kitchen', 'east', 'window', 1.2),
    outside('master', 'north', 'window', 1.8),
    outside('master', 'west', 'window', 1.2),
    outside('ensuite', 'north', 'window', 0.8),
    outside('bed2', 'south', 'window', 1.5),
    outside('bed2', 'west', 'window', 1.2),
    outside('bath', 'south', 'window', 0.8),
    outside('bed3', 'south', 'window', 1.5),
    // ---- furniture
    put('living', 'sofa-3', 'sofa'),
    put('living', 'rug-large'),
    put('living', 'coffee-table-oak'),
    put('living', 'armchair-lounge'),
    put('living', 'tv-65'),
    put('living', 'floor-lamp-arc'),
    put('living', 'pendant-globe'),
    put('dining', 'dining-table-6', 'table'),
    { op: 'ADD_CHAIRS', table: 'table' },
    put('dining', 'pendant-linear'),
    put('dining', 'sideboard'),
    put('kitchen', 'base-run-240'),
    put('kitchen', 'fridge-french'),
    put('kitchen', 'range-90'),
    put('kitchen', 'sink-double'),
    put('kitchen', 'pendant-cluster'),
    put('master', 'bed-king'),
    put('master', 'wardrobe-2'),
    put('master', 'nightstand'),
    put('master', 'ceiling-light'),
    put('ensuite', 'vanity-double'),
    put('ensuite', 'toilet'),
    put('ensuite', 'shower-1200'),
    put('bed2', 'bed-queen'),
    put('bed2', 'wardrobe-2'),
    put('bed2', 'ceiling-light'),
    put('bed3', 'bed-single'),
    put('bed3', 'desk-kids'),
    put('bed3', 'ceiling-light'),
    put('bath', 'vanity-single'),
    put('bath', 'toilet'),
    put('bath', 'bathtub'),
    put('entry', 'console-table'),
    put('entry', 'mirror-round'),
    put('hall', 'runner-rug'),
    put('garage', 'car-sedan'),
    // ---- outdoors
    { op: 'CREATE_ZONE', type: 'lounge', name: 'Garden lounge', rect: rect(-3, -14, 3, -9), ref: 'lounge' },
    { op: 'CREATE_ZONE', type: 'outdoor-dining', name: 'Outdoor dining', rect: rect(3, -13, 10, -9), ref: 'odining' },
    { op: 'CREATE_ZONE', type: 'pool-area', name: 'Pool terrace', rect: rect(-14, -19.5, -3, -9), ref: 'poolarea' },
    { op: 'CREATE_ZONE', type: 'lawn', name: 'Back lawn', rect: rect(3, -19.5, 14, -13), ref: 'lawn' },
    { op: 'CREATE_ZONE', type: 'veg-garden', name: 'Kitchen garden', rect: rect(10.5, -12.5, 14, -9.5), ref: 'veg' },
    { op: 'CREATE_ZONE', type: 'driveway', name: 'Driveway', rect: rect(4, 4, 10, 20), ref: 'drive' },
    { op: 'CREATE_ZONE', type: 'entry-garden', name: 'Entry garden', rect: rect(-2, 4, 3.5, 10), ref: 'entrygarden' },
    { op: 'CREATE_ZONE', type: 'lawn', name: 'Front lawn', rect: rect(-14.5, 5, -2.5, 19), ref: 'frontlawn' },
    { op: 'ADD_FEATURE', kind: 'pool', name: 'Pool', points: [{ x: -12, z: -17.5 }, { x: -4, z: -17.5 }, { x: -4, z: -13.5 }, { x: -12, z: -13.5 }], material: 'pool-tile' },
    { op: 'ADD_FEATURE', kind: 'fence', name: 'Pool fence', points: [{ x: -13.2, z: -18.7 }, { x: -2.8, z: -18.7 }, { x: -2.8, z: -12.3 }, { x: -13.2, z: -12.3 }], closed: true, height: 1.2, width: 0.05, material: 'aluminium' },
    { op: 'ADD_FEATURE', kind: 'path', name: 'Front path', points: [{ x: 2, z: 4 }, { x: 2, z: 20 }], width: 1.2, material: 'pavers-sandstone' },
    { op: 'ADD_FEATURE', kind: 'fence', name: 'Boundary fence', points: [{ x: -15, z: 19.8 }, { x: -15, z: -20 }, { x: 15, z: -20 }, { x: 15, z: 19.8 }], height: 1.8, material: 'cedar-cladding' },
    { op: 'ADD_FEATURE', kind: 'hedge', name: 'Street hedge', points: [{ x: -14.5, z: 19.4 }, { x: -1, z: 19.4 }], width: 0.8, height: 1.2 },
    out('lounge', 'outdoor-sofa'),
    out('lounge', 'coffee-table-outdoor'),
    out('lounge', 'lounge-chair-outdoor'),
    out('odining', 'outdoor-dining-table', 'otable'),
    { op: 'ADD_CHAIRS', table: 'otable' },
    out('odining', 'pergola-4x3'),
    out('poolarea', 'sun-lounger'),
    out('poolarea', 'sun-lounger'),
    out('poolarea', 'umbrella-cantilever'),
    { op: 'ADD_PLANT', plant: 'lp-olive', x: 12, z: -17 },
    { op: 'ADD_PLANT', plant: 'lp-crepe-myrtle', x: -1, z: 8 },
    { op: 'ADD_PLANT', plant: 'lp-japanese-maple', x: -9, z: 12 },
    { op: 'ADD_PLANT', plant: 'lp-italian-cypress', x: -13.5, z: -10.5 },
    { op: 'ADD_PLANT', plant: 'lp-lavender', zone: 'entrygarden', count: 8 },
    { op: 'ADD_PLANT', plant: 'tomato-cherry', zone: 'veg', count: 6 },
    { op: 'ADD_PLANT', plant: 'basil-sweet', zone: 'veg', count: 6 },
    { op: 'ADD_OBJECT', object: 'bollard-light', x: 1.2, z: 12 },
    { op: 'ADD_OBJECT', object: 'bollard-light', x: 1.2, z: 17 },
  ]
}

export function starterProperty(opts: { name?: string; place?: Place; units?: Units; style?: string } = {}): { garden: Garden; results: OpResult[] } {
  const g = newGarden('property', { w: 30, d: 40 }, opts.place)
  g.name = opts.name ?? 'Family house'
  g.soil = 'loam'
  g.property = emptyProperty(30, 40, undefined, opts.units ?? 'metric')
  const results = applyOps(g, starterOps())
  if (opts.style && opts.style !== g.property.style) restyle(g, opts.style)
  return { garden: g, results }
}

/** an empty lot of the given size, ready to draw on */
export function blankLot(opts: { w: number; d: number; name?: string; place?: Place; units?: Units; style?: string }): Garden {
  const g = newGarden('property', { w: opts.w, d: opts.d }, opts.place)
  g.name = opts.name ?? 'My property'
  g.property = emptyProperty(opts.w, opts.d, opts.style ?? 'contemporary', opts.units ?? 'metric')
  return g
}
