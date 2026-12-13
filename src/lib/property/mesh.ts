/**
 * The property as triangles: walls with their door and window holes, floor slabs, ceilings, roofs and outdoor
 * surfaces, sorted into one bucket per material so a whole floor draws in a handful of calls.
 *
 * Pure: numbers in, typed arrays out (three.js is used only for polygon triangulation). Texture coordinates are
 * in metres, projected on each face's plane, so a material's texture repeats at its real size and runs on without
 * a seam from one wall to the next. The scene turns a bucket into a BufferGeometry (components/scene/property).
 */
import { ShapeUtils, Vector2 } from 'three'
import { getRoomType } from '@/catalog/design'
import type { Building, Feature, Floor, Opening, Property, Roof, Vec2, Wall, Zone } from '@/model/property'
import { wallHeight, wallThickness } from '@/model/property'
import { add, bbox, dist, mul, nodeDegree, nodeMap, norm, perp, pointInPolygon, roomPolygon, signedArea, solidSpans, sub } from './geom'
import { footprint } from './build'

/* ------------------------------------------------------------------ the builder */

export type V3 = [number, number, number]

export interface Bucket {
  pos: number[]
  nor: number[]
  uv: number[]
  idx: number[]
}

const v3sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const v3cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const v3dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const v3norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}

/** triangles sorted by material id */
export class MeshBuilder {
  readonly buckets = new Map<string, Bucket>()

  private bucket(mat: string): Bucket {
    let b = this.buckets.get(mat)
    if (!b) {
      b = { pos: [], nor: [], uv: [], idx: [] }
      this.buckets.set(mat, b)
    }
    return b
  }

  /**
   * A flat convex polygon, counter-clockwise seen from the side it faces. Texture coordinates are the world point
   * projected on the face's plane, with `uAxis` (default: the first edge) as u, so neighbouring faces line up.
   */
  poly(mat: string, pts: V3[], uAxis?: V3) {
    if (pts.length < 3) return
    let n: V3 = [0, 0, 0]
    for (let i = 1; i < pts.length - 1; i++) {
      const c = v3cross(v3sub(pts[i], pts[0]), v3sub(pts[i + 1], pts[0]))
      n = [n[0] + c[0], n[1] + c[1], n[2] + c[2]]
    }
    if (Math.hypot(n[0], n[1], n[2]) < 1e-9) return
    n = v3norm(n)
    let u = v3norm(uAxis ?? v3sub(pts[1], pts[0]))
    // keep u in the plane even when the caller's axis is not
    const k = v3dot(u, n)
    u = v3norm([u[0] - n[0] * k, u[1] - n[1] * k, u[2] - n[2] * k])
    const w = v3cross(n, u)
    const b = this.bucket(mat)
    const base = b.pos.length / 3
    for (const p of pts) {
      b.pos.push(p[0], p[1], p[2])
      b.nor.push(n[0], n[1], n[2])
      b.uv.push(v3dot(p, u), v3dot(p, w))
    }
    for (let i = 1; i < pts.length - 1; i++) b.idx.push(base, base + i, base + i + 1)
  }

  /** a horizontal polygon of any shape (holes allowed), facing up or down; u runs along world x */
  flat(mat: string, outline: Vec2[], y: number, up = true, holes: Vec2[][] = []) {
    if (outline.length < 3) return
    const ccw = (p: Vec2[]) => (signedArea(p) < 0 ? [...p].reverse() : p)
    const o = ccw(outline)
    const hs = holes.map((h) => [...ccw(h)].reverse())
    const tris = ShapeUtils.triangulateShape(
      o.map((p) => new Vector2(p.x, p.z)),
      hs.map((h) => h.map((p) => new Vector2(p.x, p.z))),
    )
    const all = [...o, ...hs.flat()]
    const b = this.bucket(mat)
    const base = b.pos.length / 3
    for (const p of all) {
      b.pos.push(p.x, y, p.z)
      b.nor.push(0, up ? 1 : -1, 0)
      b.uv.push(p.x, up ? -p.z : p.z)
    }
    // wind each triangle so it faces the way asked (the triangulator does not promise an orientation)
    for (const [a, c, d] of tris) {
      const pa = all[a]
      const pc = all[c]
      const pd = all[d]
      // y of the 3D normal of (a, c, d) is −(2D cross in x, z)
      const ny = -((pc.x - pa.x) * (pd.z - pa.z) - (pc.z - pa.z) * (pd.x - pa.x))
      if (ny > 0 === up) b.idx.push(base + a, base + c, base + d)
      else b.idx.push(base + a, base + d, base + c)
    }
  }

  /** an upright quad standing on the segment a→b from y0 to y1, facing left of a→b (that is, perp(b−a)) */
  upright(mat: string, a: Vec2, b: Vec2, y0: number, y1: number) {
    if (y1 - y0 < 1e-6 || dist(a, b) < 1e-6) return
    this.poly(mat, [
      [a.x, y0, a.z],
      [b.x, y0, b.z],
      [b.x, y1, b.z],
      [a.x, y1, a.z],
    ])
  }

  /** a box: centre, size along (dir, up, normal) */
  box(mat: string | { side: string; top?: string }, c: V3, dir: Vec2, size: V3) {
    const m = typeof mat === 'string' ? { side: mat, top: mat } : { side: mat.side, top: mat.top ?? mat.side }
    const d = norm(dir)
    const n = perp(d)
    const [hw, hh, hd] = [size[0] / 2, size[1] / 2, size[2] / 2]
    const P = (s: number, o: number, y: number): V3 => [c[0] + d.x * s + n.x * o, c[1] + y, c[2] + d.z * s + n.z * o]
    this.poly(m.side, [P(-hw, hd, -hh), P(hw, hd, -hh), P(hw, hd, hh), P(-hw, hd, hh)])
    this.poly(m.side, [P(hw, -hd, -hh), P(-hw, -hd, -hh), P(-hw, -hd, hh), P(hw, -hd, hh)])
    this.poly(m.side, [P(-hw, -hd, -hh), P(-hw, hd, -hh), P(-hw, hd, hh), P(-hw, -hd, hh)])
    this.poly(m.side, [P(hw, hd, -hh), P(hw, -hd, -hh), P(hw, -hd, hh), P(hw, hd, hh)])
    this.poly(m.top, [P(-hw, hd, hh), P(hw, hd, hh), P(hw, -hd, hh), P(-hw, -hd, hh)])
    this.poly(m.top, [P(-hw, -hd, -hh), P(hw, -hd, -hh), P(hw, hd, -hh), P(-hw, hd, -hh)])
  }

  /** the buckets as typed arrays, ready for a BufferGeometry */
  build(): Record<string, { pos: Float32Array; nor: Float32Array; uv: Float32Array; idx: Uint32Array }> {
    const out: Record<string, { pos: Float32Array; nor: Float32Array; uv: Float32Array; idx: Uint32Array }> = {}
    for (const [k, b] of this.buckets) if (b.idx.length) out[k] = { pos: new Float32Array(b.pos), nor: new Float32Array(b.nor), uv: new Float32Array(b.uv), idx: new Uint32Array(b.idx) }
    return out
  }

  triangles() {
    let n = 0
    for (const b of this.buckets.values()) n += b.idx.length / 3
    return n
  }
}

/* ------------------------------------------------------------------ finishes */

/** material ids used when nothing says otherwise (all exist in catalog/design/materials) */
export const FALLBACK = {
  wall: 'paint-warm-white',
  facade: 'render-white',
  floor: 'oak',
  ceiling: 'plaster-white',
  roof: 'roof-concrete',
  trim: 'paint-charcoal',
  cap: 'cap',
  slab: 'concrete',
  ground: 'lawn',
  glass: 'glass',
} as const

export const roomFloor = (r: Floor['rooms'][number]) => r.floor ?? getRoomType(r.type)?.floor ?? FALLBACK.floor
export const roomWall = (r: Floor['rooms'][number]) => r.wall ?? getRoomType(r.type)?.wall ?? FALLBACK.wall
export const roomCeiling = (r: Floor['rooms'][number]) => r.ceiling ?? getRoomType(r.type)?.ceiling ?? FALLBACK.ceiling

/** the room on each side of a wall (left = the side perp(b−a) points to) */
export function wallSides(f: Floor, w: Wall, nodes = nodeMap(f)) {
  const a = nodes.get(w.a)
  const b = nodes.get(w.b)
  if (!a || !b) return { left: undefined, right: undefined }
  const d = norm(sub(b, a))
  const n = perp(d)
  const mid = mul(add(a, b), 0.5)
  const off = wallThickness(w) / 2 + 0.05
  const polys = f.rooms.map((r) => ({ r, poly: roomPolygon(f, r.loop, nodes) }))
  const at = (p: Vec2) => polys.find((x) => x.poly.length >= 3 && pointInPolygon(p, x.poly))?.r
  return { left: at(add(mid, mul(n, off))), right: at(sub(mid, mul(n, off))) }
}

/** the finish of each face of a wall: a room's wall paint inside, the facade outside */
export function wallFaces(f: Floor, w: Wall, b: Pick<Building, 'facade'>, nodes = nodeMap(f)) {
  if (w.kind === 'railing') return { left: FALLBACK.glass, right: FALLBACK.glass }
  const s = wallSides(f, w, nodes)
  const ext = w.kind === 'exterior'
  const facade = w.outer ?? b.facade ?? FALLBACK.facade
  const face = (r: Floor['rooms'][number] | undefined) => (r ? (ext ? (w.inner ?? roomWall(r)) : roomWall(r)) : ext ? facade : FALLBACK.wall)
  return { left: face(s.left), right: face(s.right) }
}

/* ------------------------------------------------------------------ walls */

export interface WallOpts {
  /** draw walls only this tall (cutaway); undefined = full height */
  cut?: number
}

/** the pieces of a wall: solid stretches full height, and the bits below sills and above heads */
export function wallPieces(length: number, height: number, openings: Pick<Opening, 't' | 'w' | 'h' | 'sill'>[], cut = Infinity): { s0: number; s1: number; y0: number; y1: number }[] {
  const H = Math.min(height, cut)
  const holes = openings.map((o) => ({ s: o.t * length, w: o.w, sill: o.sill ?? 0, h: o.h }))
  const out: { s0: number; s1: number; y0: number; y1: number }[] = []
  for (const [s0, s1] of solidSpans(length, holes)) out.push({ s0, s1, y0: 0, y1: H })
  for (const o of holes) {
    const s0 = Math.max(0, o.s - o.w / 2)
    const s1 = Math.min(length, o.s + o.w / 2)
    if (s1 - s0 < 1e-6) continue
    if (o.sill > 1e-6) out.push({ s0, s1, y0: 0, y1: Math.min(o.sill, H) })
    const head = o.sill + o.h
    if (head < H - 1e-6) out.push({ s0, s1, y0: head, y1: H })
  }
  return out.filter((p) => p.y1 - p.y0 > 1e-6 && p.s1 - p.s0 > 1e-6)
}

/** every wall of a floor, holes cut, faces finished, into `mb` */
export function addWalls(mb: MeshBuilder, f: Floor, b: Pick<Building, 'facade'>, opts: WallOpts = {}) {
  const nodes = nodeMap(f)
  const deg = nodeDegree(f)
  const y = f.elevation
  for (const w of f.walls) {
    const A = nodes.get(w.a)
    const B = nodes.get(w.b)
    if (!A || !B) continue
    const L = dist(A, B)
    if (L < 1e-6) continue
    const d = norm(sub(B, A))
    const n = perp(d)
    const t = wallThickness(w) / 2
    const ea = (deg.get(w.a) ?? 1) > 1 ? t : 0
    const eb = (deg.get(w.b) ?? 1) > 1 ? t : 0
    const faces = wallFaces(f, w, b, nodes)
    const ops = f.openings.filter((o) => o.wall === w.id)
    const P = (s: number, o: number, yy: number): V3 => [A.x + d.x * s + n.x * o, y + yy, A.z + d.z * s + n.z * o]
    for (const p of wallPieces(L, wallHeight(w, f), ops, opts.cut)) {
      // stretch the end pieces over the joint so corners close
      const s0 = p.s0 < 1e-6 ? -ea : p.s0
      const s1 = p.s1 > L - 1e-6 ? L + eb : p.s1
      mb.poly(faces.left, [P(s0, t, p.y0), P(s1, t, p.y0), P(s1, t, p.y1), P(s0, t, p.y1)])
      mb.poly(faces.right, [P(s1, -t, p.y0), P(s0, -t, p.y0), P(s0, -t, p.y1), P(s1, -t, p.y1)])
      // reveals: the cut ends (at openings, and the free end of a wall)
      if (p.s0 > 1e-6 || ea === 0) mb.poly(faces.left, [P(s0, -t, p.y0), P(s0, t, p.y0), P(s0, t, p.y1), P(s0, -t, p.y1)])
      if (p.s1 < L - 1e-6 || eb === 0) mb.poly(faces.left, [P(s1, t, p.y0), P(s1, -t, p.y0), P(s1, -t, p.y1), P(s1, t, p.y1)])
      // tops of the pieces: window sills and lintel soffits show the wall's core
      mb.poly(FALLBACK.cap, [P(s0, t, p.y1), P(s1, t, p.y1), P(s1, -t, p.y1), P(s0, -t, p.y1)])
      if (p.y0 > 1e-6) mb.poly(faces.left, [P(s0, -t, p.y0), P(s1, -t, p.y0), P(s1, t, p.y0), P(s0, t, p.y0)])
    }
  }
}

/* ------------------------------------------------------------------ floors and ceilings */

/** the floor finish of every room, a slab under it, and (optionally) the ceiling above */
export function addFloors(mb: MeshBuilder, f: Floor, opts: { ceilings?: boolean } = {}) {
  const nodes = nodeMap(f)
  const y = f.elevation
  for (const r of f.rooms) {
    const poly = roomPolygon(f, r.loop, nodes)
    if (poly.length < 3) continue
    mb.flat(roomFloor(r), poly, y + 0.004, true)
    // slab edge and underside (the ceiling of the floor below when there is one)
    mb.flat(FALLBACK.ceiling, poly, y - f.slab, false)
    const ring = signedArea(poly) < 0 ? [...poly].reverse() : poly
    for (let i = 0; i < ring.length; i++) mb.upright(FALLBACK.slab, ring[(i + 1) % ring.length], ring[i], y - f.slab, y + 0.004)
    if (opts.ceilings) mb.flat(roomCeiling(r), poly, y + f.height, false)
  }
}

/* ------------------------------------------------------------------ the outline and roofs */

/** the outside edge of a floor: the loop of its exterior walls, or the outline of its rooms' bounding box */
export function floorOutline(f: Floor): Vec2[] {
  const nodes = nodeMap(f)
  const ext = f.walls.filter((w) => w.kind === 'exterior')
  // walk the exterior walls as a ring (each node of a closed outline meets exactly two of them)
  const adj = new Map<string, string[]>()
  for (const w of ext) {
    adj.set(w.a, [...(adj.get(w.a) ?? []), w.b])
    adj.set(w.b, [...(adj.get(w.b) ?? []), w.a])
  }
  const ring: string[] = []
  if (ext.length >= 3 && [...adj.values()].every((x) => x.length === 2)) {
    let prev = ''
    let cur = ext[0].a
    for (let i = 0; i <= ext.length; i++) {
      ring.push(cur)
      const next = (adj.get(cur) ?? []).find((x) => x !== prev) ?? ''
      prev = cur
      cur = next
      if (cur === ring[0]) break
    }
  }
  if (ring.length >= 3 && ring.length === adj.size) {
    const pts = ring.map((id) => nodes.get(id)).filter((p): p is Vec2 => !!p)
    return dropCollinear(pts)
  }
  const all = f.rooms.flatMap((r) => roomPolygon(f, r.loop, nodes))
  if (!all.length) return []
  const bb = bbox(all)
  return [
    { x: bb.minX, z: bb.minZ },
    { x: bb.maxX, z: bb.minZ },
    { x: bb.maxX, z: bb.maxZ },
    { x: bb.minX, z: bb.maxZ },
  ]
}

/**
 * Every separate outline of a floor (a detached garage, a pavilion drawn apart from the house): the exterior-wall
 * ring when there is exactly one, else the room footprints' outer loops (courtyard holes left out).
 */
export function floorOutlines(f: Floor): Vec2[][] {
  const loops = footprint(f)
    .filter((l) => signedArea(l) > 0)
    .map(dropCollinear)
    .filter((l) => l.length >= 3)
  if (loops.length > 1) return loops
  const one = floorOutline(f)
  return one.length >= 3 ? [one] : []
}

function dropCollinear(p: Vec2[]): Vec2[] {
  const out: Vec2[] = []
  for (let i = 0; i < p.length; i++) {
    const a = p[(i - 1 + p.length) % p.length]
    const b = p[i]
    const c = p[(i + 1) % p.length]
    const cr = (b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x)
    if (Math.abs(cr) > 1e-6) out.push(b)
  }
  return out
}

/** a footprint with only right angles, split into a few rectangles (largest first); undefined if it has slanted edges */
export function rectangles(poly: Vec2[]): { x0: number; x1: number; z0: number; z1: number }[] | undefined {
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    if (Math.abs(a.x - b.x) > 1e-4 && Math.abs(a.z - b.z) > 1e-4) return undefined
  }
  const xs = [...new Set(poly.map((p) => Math.round(p.x * 1000) / 1000))].sort((a, b) => a - b)
  const zs = [...new Set(poly.map((p) => Math.round(p.z * 1000) / 1000))].sort((a, b) => a - b)
  const inside: boolean[][] = xs.slice(0, -1).map((x, i) => zs.slice(0, -1).map((z, j) => pointInPolygon({ x: (x + xs[i + 1]) / 2, z: (z + zs[j + 1]) / 2 }, poly)))
  const used = inside.map((c) => c.map(() => false))
  const out: { x0: number; x1: number; z0: number; z1: number }[] = []
  for (;;) {
    // the largest rectangle of unused cells
    let best: { i0: number; i1: number; j0: number; j1: number; a: number } | undefined
    for (let i0 = 0; i0 < inside.length; i0++)
      for (let j0 = 0; j0 < zs.length - 1; j0++) {
        if (!inside[i0][j0] || used[i0][j0]) continue
        for (let i1 = i0; i1 < inside.length && inside[i1][j0] && !used[i1][j0]; i1++)
          for (let j1 = j0; j1 < zs.length - 1; j1++) {
            let ok = true
            for (let i = i0; i <= i1 && ok; i++) if (!inside[i][j1] || used[i][j1]) ok = false
            if (!ok) break
            const a = (xs[i1 + 1] - xs[i0]) * (zs[j1 + 1] - zs[j0])
            if (!best || a > best.a + 1e-9) best = { i0, i1, j0, j1, a }
          }
      }
    if (!best) break
    for (let i = best.i0; i <= best.i1; i++) for (let j = best.j0; j <= best.j1; j++) used[i][j] = true
    out.push({ x0: xs[best.i0], x1: xs[best.i1 + 1], z0: zs[best.j0], z1: zs[best.j1 + 1] })
  }
  return out
}

const deg = (a: number) => (a * Math.PI) / 180

/** one rectangle's roof (wall line x0..x1, z0..z1; `y` is the top of the walls) */
export function addRectRoof(mb: MeshBuilder, r: { x0: number; x1: number; z0: number; z1: number }, y: number, roof: Roof, mats: { roof: string; trim: string; gable: string }) {
  const ov = roof.overhang
  const e = { x0: r.x0 - ov, x1: r.x1 + ov, z0: r.z0 - ov, z1: r.z1 + ov }
  const tan = Math.tan(deg(roof.pitch))
  const W = e.x1 - e.x0
  const D = e.z1 - e.z0
  const corners = (yy: number): V3[] => [
    [e.x0, yy, e.z1],
    [e.x1, yy, e.z1],
    [e.x1, yy, e.z0],
    [e.x0, yy, e.z0],
  ]
  // soffit and fascia (the roof's edge and underside, seen from the garden)
  const fasciaH = 0.18
  mb.poly(mats.trim, [...corners(y)].reverse())
  const c0 = corners(y)
  const c1 = corners(y + fasciaH)
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4
    mb.poly(mats.trim, [c0[i], c0[j], c1[j], c1[i]])
  }
  const top = y + fasciaH
  if (roof.kind === 'flat' || roof.kind === 'none' || roof.pitch < 1) {
    // a flat roof with a low parapet lip
    mb.poly(mats.roof, corners(top))
    return
  }
  // ridge along the longer side, or along z when asked
  const alongX = roof.ridgeZ ? false : W >= D
  // work in a frame where the ridge runs along "a" and the slopes fall along "b"
  const A0 = alongX ? e.x0 : e.z0
  const A1 = alongX ? e.x1 : e.z1
  const B0 = alongX ? e.z0 : e.x0
  const B1 = alongX ? e.z1 : e.x1
  const P = (a: number, b: number, yy: number): V3 => (alongX ? [a, yy, b] : [b, yy, a])
  const half = (B1 - B0) / 2
  const mid = (B0 + B1) / 2
  // faces must wind counter-clockwise from above; the (a, b) frame is mirrored when the ridge runs along z
  const face = (m: string, pts: V3[]) => mb.poly(m, alongX ? pts : [...pts].reverse())
  if (roof.kind === 'shed') {
    const rise = (B1 - B0) * tan
    face(mats.roof, [P(A0, B1, top), P(A1, B1, top), P(A1, B0, top + rise), P(A0, B0, top + rise)])
    // the tall side and the two sloped ends
    face(mats.gable, [P(A1, B0, top), P(A0, B0, top), P(A0, B0, top + rise), P(A1, B0, top + rise)])
    face(mats.gable, [P(A0, B0, top), P(A0, B1, top), P(A0, B0, top + rise)])
    face(mats.gable, [P(A1, B1, top), P(A1, B0, top), P(A1, B0, top + rise)])
    return
  }
  const rise = half * tan
  if (roof.kind === 'gable') {
    face(mats.roof, [P(A0, B1, top), P(A1, B1, top), P(A1, mid, top + rise), P(A0, mid, top + rise)])
    face(mats.roof, [P(A1, B0, top), P(A0, B0, top), P(A0, mid, top + rise), P(A1, mid, top + rise)])
    // gable ends, set back to the wall line so the overhang shows
    const a0 = A0 + ov
    const a1 = A1 - ov
    face(mats.gable, [P(a0, B0, top), P(a0, B1, top), P(a0, mid, top + rise)])
    face(mats.gable, [P(a1, B1, top), P(a1, B0, top), P(a1, mid, top + rise)])
    return
  }
  // hip: the ridge is shorter than the roof by a half-span at each end
  const r0 = Math.min(A0 + half, (A0 + A1) / 2)
  const r1 = Math.max(A1 - half, (A0 + A1) / 2)
  face(mats.roof, [P(A0, B1, top), P(A1, B1, top), P(r1, mid, top + rise), P(r0, mid, top + rise)])
  face(mats.roof, [P(A1, B0, top), P(A0, B0, top), P(r0, mid, top + rise), P(r1, mid, top + rise)])
  face(mats.roof, [P(A0, B0, top), P(A0, B1, top), P(r0, mid, top + rise)])
  face(mats.roof, [P(A1, B1, top), P(A1, B0, top), P(r1, mid, top + rise)])
}

/** the roof over a building's top floor */
export function addRoof(mb: MeshBuilder, b: Building) {
  if (b.roof.kind === 'none') return
  const top = b.floors.reduce((a, f) => (f.elevation > a.elevation ? f : a), b.floors[0])
  const y = top.elevation + top.height
  const mats = { roof: b.roof.mat ?? FALLBACK.roof, trim: b.trim ?? FALLBACK.ceiling, gable: b.facade ?? FALLBACK.facade }
  for (const outline of floorOutlines(top)) addOutlineRoof(mb, outline, y, b.roof, mats)
}

function addOutlineRoof(mb: MeshBuilder, outline: Vec2[], y: number, roof: Roof, mats: { roof: string; trim: string; gable: string }) {
  const rects = rectangles(outline)
  if (rects?.length) {
    for (const r of rects) addRectRoof(mb, r, y, roof, mats)
    return
  }
  // slanted outlines get a flat roof that follows them
  mb.flat(mats.roof, outline, y + 0.18, true)
  mb.flat(mats.trim, outline, y, false)
  const ring = signedArea(outline) < 0 ? [...outline].reverse() : outline
  for (let i = 0; i < ring.length; i++) mb.upright(mats.trim, ring[(i + 1) % ring.length], ring[i], y, y + 0.18)
}

/** the building's floors stacked: which are drawn, and up to where */
export interface BuildingView {
  /** draw floors up to this level (inclusive); undefined = all */
  level?: number
  /** walls cut down to this height on the top drawn floor */
  cut?: number
  roof: boolean
  ceilings: boolean
}

export function buildingMesh(b: Building, view: BuildingView) {
  const mb = new MeshBuilder()
  const floors = [...b.floors].sort((x, y) => x.level - y.level).filter((f) => view.level === undefined || f.level <= view.level)
  const topLevel = floors.length ? floors[floors.length - 1].level : 0
  for (const f of floors) {
    addFloors(mb, f, { ceilings: view.ceilings })
    addWalls(mb, f, b, { cut: f.level === topLevel ? view.cut : undefined })
  }
  const all = view.level === undefined || view.level >= Math.max(...b.floors.map((f) => f.level))
  if (view.roof && all && view.cut === undefined) addRoof(mb, b)
  return mb
}

/* ------------------------------------------------------------------ outdoor surfaces */

/** zones as paving, decking and lawn, a few centimetres proud of the ground (decks at their own height) */
export function addZones(mb: MeshBuilder, zones: Zone[], surfaceOf: (z: Zone) => string, holes: Vec2[][] = []) {
  zones.forEach((z, i) => {
    // later zones sit a hair higher so overlaps never flicker
    const y = Math.max(0.006, z.elevation) + i * 0.0004
    const m = surfaceOf(z)
    // a pool inside a terrace is a hole in its paving
    const inside = holes.filter((h) => h.every((p) => pointInPolygon(p, z.polygon)))
    mb.flat(m, z.polygon, y, true, inside)
    if (z.elevation > 0.03) {
      const ring = signedArea(z.polygon) < 0 ? [...z.polygon].reverse() : z.polygon
      for (let k = 0; k < ring.length; k++) mb.upright(m, ring[(k + 1) % ring.length], ring[k], 0, y)
    }
  })
}

/** a strip of width `w` along a polyline, flat at height y */
export function addRibbon(mb: MeshBuilder, mat: string, pts: Vec2[], w: number, y: number, closed = false) {
  const n = closed ? pts.length : pts.length - 1
  for (let i = 0; i < n; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    const L = dist(a, b)
    if (L < 1e-6) continue
    const d = norm(sub(b, a))
    const p = mul(perp(d), w / 2)
    // a square cap past each joint covers the wedge a turn would leave open
    const ext = mul(d, i === 0 && !closed ? 0 : w / 2)
    const a2 = sub(a, ext)
    mb.flat(mat, [add(a2, p), sub(a2, p), sub(b, p), add(b, p)], y, true)
  }
}

/** a wall-like run along a polyline: a fence board, a garden wall, a hedge */
export function addRun(mb: MeshBuilder, mat: string | { side: string; top?: string }, pts: Vec2[], thick: number, y0: number, y1: number, closed = false, gaps: { t: number; w: number }[] = []) {
  const n = closed ? pts.length : pts.length - 1
  // gates are measured along the whole run
  const lens: number[] = []
  for (let i = 0; i < n; i++) lens.push(dist(pts[i], pts[(i + 1) % pts.length]))
  const total = lens.reduce((a, b) => a + b, 0)
  let at = 0
  for (let i = 0; i < n; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    const L = lens[i]
    if (L < 1e-6) continue
    const d = norm(sub(b, a))
    const holes = gaps.map((g) => ({ s: g.t * total - at, w: g.w })).filter((g) => g.s + g.w / 2 > 0 && g.s - g.w / 2 < L)
    for (const [s0, s1] of solidSpans(L, holes)) {
      const c = add(a, mul(d, (s0 + s1) / 2))
      mb.box(mat, [c.x, (y0 + y1) / 2, c.z], d, [s1 - s0 + (holes.length ? 0 : thick), y1 - y0, thick])
    }
    at += L
  }
}

/** a pool, spa or pond: coping round the edge, tiled walls going down, and the basin floor */
export function addBasin(mb: MeshBuilder, f: Feature, mats: { tile: string; coping: string }) {
  const poly = signedArea(f.points) < 0 ? [...f.points].reverse() : f.points
  const depth = f.depth ?? (f.kind === 'spa' ? 0.9 : f.kind === 'pond' ? 0.6 : 1.5)
  addRibbon(mb, mats.coping, poly, 0.35, 0.04, true)
  for (let i = 0; i < poly.length; i++) mb.upright(mats.tile, poly[i], poly[(i + 1) % poly.length], -depth, 0.03)
  mb.flat(mats.tile, poly, -depth, true)
  return depth
}

/** how a property's buildings are drawn: one mesh per building */
export function propertyMeshes(p: Property, view: BuildingView) {
  return p.buildings.map((b) => ({ id: b.id, mesh: buildingMesh(b, view).build() }))
}
