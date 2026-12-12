/**
 * Pipes and hoses: auto-routing, editing and keeping them attached to what they connect.
 * Everything here is pure and mutates the garden it is given (a draft inside `edit`) or a plain object in tests.
 *
 * Conventions
 * - `PipeEnd.item` + `port` attach an end to an item port. For a tee branch the end is
 *   `{ item: <pipeId>, port: <fittingId> }`: it sits on that fitting of the other pipe.
 * - Heights (y) are metres above the ground. Bends lying on the ground have y = 0.
 * - `Pipe.auto` pipes are re-routed when one end moves. Dragging a bend turns that off.
 */
import { getPipeType } from '@/catalog/pipes'
import { bedPath, type Port, portsFor, ringPoints, smartWater } from '@/catalog/ports'
import { getSmart } from '@/catalog/smart'
import { getThing } from '@/catalog/things'
import { forgetFitting } from './fittings'
import { type Garden, type Item, type Pipe, type PipeEnd, uid } from '@/model/garden'
import { containerAt, plantSurface, sizeOf, worldPos } from './layout'

export interface P3 {
  x: number
  y: number
  z: number
}
type Fitting = Pipe['fittings'][number]
/** an end as callers write it: y may be left out */
export type EndInput = { item?: string; port?: string; x: number; z: number; y?: number }

const dist2 = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z)
const dist3 = (a: P3, b: P3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
const r3 = (n: number) => Math.round(n * 1000) / 1000

/* ------------------------------------------------------------------ geometry of a pipe */

export function pipePoints(p: Pick<Pipe, 'from' | 'to' | 'bends'>): P3[] {
  return [
    { x: p.from.x, y: p.from.y ?? 0, z: p.from.z },
    ...p.bends.map((b) => ({ x: b.x, y: b.y ?? 0, z: b.z })),
    { x: p.to.x, y: p.to.y ?? 0, z: p.to.z },
  ]
}

export function polyLength(pts: P3[]): number {
  let l = 0
  for (let i = 1; i < pts.length; i++) l += dist3(pts[i - 1] as P3, pts[i] as P3)
  return l
}
export const pipeLength = (p: Pick<Pipe, 'from' | 'to' | 'bends'>) => polyLength(pipePoints(p))

/** point at fraction t (0..1) of the length, plus the direction there */
export function pointAt(p: Pick<Pipe, 'from' | 'to' | 'bends'>, t: number): P3 & { dx: number; dz: number } {
  const pts = pipePoints(p)
  const total = polyLength(pts)
  let want = Math.max(0, Math.min(1, t)) * total
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1] as P3
    const b = pts[i] as P3
    const l = dist3(a, b)
    if (want <= l || i === pts.length - 1) {
      const f = l > 1e-9 ? Math.min(1, want / l) : 0
      const dx = b.x - a.x
      const dz = b.z - a.z
      const hl = Math.hypot(dx, dz) || 1
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f, dx: dx / hl, dz: dz / hl }
    }
    want -= l
  }
  const last = pts[pts.length - 1] as P3
  return { ...last, dx: 1, dz: 0 }
}

/* ------------------------------------------------------------------ ports in the world */

export interface WorldPort {
  name: string
  role: 'out' | 'in'
  x: number
  y: number
  z: number
  /** unit vector the pipe leaves along on the ground plane (0,0 when it leaves vertically) */
  dx: number
  dz: number
  vertical: boolean
}

export const itemOf = (g: Garden, id: string) => g.items.find((i) => i.id === id)
export function rootOf(g: Garden, it: Item): Item {
  let cur = it
  for (let n = 0; cur.parent && n < 8; n++) {
    const p = itemOf(g, cur.parent)
    if (!p) break
    cur = p
  }
  return cur
}

/** height of the item's base above the ground */
export function baseY(g: Garden, it: Item): number {
  if (!it.parent) return it.y ?? 0
  const p = itemOf(g, it.parent)
  if (!p) return it.y ?? 0
  if (it.thing === 'plant') return baseY(g, p) + plantSurface(p)
  return baseY(g, p) + (it.y ?? 0.02)
}

export function portsOfItem(g: Garden, it: Item): Port[] {
  if (it.thing === 'plant') return [{ name: 'in', role: 'in', x: 0, y: 0.02, z: 0, dir: 'up' }]
  return portsFor(it.thing, sizeOf(it), plantSurface(it))
}

export function worldPorts(g: Garden, it: Item): WorldPort[] {
  const wp = worldPos(g, it)
  const c = Math.cos(wp.rot)
  const s = Math.sin(wp.rot)
  const by = baseY(g, it)
  return portsOfItem(g, it).map((p) => {
    const dirs: Record<string, [number, number]> = { 'x+': [1, 0], 'x-': [-1, 0], 'z+': [0, 1], 'z-': [0, -1] }
    const d = p.dir ? dirs[p.dir] : undefined
    return {
      name: p.name,
      role: p.role,
      x: r3(wp.x + p.x * c + p.z * s),
      y: r3(by + p.y),
      z: r3(wp.z - p.x * s + p.z * c),
      dx: d ? d[0] * c + d[1] * s : 0,
      dz: d ? -d[0] * s + d[1] * c : 0,
      vertical: !d,
    }
  })
}

export function worldPort(g: Garden, itemId: string, port: string): WorldPort | undefined {
  const it = itemOf(g, itemId)
  return it ? worldPorts(g, it).find((p) => p.name === port) : undefined
}

/** a PipeEnd attached to an item port, with its coordinates filled in */
export function portEnd(g: Garden, itemId: string, port: string): PipeEnd {
  const p = worldPort(g, itemId, port)
  return { item: itemId, port, x: p?.x ?? 0, z: p?.z ?? 0, y: p?.y ?? 0 }
}

/** the end for a tee on another pipe */
export function teeEnd(g: Garden, pipeId: string, fittingId: string): PipeEnd {
  const pipe = g.pipes.find((p) => p.id === pipeId)
  const f = pipe?.fittings.find((x) => x.id === fittingId)
  const pt = pipe && f ? pointAt(pipe, f.t) : { x: 0, y: 0, z: 0 }
  return { item: pipeId, port: fittingId, x: r3(pt.x), z: r3(pt.z), y: r3(pt.y) }
}

const isTeeEnd = (g: Garden, e: EndInput) => !!e.item && g.pipes.some((p) => p.id === e.item)

/** does this item have any water port, and can it give or take water? */
export function waterRoles(g: Garden, it: Item): { out: boolean; in: boolean } {
  const ports = portsOfItem(g, it)
  return { out: ports.some((p) => p.role === 'out'), in: ports.some((p) => p.role === 'in') }
}
export const isSource = (g: Garden, it: Item) => waterRoles(g, it).out
export const isTarget = (g: Garden, it: Item) => waterRoles(g, it).in
export const isPump = (thing: string) => !!smartWater(thing)?.pump

/** complete an end: attached ends get their coordinates and default port */
export function resolveEnd(g: Garden, e: EndInput, role: 'out' | 'in', wantFar = false): PipeEnd {
  if (!e.item) return { x: e.x, z: e.z, y: e.y ?? 0 }
  if (isTeeEnd(g, e) && e.port) return teeEnd(g, e.item, e.port)
  const it = itemOf(g, e.item)
  if (!it) return { x: e.x, z: e.z, y: e.y ?? 0 }
  const ports = worldPorts(g, it)
  let name = e.port
  if (!name || !ports.some((p) => p.name === name)) {
    name = ports.find((p) => p.role === role)?.name ?? ports[0]?.name
    if (wantFar && ports.some((p) => p.name === 'far')) name = 'far'
  }
  if (!name) return { x: it.x, z: it.z, y: 0 }
  return portEnd(g, it.id, name)
}

/* ------------------------------------------------------------------ obstacles and routing */

interface Rect {
  x0: number
  x1: number
  z0: number
  z1: number
}

function rectOf(g: Garden, it: Item): Rect {
  const sz = sizeOf(it)
  const w = it.thing === 'plant' ? sz.w * 0.3 : sz.w
  const d = it.thing === 'plant' ? sz.d * 0.3 : sz.d
  const wp = worldPos(g, it)
  const c = Math.abs(Math.cos(wp.rot))
  const s = Math.abs(Math.sin(wp.rot))
  const hw = (w * c + d * s) / 2
  const hd = (w * s + d * c) / 2
  return { x0: wp.x - hw, x1: wp.x + hw, z0: wp.z - hd, z1: wp.z + hd }
}

const PASS = new Set(['path', 'greenhouse', 'tent', 'fence'])
const MARGIN = 0.1

function obstacles(g: Garden, ignore: Set<string>): Rect[] {
  const out: Rect[] = []
  for (const it of g.items) {
    if (it.parent || ignore.has(it.id) || PASS.has(it.thing)) continue
    const r = rectOf(g, it)
    out.push({ x0: r.x0 - MARGIN, x1: r.x1 + MARGIN, z0: r.z0 - MARGIN, z1: r.z1 + MARGIN })
  }
  return out
}

const inside = (r: Rect, x: number, z: number) => x > r.x0 + 1e-6 && x < r.x1 - 1e-6 && z > r.z0 + 1e-6 && z < r.z1 - 1e-6

function segFree(rects: Rect[], a: { x: number; z: number }, b: { x: number; z: number }): boolean {
  const l = dist2(a, b)
  const n = Math.max(1, Math.ceil(l / 0.04))
  for (let i = 0; i <= n; i++) {
    const x = a.x + ((b.x - a.x) * i) / n
    const z = a.z + ((b.z - a.z) * i) / n
    if (rects.some((r) => inside(r, x, z))) return false
  }
  return true
}

type Pt = { x: number; z: number }

function dedupe(pts: Pt[]): Pt[] {
  const out: Pt[] = []
  for (const p of pts) {
    const last = out[out.length - 1]
    if (last && dist2(last, p) < 1e-3) continue
    out.push(p)
  }
  // drop collinear middle points
  const res: Pt[] = []
  for (const p of out) {
    while (res.length >= 2) {
      const a = res[res.length - 2] as Pt
      const b = res[res.length - 1] as Pt
      const cross = (b.x - a.x) * (p.z - b.z) - (b.z - a.z) * (p.x - b.x)
      if (Math.abs(cross) < 1e-6) res.pop()
      else break
    }
    res.push(p)
  }
  return res
}

/** corners of an orthogonal route a→b that keeps clear of the rects. First and last entries are a and b. */
export function routeGround(g: Garden, a: Pt, b: Pt, ignore: Set<string>): { pts: Pt[]; clear: boolean } {
  const rects = obstacles(g, ignore)
  const aligned = Math.abs(a.x - b.x) < 1e-3 || Math.abs(a.z - b.z) < 1e-3
  if (aligned && segFree(rects, a, b)) return { pts: dedupe([a, b]), clear: true }
  const m1 = { x: b.x, z: a.z }
  const m2 = { x: a.x, z: b.z }
  // prefer the L whose first leg is the longer one: fewer surprises
  const first = Math.abs(a.x - b.x) >= Math.abs(a.z - b.z) ? [m1, m2] : [m2, m1]
  for (const m of first) if (segFree(rects, a, m) && segFree(rects, m, b)) return { pts: dedupe([a, m, b]), clear: true }

  // A* on a grid with a turn penalty
  const hx = g.size.w / 2 + 0.3
  const hz = g.size.d / 2 + 0.3
  const cell = Math.max(0.1, Math.max(g.size.w, g.size.d) / 160)
  const W = Math.ceil((hx * 2) / cell)
  const H = Math.ceil((hz * 2) / cell)
  const toCell = (p: Pt) => ({ i: Math.max(0, Math.min(W - 1, Math.round((p.x + hx) / cell))), j: Math.max(0, Math.min(H - 1, Math.round((p.z + hz) / cell))) })
  const toPt = (i: number, j: number): Pt => ({ x: i * cell - hx, z: j * cell - hz })
  const blocked = new Uint8Array(W * H)
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const p = toPt(i, j)
      if (rects.some((r) => inside(r, p.x, p.z))) blocked[j * W + i] = 1
    }
  const s = toCell(a)
  const e = toCell(b)
  blocked[s.j * W + s.i] = 0
  blocked[e.j * W + e.i] = 0
  const DIRS = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const
  const N = W * H * 4
  const gScore = new Float64Array(N).fill(Number.POSITIVE_INFINITY)
  const from = new Int32Array(N).fill(-1)
  const open: { k: number; f: number }[] = []
  const h = (i: number, j: number) => Math.abs(i - e.i) + Math.abs(j - e.j)
  const push = (k: number, f: number) => {
    open.push({ k, f })
    let c = open.length - 1
    while (c > 0) {
      const p = (c - 1) >> 1
      if ((open[p] as { f: number }).f <= (open[c] as { f: number }).f) break
      ;[open[p], open[c]] = [open[c] as { k: number; f: number }, open[p] as { k: number; f: number }]
      c = p
    }
  }
  const pop = () => {
    const top = open[0] as { k: number; f: number }
    const last = open.pop() as { k: number; f: number }
    if (open.length) {
      open[0] = last
      let c = 0
      for (;;) {
        const l = c * 2 + 1
        const r = l + 1
        let m = c
        if (l < open.length && (open[l] as { f: number }).f < (open[m] as { f: number }).f) m = l
        if (r < open.length && (open[r] as { f: number }).f < (open[m] as { f: number }).f) m = r
        if (m === c) break
        ;[open[m], open[c]] = [open[c] as { k: number; f: number }, open[m] as { k: number; f: number }]
        c = m
      }
    }
    return top
  }
  for (let d = 0; d < 4; d++) {
    const k = (s.j * W + s.i) * 4 + d
    gScore[k] = 0
    push(k, h(s.i, s.j))
  }
  let goal = -1
  const TURN = 6
  let guard = 0
  while (open.length && guard++ < 400000) {
    const { k } = pop()
    const d = k & 3
    const cellIdx = k >> 2
    const i = cellIdx % W
    const j = (cellIdx / W) | 0
    if (i === e.i && j === e.j) {
      goal = k
      break
    }
    for (let nd = 0; nd < 4; nd++) {
      const [di, dj] = DIRS[nd] as readonly [number, number]
      const ni = i + di
      const nj = j + dj
      if (ni < 0 || nj < 0 || ni >= W || nj >= H || blocked[nj * W + ni]) continue
      const nk = (nj * W + ni) * 4 + nd
      const ng = (gScore[k] as number) + 1 + (nd === d ? 0 : TURN)
      if (ng < (gScore[nk] as number)) {
        gScore[nk] = ng
        from[nk] = k
        push(nk, ng + h(ni, nj))
      }
    }
  }
  if (goal < 0) {
    // nothing clear: go straight round the side and say so
    return { pts: dedupe([a, first[0] as Pt, b]), clear: false }
  }
  const cells: { i: number; j: number }[] = []
  for (let k = goal; k >= 0; k = from[k] as number) {
    const ci = k >> 2
    cells.push({ i: ci % W, j: (ci / W) | 0 })
  }
  cells.reverse()
  // corners only
  const pathPts: Pt[] = [a]
  const orient: ('h' | 'v')[] = []
  for (let n = 1; n < cells.length; n++) {
    const c0 = cells[n - 1] as { i: number; j: number }
    const c1 = cells[n] as { i: number; j: number }
    const o: 'h' | 'v' = c1.j === c0.j ? 'h' : 'v'
    if (orient[orient.length - 1] !== o) {
      if (orient.length) pathPts.push(toPt(c0.i, c0.j))
      orient.push(o)
    }
  }
  pathPts.push(b)
  // pathPts[k] -> pathPts[k+1] runs along orient[k]: make every leg exactly axis-aligned
  const o2 = orient
  for (let n = 1; n < pathPts.length - 1; n++) {
    const prev = pathPts[n - 1] as Pt
    const cur = pathPts[n] as Pt
    if (o2[n - 1] === 'h') cur.z = prev.z
    else cur.x = prev.x
  }
  const lastO = o2[o2.length - 1]
  const lastC = pathPts[pathPts.length - 2] as Pt
  if (pathPts.length > 2) {
    if (lastO === 'h') lastC.z = b.z
    else lastC.x = b.x
  }
  return { pts: dedupe(pathPts), clear: true }
}

/* ------------------------------------------------------------------ routing a whole pipe */

const LIFT = 0.06
const STANDOFF = 0.12

interface EndPlan {
  /** the end point itself */
  end: P3
  /** points going outward from the end, ending at ground level at `exit` */
  pre: P3[]
  exit: Pt
  rootId?: string
}

function clampTo(r: Rect, other: Pt): { side: 'x+' | 'x-' | 'z+' | 'z-'; pt: Pt } {
  const cx = (r.x0 + r.x1) / 2
  const cz = (r.z0 + r.z1) / 2
  const ex = (other.x - cx) / Math.max(1e-6, (r.x1 - r.x0) / 2)
  const ez = (other.z - cz) / Math.max(1e-6, (r.z1 - r.z0) / 2)
  if (Math.abs(ex) >= Math.abs(ez)) {
    const z = Math.min(r.z1 - 0.05, Math.max(r.z0 + 0.05, other.z))
    return ex >= 0 ? { side: 'x+', pt: { x: r.x1 + STANDOFF, z } } : { side: 'x-', pt: { x: r.x0 - STANDOFF, z } }
  }
  const x = Math.min(r.x1 - 0.05, Math.max(r.x0 + 0.05, other.x))
  return ez >= 0 ? { side: 'z+', pt: { x, z: r.z1 + STANDOFF } } : { side: 'z-', pt: { x, z: r.z0 - STANDOFF } }
}

function planEnd(g: Garden, e: EndInput, other: Pt): EndPlan {
  const end: P3 = { x: e.x, y: e.y ?? 0, z: e.z }
  const it = e.item && !isTeeEnd(g, e) ? itemOf(g, e.item) : undefined
  if (!it) return { end, pre: [], exit: { x: e.x, z: e.z } }
  const root = rootOf(g, it)
  const wp = worldPorts(g, it).find((p) => p.name === e.port)
  const rect = rectOf(g, root)
  const topY = baseY(g, root) + sizeOf(root).h
  // a side port on a loose item: leave straight out of it
  if (wp && !wp.vertical && root.id === it.id) {
    const off = { x: r3(end.x + wp.dx * STANDOFF), z: r3(end.z + wp.dz * STANDOFF) }
    const pre: P3[] = [{ x: off.x, y: end.y, z: off.z }]
    if (end.y > 0.04) pre.push({ x: off.x, y: 0, z: off.z })
    return { end, pre, exit: off, rootId: root.id }
  }
  const lift = Math.max(topY, end.y) + LIFT
  const side = clampTo(rect, other)
  const ex = { x: r3(side.pt.x), z: r3(side.pt.z) }
  const pre: P3[] = []
  if (Math.abs(lift - end.y) > 0.005) pre.push({ x: end.x, y: r3(lift), z: end.z })
  pre.push({ x: ex.x, y: r3(lift), z: ex.z }, { x: ex.x, y: 0, z: ex.z })
  return { end, pre, exit: ex, rootId: root.id }
}

/** local→world for a container's drip tail */
function tailPoints(g: Garden, it: Item, entry: Port | undefined): P3[] {
  const t = getThing(it.thing)
  if (!t) return []
  const wp = worldPos(g, it)
  const c = Math.cos(wp.rot)
  const s = Math.sin(wp.rot)
  const by = baseY(g, it)
  const w = (l: { x: number; z: number }, y: number): P3 => ({ x: r3(wp.x + l.x * c + l.z * s), y: r3(by + y), z: r3(wp.z - l.x * s + l.z * c) })
  const ports = portsOfItem(g, it)
  const pin = ports.find((p) => p.name === 'in')
  if (!pin || !entry) return []
  if (t.round) return ringPoints(sizeOf(it).w, pin.y).slice(0, 7).map((p) => w(p, p.y))
  return bedPath(sizeOf(it).w, sizeOf(it).d, pin.y).slice(0, -1).map((p) => w(p, p.y))
}

const EMITTER_KINDS = new Set(['drip', 'soaker'])

/** (re)compute the bends of a pipe from its two ends */
export function routePipe(g: Garden, pipe: Pipe): { clear: boolean } {
  const type = getPipeType(pipe.kind)
  const fromE = pipe.from
  const toE = pipe.to
  const toItem = toE.item && !isTeeEnd(g, toE) ? itemOf(g, toE.item) : undefined
  const tailed = !!toItem && !!type && EMITTER_KINDS.has(type.kind) && !!getThing(toItem.thing)?.holdsPlants

  // tailed lines arrive at the feed point `in`, then run along the bed to `far` (the end of the pipe)
  const inEnd: PipeEnd = tailed && toItem ? portEnd(g, toItem.id, 'in') : toE
  const fromPlan = planEnd(g, fromE, inEnd)
  const toPlan = planEnd(g, inEnd, fromPlan.exit)
  const ignore = new Set<string>([fromPlan.rootId, toPlan.rootId].filter(Boolean) as string[])
  const ground = routeGround(g, fromPlan.exit, toPlan.exit, ignore)
  const mid = ground.pts.map((p) => ({ x: r3(p.x), y: 0, z: r3(p.z) }))
  const toPre = [...toPlan.pre].reverse()
  const tail = tailed && toItem ? [{ ...toPlan.end }, ...tailPoints(g, toItem, portsOfItem(g, toItem).find((p) => p.name === 'in'))].slice(1) : []
  const pts: P3[] = [...fromPlan.pre, ...mid, ...toPre.slice(1)]
  // toPlan.pre reversed starts with the ground exit point (already in mid); end of it is the point above the port
  if (tailed) pts.push({ ...toPlan.end }, ...tail)
  // remove the end points themselves (they live in from/to) and duplicates
  const out: P3[] = []
  for (const p of pts) {
    const last = out[out.length - 1]
    if (last && dist3(last, p) < 1e-3) continue
    out.push(p)
  }
  const first = pipePoints(pipe)[0] as P3
  const lastEnd = pipePoints(pipe).slice(-1)[0] as P3
  while (out.length && dist3(out[0] as P3, first) < 1e-3) out.shift()
  while (out.length && dist3(out[out.length - 1] as P3, lastEnd) < 1e-3) out.pop()
  pipe.bends = out.map((p) => ({ x: p.x, y: p.y, z: p.z }))
  return { clear: ground.clear }
}

/* ------------------------------------------------------------------ making pipes */

/** which pipe type to use for a new run from here to there */
export function defaultKind(g: Garden, from: EndInput, to: EndInput): string {
  const toIt = to.item && !isTeeEnd(g, to) ? itemOf(g, to.item) : undefined
  const toThing = toIt ? getThing(toIt.thing) : undefined
  const toSoil = !!toThing?.holdsPlants && !['dwc-bucket', 'tower'].includes(toIt?.thing ?? '')
  const toPlant = toIt?.thing === 'plant'
  if (from.item && isTeeEnd(g, from)) {
    const parent = g.pipes.find((p) => p.id === from.item)
    const pt = parent ? getPipeType(parent.kind) : undefined
    if (pt?.kind === 'sprinkler') return 'pvc-16'
    return parent?.kind ?? 'pvc-16'
  }
  const fromIt = from.item ? itemOf(g, from.item) : undefined
  if (!fromIt) return 'hose-13'
  if (fromIt.thing === 'tap') return 'hose-13'
  if (isPump(fromIt.thing)) return toPlant ? 'micro-4' : toSoil ? 'drip-16' : 'pvc-16'
  if (fromIt.thing === 'tank' || fromIt.thing === 'rain-barrel') return toSoil || toPlant ? 'hose-13' : 'pvc-16'
  // a valve or other inline part: carry on with whatever feeds it
  const feeder = g.pipes.find((p) => p.to.item === fromIt.id)
  if (feeder) return feeder.kind
  return 'hose-13'
}

/**
 * Lay a new pipe from one end to another, routed along the ground around beds, with rises and drops to the
 * ports. Ends may be just `{ item }` (a sensible port is picked) or exact points. Returns the new pipe.
 */
export function connectPipe(g: Garden, fromEnd: EndInput, toEnd: EndInput, kind?: string): Pipe {
  const k0 = kind && getPipeType(kind) ? kind : defaultKind(g, fromEnd, toEnd)
  const type = getPipeType(k0)
  const toIt = toEnd.item && !isTeeEnd(g, toEnd) ? itemOf(g, toEnd.item) : undefined
  const tailed = !!toIt && !!type && EMITTER_KINDS.has(type.kind) && !!getThing(toIt.thing)?.holdsPlants
  const from = resolveEnd(g, fromEnd, 'out')
  const to = resolveEnd(g, tailed && toIt ? { item: toIt.id, port: 'far', x: 0, z: 0 } : toEnd, 'in')
  const pipe: Pipe = { id: uid('w'), kind: k0, auto: true, from, to, bends: [], fittings: [] }
  routePipe(g, pipe)
  g.pipes.push(pipe)
  return pipe
}

/** plain-words name of what an end is attached to */
export function endName(g: Garden, e: EndInput): string {
  if (!e.item) return 'open ground'
  const pipe = g.pipes.find((p) => p.id === e.item)
  if (pipe) return `the ${getPipeType(pipe.kind)?.name.toLowerCase() ?? 'pipe'}`
  const it = itemOf(g, e.item)
  if (!it) return 'open ground'
  return it.label ?? (it.thing === 'plant' ? 'the plant' : (getThing(it.thing)?.name ?? getSmart(it.thing)?.name ?? it.thing))
}

/* ------------------------------------------------------------------ editing */

export function flipPipe(p: Pipe) {
  const f = p.from
  p.from = p.to
  p.to = f
  p.bends = [...p.bends].reverse()
  for (const fit of p.fittings) fit.t = r3(1 - fit.t)
}

export function retypePipe(p: Pipe, kind: string): boolean {
  if (!getPipeType(kind)) return false
  p.kind = kind
  return true
}

/** remove a pipe. Branches that hung off its tees keep their other end and lose the tee. */
export function deletePipe(g: Garden, id: string) {
  const gone = g.pipes.find((p) => p.id === id)
  if (!gone) return
  g.pipes = g.pipes.filter((p) => p.id !== id)
  for (const p of g.pipes)
    for (const e of [p.from, p.to]) if (e.item === id) {
      e.item = undefined
      e.port = undefined
    }
}

export function addFitting(g: Garden, pipeId: string, kind: Fitting['kind'], t: number): Fitting | undefined {
  const p = g.pipes.find((x) => x.id === pipeId)
  if (!p) return
  const f: Fitting = { id: uid('f'), kind, t: Math.max(0.02, Math.min(0.98, r3(t))) }
  p.fittings.push(f)
  return f
}

export function removeFitting(g: Garden, pipeId: string, fittingId: string) {
  const p = g.pipes.find((x) => x.id === pipeId)
  if (!p) return
  p.fittings = p.fittings.filter((f) => f.id !== fittingId)
  forgetFitting(p, fittingId)
  // a branch on a removed tee is detached
  for (const q of g.pipes)
    for (const e of [q.from, q.to]) if (e.item === pipeId && e.port === fittingId) {
      e.item = undefined
      e.port = undefined
    }
}

/** evenly spaced drippers over the last stretch of a plain pipe or hose */
export function addDrippers(g: Garden, pipeId: string, count = 4): number {
  const p = g.pipes.find((x) => x.id === pipeId)
  if (!p || pipeLength(p) < 0.2) return 0
  for (let i = 0; i < count; i++) addFitting(g, pipeId, 'dripper', 0.95 - (i * 0.4) / Math.max(1, count))
  return count
}

/** a tee splits off a branch you can drag to a new target. Without a target the branch is a short stub. */
export function splitAtTee(g: Garden, pipeId: string, t: number, target?: EndInput): { fitting: Fitting; branch: Pipe } | undefined {
  const p = g.pipes.find((x) => x.id === pipeId)
  if (!p) return
  const f = addFitting(g, pipeId, 'tee', t)
  if (!f) return
  const from = teeEnd(g, pipeId, f.id)
  const parentType = getPipeType(p.kind)
  const kind = parentType?.kind === 'sprinkler' ? 'pvc-16' : p.kind
  let branch: Pipe
  if (target) {
    branch = connectPipe(g, from, target, kind)
  } else {
    const at = pointAt(p, f.t)
    let nx = -at.dz
    let nz = at.dx
    const reach = 0.6
    const out = (s: number) => Math.abs(at.x + nx * reach * s) > g.size.w / 2 || Math.abs(at.z + nz * reach * s) > g.size.d / 2
    if (out(1) && !out(-1)) {
      nx = -nx
      nz = -nz
    }
    branch = { id: uid('w'), kind, auto: false, from, to: { x: r3(at.x + nx * reach), z: r3(at.z + nz * reach), y: 0 }, bends: [], fittings: [] }
    if (from.y > 0.05) branch.bends.push({ x: r3(at.x), z: r3(at.z), y: 0 })
    g.pipes.push(branch)
  }
  return { fitting: f, branch }
}

export function moveBend(p: Pipe, i: number, x: number, z: number, y?: number) {
  const b = p.bends[i]
  if (!b) return
  b.x = r3(x)
  b.z = r3(z)
  if (y !== undefined) b.y = r3(y)
  p.auto = false
}

/** add a bend on the segment nearest to (x, z); returns its index */
export function insertBend(p: Pipe, x: number, z: number): number {
  const pts = pipePoints(p)
  let best = 0
  let bd = Number.POSITIVE_INFINITY
  let bf = 0
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i] as P3
    const b = pts[i + 1] as P3
    const dx = b.x - a.x
    const dz = b.z - a.z
    const l2 = dx * dx + dz * dz
    const f = l2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2))
    const d = Math.hypot(a.x + dx * f - x, a.z + dz * f - z)
    if (d < bd) {
      bd = d
      best = i
      bf = f
    }
  }
  const a = pts[best] as P3
  const b = pts[best + 1] as P3
  p.bends.splice(best, 0, { x: r3(x), z: r3(z), y: r3(a.y + (b.y - a.y) * bf) })
  p.auto = false
  return best
}

export function removeBend(p: Pipe, i: number) {
  if (!p.bends[i]) return
  p.bends.splice(i, 1)
  p.auto = false
}

/** move a loose end (no item) or re-attach it to another port / tee */
export function setEnd(g: Garden, p: Pipe, which: 'from' | 'to', e: EndInput) {
  const role = which === 'from' ? 'out' : 'in'
  p[which] = resolveEnd(g, e, role)
  if (p.auto) routePipe(g, p)
  else p.auto = false
}

/* ------------------------------------------------------------------ staying attached */

const eq = (a: number | undefined, b: number | undefined) => Math.abs((a ?? 0) - (b ?? 0)) < 1e-4

/**
 * Keep every attached pipe end on its port after items move, and re-lay auto pipes whose ends moved.
 * Pipes whose item was deleted lose that attachment (the end stays where it was); a pipe left with
 * no attached end at all is removed.
 */
export function reattachPipes(g: Garden) {
  if (!g.pipes.length) return
  const itemIds = new Set(g.items.map((i) => i.id))
  const lost = new Set<string>()
  const moved = new Set<string>()
  const ends = (p: Pipe) => [p.from, p.to] as const

  const sync = (p: Pipe, e: PipeEnd, x: number, y: number, z: number) => {
    if (!eq(e.x, x) || !eq(e.z, z) || !eq(e.y, y)) {
      e.x = r3(x)
      e.z = r3(z)
      e.y = r3(y)
      moved.add(p.id)
    }
  }

  // item-attached ends
  for (const p of g.pipes)
    for (const e of ends(p)) {
      if (!e.item) continue
      if (g.pipes.some((q) => q.id === e.item)) continue // tee ends handled below
      if (!itemIds.has(e.item)) {
        e.item = undefined
        e.port = undefined
        lost.add(p.id)
        continue
      }
      const wp = worldPort(g, e.item, e.port ?? '')
      if (!wp) {
        e.item = undefined
        e.port = undefined
        lost.add(p.id)
        continue
      }
      sync(p, e, wp.x, wp.y, wp.z)
    }

  const reroute = (p: Pipe) => {
    if (p.auto && moved.has(p.id)) routePipe(g, p)
  }
  const teeBranches = () => g.pipes.filter((p) => ends(p).some((e) => e.item && g.pipes.some((q) => q.id === e.item)))
  const plain = g.pipes.filter((p) => !teeBranches().includes(p))
  for (const p of plain) reroute(p)

  // tee ends, parents first (up to a few levels of branches)
  for (let pass = 0; pass < 4; pass++)
    for (const p of teeBranches()) {
      for (const e of ends(p)) {
        if (!e.item) continue
        const parent = g.pipes.find((q) => q.id === e.item)
        if (!parent) continue
        const f = parent.fittings.find((x) => x.id === e.port)
        if (!f) {
          e.item = undefined
          e.port = undefined
          lost.add(p.id)
          continue
        }
        const pt = pointAt(parent, f.t)
        sync(p, e, pt.x, pt.y, pt.z)
      }
      reroute(p)
    }

  if (lost.size) {
    const dead = new Set<string>()
    for (const p of g.pipes) if (lost.has(p.id) && !p.from.item && !p.to.item) dead.add(p.id)
    if (dead.size) g.pipes = g.pipes.filter((p) => !dead.has(p.id))
    // branches that hung off a removed pipe
    for (const p of g.pipes)
      for (const e of ends(p)) if (e.item && !g.pipes.some((q) => q.id === e.item) && !itemIds.has(e.item)) {
        e.item = undefined
        e.port = undefined
      }
  }
}

/** pipes touching an item (ends attached to any of its ports) */
export const pipesOf = (g: Garden, itemId: string) => g.pipes.filter((p) => p.from.item === itemId || p.to.item === itemId)

/** where along a pipe (0..1 of its length) is nearest to a ground point */
export function nearestT(p: Pick<Pipe, 'from' | 'to' | 'bends'>, x: number, z: number): number {
  const pts = pipePoints(p)
  const total = polyLength(pts) || 1
  let run = 0
  let best = 0
  let bd = Number.POSITIVE_INFINITY
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i] as P3
    const b = pts[i + 1] as P3
    const dx = b.x - a.x
    const dz = b.z - a.z
    const l2 = dx * dx + dz * dz
    const f = l2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2))
    const d = Math.hypot(a.x + dx * f - x, a.z + dz * f - z)
    const seg = dist3(a, b)
    if (d < bd) {
      bd = d
      best = (run + seg * f) / total
    }
    run += seg
  }
  return Math.max(0.03, Math.min(0.97, best))
}

/** the item with a water inlet under a ground point (plants and beds first, then loose items) */
export function targetAt(g: Garden, x: number, z: number): Item | undefined {
  const c = containerAt(g, x, z)
  if (c) return c
  return g.items.find((it) => {
    if (it.parent || it.thing === 'plant' || !waterRoles(g, it).in) return false
    const r = rectOf(g, it)
    return x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1
  })
}
