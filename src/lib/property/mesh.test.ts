import { describe, expect, it } from 'vitest'
import { getMaterial } from '@/catalog/design'
import { starterProperty } from './starter'
import { buildingMesh, floorOutline, MeshBuilder, rectangles, wallPieces } from './mesh'
import { centroid } from './geom'

const house = () => starterProperty().garden.property!.buildings[0]

describe('property mesh', () => {
  it('cuts a door and a window out of a wall', () => {
    const pieces = wallPieces(5, 2.7, [
      { t: 0.2, w: 0.9, h: 2.1, sill: 0 },
      { t: 0.7, w: 1.2, h: 1.2, sill: 0.9 },
    ])
    // solid: before the door, between, after the window; plus the lintel over the door, and under + over the window
    expect(pieces.filter((p) => p.y0 === 0 && p.y1 === 2.7)).toHaveLength(3)
    expect(pieces.some((p) => p.y0 === 2.1 && p.y1 === 2.7 && Math.abs(p.s1 - p.s0 - 0.9) < 1e-9)).toBe(true)
    expect(pieces.some((p) => p.y0 === 0 && p.y1 === 0.9)).toBe(true)
    expect(pieces.some((p) => Math.abs(p.y0 - 2.1) < 1e-9 && p.y1 === 2.7 && Math.abs(p.s1 - p.s0 - 1.2) < 1e-9)).toBe(true)
    // a cutaway lower than the window sill leaves only knee walls, and drops the lintels
    const cut = wallPieces(5, 2.7, [{ t: 0.7, w: 1.2, h: 1.2, sill: 0.9 }], 0.6)
    expect(cut.every((p) => p.y1 <= 0.6)).toBe(true)
  })

  it('splits an L-shaped footprint into two rectangles', () => {
    const L = [
      { x: 0, z: 0 },
      { x: 10, z: 0 },
      { x: 10, z: 4 },
      { x: 4, z: 4 },
      { x: 4, z: 9 },
      { x: 0, z: 9 },
    ]
    const r = rectangles(L)!
    expect(r).toHaveLength(2)
    expect(r.reduce((a, x) => a + (x.x1 - x.x0) * (x.z1 - x.z0), 0)).toBeCloseTo(10 * 4 + 4 * 5)
    expect(rectangles([{ x: 0, z: 0 }, { x: 4, z: 1 }, { x: 0, z: 3 }])).toBeUndefined()
  })

  it('finds the starter house outline from its exterior walls', () => {
    const b = house()
    const o = floorOutline(b.floors[0])
    expect(o.length).toBeGreaterThanOrEqual(4)
    expect(rectangles(o)?.length).toBeGreaterThan(0)
  })

  it('builds the starter house: valid triangles, known materials, faces pointing out', () => {
    const b = house()
    const m = buildingMesh(b, { roof: true, ceilings: false })
    expect(m.triangles()).toBeGreaterThan(500)
    const out = m.build()
    for (const [mat, g] of Object.entries(out)) {
      if (mat !== 'cap') expect(getMaterial(mat), mat).toBeDefined()
      const n = g.pos.length / 3
      expect(g.nor.length).toBe(g.pos.length)
      expect(g.uv.length / 2).toBe(n)
      for (const i of g.idx) expect(i).toBeLessThan(n)
      for (let i = 0; i < g.nor.length; i += 3) expect(Math.hypot(g.nor[i], g.nor[i + 1], g.nor[i + 2])).toBeCloseTo(1, 4)
    }
    // the facade faces outward: averaged over its vertices, normals point away from the house's middle
    const c = centroid(floorOutline(b.floors[0]))
    const f = out[b.facade ?? 'render-white']
    expect(f).toBeDefined()
    let away = 0
    for (let i = 0; i < f.pos.length; i += 3) away += Math.sign((f.pos[i] - c.x) * f.nor[i] + (f.pos[i + 2] - c.z) * f.nor[i + 2])
    expect(away).toBeGreaterThan(0)
    // the roof rises above the walls
    const roof = out[b.roof.mat ?? 'roof-concrete']
    let top = 0
    for (let i = 1; i < roof.pos.length; i += 3) top = Math.max(top, roof.pos[i])
    expect(top).toBeGreaterThan(b.floors[0].height + 0.5)
  })

  it('lays floors face up and ceilings face down', () => {
    const mb = new MeshBuilder()
    const sq = [
      { x: 0, z: 0 },
      { x: 2, z: 0 },
      { x: 2, z: 2 },
      { x: 0, z: 2 },
    ]
    mb.flat('a', sq, 0, true)
    mb.flat('b', [...sq].reverse(), 3, false)
    const { a, b } = mb.build()
    const ny = (g: typeof a, k: number) => {
      const [i, j, l] = [g.idx[k], g.idx[k + 1], g.idx[k + 2]].map((x) => x * 3)
      const ux = g.pos[j] - g.pos[i]
      const uz = g.pos[j + 2] - g.pos[i + 2]
      const vx = g.pos[l] - g.pos[i]
      const vz = g.pos[l + 2] - g.pos[i + 2]
      return uz * vx - ux * vz
    }
    for (let k = 0; k < a.idx.length; k += 3) expect(ny(a, k)).toBeGreaterThan(0)
    for (let k = 0; k < b.idx.length; k += 3) expect(ny(b, k)).toBeLessThan(0)
  })

  it('drops the roof and cuts the walls in a cutaway view', () => {
    const b = house()
    const out = buildingMesh(b, { roof: true, ceilings: false, cut: 1.1 }).build()
    expect(out[b.roof.mat ?? 'roof-concrete']).toBeUndefined()
    let top = 0
    for (const g of Object.values(out)) for (let i = 1; i < g.pos.length; i += 3) top = Math.max(top, g.pos[i])
    expect(top).toBeLessThanOrEqual(1.1 + 1e-6)
  })
})

describe('roofs over separate buildings on one floor', () => {
  it('gives a room drawn apart from the house its own roof, not one over both', async () => {
    const { applyOps } = await import('./ops')
    const { floorOutlines } = await import('./mesh')
    const g = starterProperty().garden
    const f = g.property!.buildings[0].floors[0]
    expect(floorOutlines(f)).toHaveLength(1)
    const r = applyOps(g, [{ op: 'CREATE_ROOM', type: 'bedroom', floor: f.id, rect: { x: 8, z: 14, w: 4, d: 3 } }])
    expect(r[0].ok).toBe(true)
    const loops = floorOutlines(g.property!.buildings[0].floors[0])
    expect(loops).toHaveLength(2)
    expect(loops.some((l) => l.every((q) => q.x >= 5.9 && q.z >= 12.4))).toBe(true)
  })
})
