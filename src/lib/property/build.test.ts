import { describe, expect, it } from 'vitest'
import { Property } from '@/model/property'
import {
  addFloorAbove,
  addOpening,
  addWall,
  classifyWalls,
  deleteRoom,
  deleteWall,
  drawRoom,
  footprint,
  mergeRooms,
  moveOpening,
  moveWall,
  newBuilding,
  newFloor,
  roomArea,
  roomAt,
  setRoomSize,
  splitRoom,
} from './build'
import { area, rectPoly, roomPolygon, v } from './geom'

const rect = (x0: number, z0: number, x1: number, z1: number) => rectPoly(v(x0, z0), v(x1, z1))

describe('wall graph', () => {
  it('draws a room as four walls on four shared joints', () => {
    const f = newFloor(0, 0)
    const id = drawRoom(f, rect(0, 0, 4, 3), { type: 'bedroom' }) as string
    expect(f.nodes).toHaveLength(4)
    expect(f.walls).toHaveLength(4)
    expect(roomArea(f, id)).toBeCloseTo(12)
    expect(f.walls.every((w) => w.kind === 'exterior')).toBe(true)
  })

  it('shares the wall between two rooms side by side, splitting the longer one', () => {
    const f = newFloor(0, 0)
    const a = drawRoom(f, rect(0, 0, 4, 5)) as string
    const b = drawRoom(f, rect(4, 0, 7, 3)) as string
    // the wall x=4 from z=0..5 is split at z=3; the shared part is one interior wall
    const atX4 = f.walls.filter((w) => {
      const na = f.nodes.find((n) => n.id === w.a)!
      const nb = f.nodes.find((n) => n.id === w.b)!
      return na.x === 4 && nb.x === 4
    })
    expect(atX4).toHaveLength(2)
    expect(atX4.filter((w) => w.kind === 'interior')).toHaveLength(1)
    // room A's loop picked up the split joint, so its area is unchanged
    expect(roomArea(f, a)).toBeCloseTo(20)
    expect(roomArea(f, b)).toBeCloseTo(9)
    expect(f.rooms.find((r) => r.id === a)!.loop).toHaveLength(5)
  })

  it('splits crossing walls where a new wall crosses them', () => {
    const f = newFloor(0, 0)
    addWall(f, v(0, 0), v(4, 0))
    addWall(f, v(2, -1), v(2, 1))
    expect(f.walls).toHaveLength(4)
    expect(f.nodes.some((n) => n.x === 2 && n.z === 0)).toBe(true)
  })

  it('does not duplicate a wall drawn over an existing one', () => {
    const f = newFloor(0, 0)
    addWall(f, v(0, 0), v(4, 0))
    addWall(f, v(0, 0), v(4, 0))
    addWall(f, v(1, 0), v(3, 0))
    expect(f.walls).toHaveLength(3)
  })

  it('moving a wall moves the rooms on both sides', () => {
    const f = newFloor(0, 0)
    const a = drawRoom(f, rect(0, 0, 4, 3)) as string
    const b = drawRoom(f, rect(4, 0, 8, 3)) as string
    const shared = f.walls.find((w) => w.kind === 'interior')!
    moveWall(f, shared.id, 0.5)
    // the wall runs along z, its normal is ±x: one room grows, the other shrinks by the same amount
    expect(roomArea(f, a) + roomArea(f, b)).toBeCloseTo(24)
    expect(Math.abs(roomArea(f, a) - 12)).toBeCloseTo(1.5)
  })

  it('resizes a room by typed dimensions and drags the neighbour along', () => {
    const f = newFloor(0, 0)
    const a = drawRoom(f, rect(0, 0, 4, 3)) as string
    const b = drawRoom(f, rect(4, 0, 7, 3)) as string
    setRoomSize(f, a, 4.2, 5.8)
    const poly = roomPolygon(f, f.rooms.find((r) => r.id === a)!.loop)
    expect(area(poly)).toBeCloseTo(4.2 * 5.8)
    // the neighbour still shares the moved wall and keeps its width
    const pb = roomPolygon(f, f.rooms.find((r) => r.id === b)!.loop)
    expect(Math.min(...pb.map((p) => p.x))).toBeCloseTo(4.2)
    expect(Math.max(...pb.map((p) => p.x))).toBeCloseTo(7.2)
  })

  it('splits a room with a dividing wall and merges it back', () => {
    const f = newFloor(0, 0)
    const a = drawRoom(f, rect(0, 0, 6, 4), { type: 'living', name: 'Living' }) as string
    const res = splitRoom(f, a, v(2, 0), v(2, 4))
    expect('id' in res).toBe(true)
    const b = (res as { id: string }).id
    expect(roomArea(f, a) + roomArea(f, b)).toBeCloseTo(24)
    expect(Math.min(roomArea(f, a), roomArea(f, b))).toBeCloseTo(8)
    expect(f.walls.filter((w) => w.kind === 'interior')).toHaveLength(1)
    expect(mergeRooms(f, a, b)).toBeUndefined()
    expect(f.rooms).toHaveLength(1)
    expect(roomArea(f, a)).toBeCloseTo(24)
    expect(f.walls.every((w) => w.kind === 'exterior')).toBe(true)
  })

  it('deleting the wall between two rooms opens them into one', () => {
    const f = newFloor(0, 0)
    const k = drawRoom(f, rect(0, 0, 4, 4), { type: 'kitchen' }) as string
    drawRoom(f, rect(4, 0, 8, 4), { type: 'dining' })
    const shared = f.walls.find((w) => w.kind === 'interior')!
    deleteWall(f, shared.id)
    expect(f.rooms).toHaveLength(1)
    expect(roomArea(f, k)).toBeCloseTo(32)
  })

  it('deleting a room keeps the walls a neighbour still needs', () => {
    const f = newFloor(0, 0)
    const a = drawRoom(f, rect(0, 0, 4, 4)) as string
    drawRoom(f, rect(4, 0, 8, 4))
    deleteRoom(f, a)
    expect(f.rooms).toHaveLength(1)
    expect(f.walls).toHaveLength(4)
    expect(f.walls.every((w) => w.kind === 'exterior')).toBe(true)
  })

  it('finds the room under a point and the outline of the floor', () => {
    const f = newFloor(0, 0)
    drawRoom(f, rect(0, 0, 4, 4), { name: 'A' })
    drawRoom(f, rect(4, 0, 8, 4), { name: 'B' })
    expect(roomAt(f, v(5, 1))?.name).toBe('B')
    const outline = footprint(f)
    expect(outline).toHaveLength(1)
    expect(area(outline[0])).toBeCloseTo(32)
  })
})

describe('openings', () => {
  it('fits a door on a wall and refuses one that cannot fit', () => {
    const f = newFloor(0, 0)
    drawRoom(f, rect(0, 0, 4, 3))
    const wall = f.walls[0]
    const ok = addOpening(f, wall.id, 0.5, 'door')
    expect('id' in ok).toBe(true)
    const tooBig = addOpening(f, wall.id, 0.5, 'window', { w: 5 })
    expect('error' in tooBig).toBe(true)
  })

  it('keeps openings apart on the same wall', () => {
    const f = newFloor(0, 0)
    drawRoom(f, rect(0, 0, 6, 3))
    const wall = f.walls[0]
    const d = addOpening(f, wall.id, 0.5, 'door') as { id: string }
    const w = addOpening(f, wall.id, 0.5, 'window') as { id: string }
    const od = f.openings.find((o) => o.id === d.id)!
    const ow = f.openings.find((o) => o.id === w.id)!
    expect(Math.abs(od.t - ow.t) * 6).toBeGreaterThanOrEqual((od.w + ow.w) / 2 + 0.1 - 1e-6)
  })

  it('re-parents an opening when its wall is split', () => {
    const f = newFloor(0, 0)
    addWall(f, v(0, 0), v(8, 0))
    const wall = f.walls[0]
    const o = addOpening(f, wall.id, 0.75, 'window') as { id: string }
    addWall(f, v(4, 0), v(4, 3))
    const op = f.openings.find((x) => x.id === o.id)!
    expect(op.wall).not.toBe(wall.id)
    expect(op.t).toBeCloseTo(0.5)
  })

  it('moves an opening along the wall', () => {
    const f = newFloor(0, 0)
    drawRoom(f, rect(0, 0, 6, 3))
    const wall = f.walls[0]
    const o = addOpening(f, wall.id, 0.5, 'door') as { id: string }
    expect(moveOpening(f, o.id, wall.id, 0.2)).toBeUndefined()
    expect(f.openings[0].t).toBeCloseTo(0.2)
  })
})

describe('buildings', () => {
  it('adds an upper floor with the outline of the one below', () => {
    const b = newBuilding()
    drawRoom(b.floors[0], rect(0, 0, 10, 8))
    drawRoom(b.floors[0], rect(10, 0, 14, 8))
    const up = addFloorAbove(b)
    expect(up.level).toBe(1)
    expect(up.elevation).toBeCloseTo(2.9)
    expect(up.rooms).toHaveLength(1)
    expect(area(footprint(up)[0])).toBeCloseTo(112)
  })

  it('a property with a house survives the schema', () => {
    const b = newBuilding()
    drawRoom(b.floors[0], rect(-5, -4, 5, 4), { type: 'living' })
    classifyWalls(b.floors[0])
    const parsed = Property.safeParse({ lot: { boundary: rect(-15, -20, 15, 20) }, buildings: [b] })
    expect(parsed.success).toBe(true)
  })
})
