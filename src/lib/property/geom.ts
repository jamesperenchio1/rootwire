/**
 * Plane geometry for the property: polygons, segments, walls as quads, openings along walls, snapping.
 * Pure functions on plain {x, z} points (metres, lot space). No DOM, no three.js.
 */
import type { Floor, Opening, Vec2, Wall } from '@/model/property'
import { wallThickness } from '@/model/property'

export const EPS = 1e-6
/** two points closer than this are the same joint */
export const JOIN_TOL = 0.02

export const v = (x: number, z: number): Vec2 => ({ x, z })
export const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, z: a.z + b.z })
export const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, z: a.z - b.z })
export const mul = (a: Vec2, k: number): Vec2 => ({ x: a.x * k, z: a.z * k })
export const dot = (a: Vec2, b: Vec2) => a.x * b.x + a.z * b.z
export const cross = (a: Vec2, b: Vec2) => a.x * b.z - a.z * b.x
export const len = (a: Vec2) => Math.hypot(a.x, a.z)
export const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.z - b.z)
export const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t })
export const norm = (a: Vec2): Vec2 => {
  const l = len(a)
  return l < EPS ? { x: 0, z: 0 } : { x: a.x / l, z: a.z / l }
}
/** left-hand normal when walking a → b (x right, z down on the plan): (−dz, dx) */
export const perp = (a: Vec2): Vec2 => ({ x: -a.z, z: a.x })
export const r3 = (x: number) => Math.round(x * 1000) / 1000
export const round = (p: Vec2): Vec2 => ({ x: r3(p.x), z: r3(p.z) })

/* ------------------------------------------------------------------ polygons */

/** signed area (shoelace); positive when the points run clockwise on the plan (x right, z down) */
export function signedArea(poly: Vec2[]): number {
  let s = 0
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    s += a.x * b.z - b.x * a.z
  }
  return s / 2
}
export const area = (poly: Vec2[]) => Math.abs(signedArea(poly))

export function perimeter(poly: Vec2[], closed = true): number {
  let s = 0
  const n = closed ? poly.length : poly.length - 1
  for (let i = 0; i < n; i++) s += dist(poly[i], poly[(i + 1) % poly.length])
  return s
}

export function centroid(poly: Vec2[]): Vec2 {
  const A = signedArea(poly)
  if (Math.abs(A) < EPS) {
    const s = poly.reduce((acc, p) => add(acc, p), v(0, 0))
    return mul(s, 1 / Math.max(1, poly.length))
  }
  let cx = 0
  let cz = 0
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    const f = a.x * b.z - b.x * a.z
    cx += (a.x + b.x) * f
    cz += (a.z + b.z) * f
  }
  return { x: cx / (6 * A), z: cz / (6 * A) }
}

export function bbox(pts: Vec2[]) {
  let minX = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxZ = -Infinity
  for (const p of pts) {
    if (p.x < minX) minX = p.x
    if (p.z < minZ) minZ = p.z
    if (p.x > maxX) maxX = p.x
    if (p.z > maxZ) maxZ = p.z
  }
  return { minX, minZ, maxX, maxZ, w: maxX - minX, d: maxZ - minZ, cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2 }
}

/** ray casting; points on the edge count as inside */
export function pointInPolygon(p: Vec2, poly: Vec2[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]
    const b = poly[j]
    if (distToSegment(p, a, b) < 1e-4) return true
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside
  }
  return inside
}

/** is the polygon an axis-aligned rectangle (ignoring collinear extra vertices)? */
export function isAxisRect(poly: Vec2[], tol = 1e-3): boolean {
  const b = bbox(poly)
  if (b.w < tol || b.d < tol) return false
  const onEdge = (p: Vec2) => Math.abs(p.x - b.minX) < tol || Math.abs(p.x - b.maxX) < tol || Math.abs(p.z - b.minZ) < tol || Math.abs(p.z - b.maxZ) < tol
  return poly.every(onEdge) && Math.abs(area(poly) - b.w * b.d) < tol * Math.max(1, b.w + b.d)
}

/** polygon with collinear and duplicate vertices removed */
export function simplify(poly: Vec2[], tol = 1e-4): Vec2[] {
  const out: Vec2[] = []
  for (let i = 0; i < poly.length; i++) {
    const prev = poly[(i - 1 + poly.length) % poly.length]
    const p = poly[i]
    const next = poly[(i + 1) % poly.length]
    if (dist(prev, p) < tol) continue
    if (Math.abs(cross(sub(p, prev), sub(next, p))) < tol * Math.max(dist(prev, p), dist(p, next))) continue
    out.push(p)
  }
  return out.length >= 3 ? out : poly
}

/** rectangle polygon (clockwise on the plan) from two opposite corners */
export function rectPoly(a: Vec2, b: Vec2): Vec2[] {
  const x0 = Math.min(a.x, b.x)
  const x1 = Math.max(a.x, b.x)
  const z0 = Math.min(a.z, b.z)
  const z1 = Math.max(a.z, b.z)
  return [v(x0, z0), v(x1, z0), v(x1, z1), v(x0, z1)]
}

/** rotated rectangle footprint for an object at (x, z) turned by rot */
export function footprintPoly(x: number, z: number, w: number, d: number, rot: number): Vec2[] {
  const c = Math.cos(rot)
  const s = Math.sin(rot)
  // three.js rotation about +y: (x, z) → (x c + z s, −x s + z c)
  return [
    [-w / 2, -d / 2],
    [w / 2, -d / 2],
    [w / 2, d / 2],
    [-w / 2, d / 2],
  ].map(([lx, lz]) => ({ x: x + lx * c + lz * s, z: z - lx * s + lz * c }))
}

/** separating-axis overlap test for two convex polygons (touching does not count) */
export function convexOverlap(a: Vec2[], b: Vec2[], tol = 1e-4): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const e = sub(poly[(i + 1) % poly.length], poly[i])
      const ax = norm(perp(e))
      let aMin = Infinity
      let aMax = -Infinity
      let bMin = Infinity
      let bMax = -Infinity
      for (const p of a) {
        const d = dot(p, ax)
        aMin = Math.min(aMin, d)
        aMax = Math.max(aMax, d)
      }
      for (const p of b) {
        const d = dot(p, ax)
        bMin = Math.min(bMin, d)
        bMax = Math.max(bMax, d)
      }
      if (aMax <= bMin + tol || bMax <= aMin + tol) return false
    }
  }
  return true
}

/** shortest distance between two convex polygons (0 when they overlap) */
export function polyDistance(a: Vec2[], b: Vec2[]): number {
  if (convexOverlap(a, b, 0)) return 0
  let best = Infinity
  for (let i = 0; i < a.length; i++) for (const p of b) best = Math.min(best, distToSegment(p, a[i], a[(i + 1) % a.length]))
  for (let i = 0; i < b.length; i++) for (const p of a) best = Math.min(best, distToSegment(p, b[i], b[(i + 1) % b.length]))
  return best
}

/* ------------------------------------------------------------------ segments */

/** parameter of the projection of p on a→b (unclamped) */
export function projectT(p: Vec2, a: Vec2, b: Vec2): number {
  const ab = sub(b, a)
  const l2 = dot(ab, ab)
  return l2 < EPS ? 0 : dot(sub(p, a), ab) / l2
}

export function closestOnSegment(p: Vec2, a: Vec2, b: Vec2): { point: Vec2; t: number; d: number } {
  const t = Math.max(0, Math.min(1, projectT(p, a, b)))
  const point = lerp(a, b, t)
  return { point, t, d: dist(p, point) }
}

export const distToSegment = (p: Vec2, a: Vec2, b: Vec2) => closestOnSegment(p, a, b).d

/** proper intersection of segments p1p2 and p3p4: parameters along each, or undefined (parallel / no hit) */
export function segmentIntersection(p1: Vec2, p2: Vec2, p3: Vec2, p4: Vec2): { t: number; u: number; point: Vec2 } | undefined {
  const r = sub(p2, p1)
  const s = sub(p4, p3)
  const den = cross(r, s)
  if (Math.abs(den) < EPS) return undefined
  const qp = sub(p3, p1)
  const t = cross(qp, s) / den
  const u = cross(qp, r) / den
  if (t < -EPS || t > 1 + EPS || u < -EPS || u > 1 + EPS) return undefined
  return { t, u, point: lerp(p1, p2, t) }
}

/* ------------------------------------------------------------------ floors and walls */

export function nodeMap(f: Pick<Floor, 'nodes'>): Map<string, Vec2> {
  return new Map(f.nodes.map((n) => [n.id, n]))
}

export function wallEnds(f: Pick<Floor, 'nodes'>, w: Pick<Wall, 'a' | 'b'>, nodes = nodeMap(f)): [Vec2, Vec2] | undefined {
  const a = nodes.get(w.a)
  const b = nodes.get(w.b)
  return a && b ? [a, b] : undefined
}

export const wallLength = (f: Pick<Floor, 'nodes'>, w: Wall) => {
  const e = wallEnds(f, w)
  return e ? dist(e[0], e[1]) : 0
}

/** the polygon of a room from its node loop */
export function roomPolygon(f: Pick<Floor, 'nodes'>, loop: string[], nodes = nodeMap(f)): Vec2[] {
  const out: Vec2[] = []
  for (const id of loop) {
    const n = nodes.get(id)
    if (n) out.push({ x: n.x, z: n.z })
  }
  return out
}

/** how many walls meet at each node */
export function nodeDegree(f: Pick<Floor, 'walls'>): Map<string, number> {
  const m = new Map<string, number>()
  for (const w of f.walls) {
    m.set(w.a, (m.get(w.a) ?? 0) + 1)
    m.set(w.b, (m.get(w.b) ?? 0) + 1)
  }
  return m
}

/**
 * The wall as a quad on the plan: the centre line offset by half the thickness each side, each end pushed out by
 * half a thickness where another wall meets it so corners close without gaps (butt joints that overlap cleanly).
 * Corners: [a-left, b-left, b-right, a-right].
 */
export function wallQuad(f: Pick<Floor, 'nodes' | 'walls'>, w: Wall, deg = nodeDegree(f), nodes = nodeMap(f)): Vec2[] | undefined {
  const e = wallEnds(f, w, nodes)
  if (!e) return undefined
  const [a, b] = e
  const dir = norm(sub(b, a))
  const n = perp(dir)
  const t = wallThickness(w) / 2
  const ea = (deg.get(w.a) ?? 1) > 1 ? t : 0
  const eb = (deg.get(w.b) ?? 1) > 1 ? t : 0
  const A = sub(a, mul(dir, ea))
  const B = add(b, mul(dir, eb))
  return [add(A, mul(n, t)), add(B, mul(n, t)), sub(B, mul(n, t)), sub(A, mul(n, t))]
}

/** where an opening sits on its wall: its centre, direction along the wall, and the two jamb points */
export function openingFrame(f: Pick<Floor, 'nodes' | 'walls'>, o: Opening, nodes = nodeMap(f)) {
  const w = f.walls.find((x) => x.id === o.wall)
  if (!w) return undefined
  const e = wallEnds(f, w, nodes)
  if (!e) return undefined
  const [a, b] = e
  const L = dist(a, b)
  const dir = norm(sub(b, a))
  const c = lerp(a, b, o.t)
  return {
    wall: w,
    center: c,
    dir,
    normal: perp(dir),
    length: L,
    /** distance of the centre from node a */
    s: o.t * L,
    j0: sub(c, mul(dir, o.w / 2)),
    j1: add(c, mul(dir, o.w / 2)),
    angle: Math.atan2(dir.z, dir.x),
  }
}

/** the solid stretches of a wall between its openings, as [from, to] distances from node a */
export function solidSpans(length: number, openings: { s: number; w: number }[]): [number, number][] {
  const holes = openings.map((o) => [Math.max(0, o.s - o.w / 2), Math.min(length, o.s + o.w / 2)] as [number, number]).sort((x, y) => x[0] - y[0])
  const out: [number, number][] = []
  let at = 0
  for (const [h0, h1] of holes) {
    if (h0 > at + EPS) out.push([at, h0])
    at = Math.max(at, h1)
  }
  if (length > at + EPS) out.push([at, length])
  return out
}

/* ------------------------------------------------------------------ snapping */

export const snapTo = (x: number, step: number) => (step > 0 ? Math.round(x / step) * step : x)

/** snap the direction from `from` to `p` to multiples of `stepRad` (keeps the length) */
export function snapAngle(from: Vec2, p: Vec2, stepRad = Math.PI / 4): Vec2 {
  const d = sub(p, from)
  const L = len(d)
  if (L < EPS) return p
  const a = Math.round(Math.atan2(d.z, d.x) / stepRad) * stepRad
  return { x: from.x + Math.cos(a) * L, z: from.z + Math.sin(a) * L }
}

export interface SnapTarget {
  point: Vec2
  kind: 'node' | 'wall' | 'grid' | 'free'
  id?: string
}

/** snap a plan point: nodes first, then onto walls, then the grid */
export function snapPoint(p: Vec2, floor: Pick<Floor, 'nodes' | 'walls'> | undefined, opts: { grid?: number; radius?: number } = {}): SnapTarget {
  const radius = opts.radius ?? 0.25
  if (floor) {
    let best: SnapTarget | undefined
    let bd = radius
    for (const n of floor.nodes) {
      const d = dist(p, n)
      if (d < bd) {
        bd = d
        best = { point: { x: n.x, z: n.z }, kind: 'node', id: n.id }
      }
    }
    if (best) return best
    const nodes = nodeMap(floor)
    bd = radius * 0.8
    for (const w of floor.walls) {
      const e = wallEnds(floor, w, nodes)
      if (!e) continue
      const c = closestOnSegment(p, e[0], e[1])
      if (c.d < bd) {
        bd = c.d
        const g = opts.grid ?? 0
        // slide along the wall to the grid where possible
        const L = dist(e[0], e[1])
        const s = g > 0 ? Math.max(0, Math.min(L, snapTo(c.t * L, g))) : c.t * L
        best = { point: round(lerp(e[0], e[1], L > EPS ? s / L : 0)), kind: 'wall', id: w.id }
      }
    }
    if (best) return best
  }
  if (opts.grid) return { point: { x: r3(snapTo(p.x, opts.grid)), z: r3(snapTo(p.z, opts.grid)) }, kind: 'grid' }
  return { point: p, kind: 'free' }
}
