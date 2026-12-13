/**
 * Water in the garden: how much comes out of each pipe, bed and plant.
 *
 * The network is a graph of nodes (ports, tees, points along drip lines) joined by edges (pipe runs, pumps,
 * valves). Heads are solved with a damped Newton method on node continuity, so tees split flow, loops and
 * several sources work, and a pump settles at the point where its curve meets the system's.
 *
 * Losses: Hazen-Williams friction per pipe type and length, minor losses per bend / fitting, and elevation.
 * Pipes are one-way (from → to); a pipe drawn backwards carries nothing, and the warnings say so.
 */
import { getPipeType, type PipeType } from '@/catalog/pipes'
import { DEFAULT_LEVEL, DEFAULT_TAP_BAR, pumpSpecFor, smartWater } from '@/catalog/ports'
import { getThing } from '@/catalog/things'
import type { Garden, Item, Pipe } from '@/model/garden'
import { irrigationDemand, readIrrigation, tubeBoreMm } from './irrigation'
import { baseY, itemOf, pipePoints, pointAt, polyLength, portsOfItem, rootOf, worldPorts } from './pipes'
import { containerAt, sizeOf } from './layout'
import { dripperLph, fittingOpen } from './fittings'

export const G = 9.81
/** metres of water head per bar */
export const M_PER_BAR = 10.197

export interface WaterState {
  /** pumps run when true; smart valves are open when true; a tap is open unless false */
  on: Record<string, boolean>
  /** tap pressure in bar (default 3) */
  tapBar?: Record<string, number>
  /** how full a tank is, 0..1 (default 0.7) */
  level?: Record<string, number>
  /** hand valves along a pipe (fitting id → open). Open unless false */
  valves?: Record<string, boolean>
}

/** every pump and valve on, every tap open */
export function allOn(g: Garden): WaterState {
  const on: Record<string, boolean> = {}
  for (const it of g.items) {
    const sw = smartWater(it.thing)
    if (sw?.pump || (sw && it.thing.startsWith('valve'))) on[it.id] = true
    if (it.thing === 'tap') on[it.id] = true
  }
  return { on }
}

export interface PipeResult {
  /** L/min entering the pipe */
  inLpm: number
  /** L/min leaving the far end */
  outLpm: number
  /** L/min put out along the pipe by emitters, soaking and drippers */
  emittedLpm: number
  /** m/s at the start of the pipe */
  velocity: number
  startBar: number
  endBar: number
  lengthM: number
  /** L/min this pipe's own emitters and open end put into each bed, pot, plant or tank */
  delivers: Record<string, number>
  /** drip lines: the weakest emitter as a share of its rated flow (1 = all good) */
  evenness?: number
}

export interface Solution {
  /** L/min entering each pipe */
  flows: Record<string, number>
  /** bar at each pipe end (`pipeId:from`, `pipeId:to`) and each tee / fitting (`fittingId`) */
  pressures: Record<string, number>
  /** L/min that ends up in each bed, pot, tank or plant */
  deliveries: Record<string, number>
  /** L/min that runs onto the ground instead */
  wasted: number
  pipes: Record<string, PipeResult>
  /** pumps that are on: L/min and head gained */
  pumps: Record<string, { lpm: number; headM: number }>
  warnings: string[]
  converged: boolean
}

/** Hazen-Williams head loss in metres for a flow in L/min through a length (m) of pipe */
export function hazenWilliamsHead(lpm: number, lengthM: number, C: number, innerMm: number): number {
  return resistance(lengthM, C, innerMm) * (lpm / 60000) ** 1.852
}
const resistance = (L: number, C: number, dMm: number) => (10.67 * L) / (C ** 1.852 * (dMm / 1000) ** 4.87)
const area = (dMm: number) => (Math.PI * (dMm / 1000) ** 2) / 4

/* ------------------------------------------------------------------ graph */

interface Credit {
  id: string
  w: number
}
type DemandKind = 'orifice' | 'pc' | 'soak' | 'sprinkler'
interface Demand {
  kind: DemandKind
  /** orifice: area m²; pc: L/h; soak: L/h at 0.7 bar; sprinkler: L/min per √bar */
  v: number
  /** pressure at which a compensating emitter reaches its rated flow, m */
  minM?: number
  credits: Credit[]
  pipeId?: string
  /** drip emitters: rated L/h, to compare against */
  rated?: number
}
interface Node {
  key: string
  z: number
  fixed?: number
  dem: Demand[]
  deg: number
}
interface Edge {
  a: number
  b: number
  kind: 'pipe' | 'pump' | 'valve'
  R: number
  Km: number
  Qmax?: number
  Hmax?: number
  curve?: 'linear' | 'quadratic'
  pipeId?: string
  /** index of this edge among its pipe's edges */
  seq?: number
}

const PC_MIN_M = 3

/** the pipe kinds that can feed a bed through a manifold: a soaker seeps along its own length, a sprinkler sprays */
const feedable = (kind: PipeType['kind']) => kind === 'pipe' || kind === 'hose' || kind === 'drip'

/** the bore a run is laid in: a per-pipe `params.pipeMm` (mm) wins over the catalogue figure */
function boreMm(p: Pipe, fallback: number): number {
  const v = p.params?.pipeMm
  return typeof v === 'number' && v > 0.5 ? v : fallback
}

/**
 * A drip line that ends in a bed with a configured system uses *that* tube as its bore, so a 4 mm or
 * 16 mm line behaves as it was built. A per-pipe `params.pipeMm` still wins over both.
 */
function boreForPipe(p: Pipe, type: PipeType, g: Garden): number {
  const target = p.to.item ? itemOf(g, p.to.item) : undefined
  const irr = type.kind === 'drip' && target ? readIrrigation(target) : undefined
  return boreMm(p, irr ? tubeBoreMm(irr.tubeMm) : type.innerMm)
}

function demandQ(d: Demand, Pm: number): number {
  const ps = 0.5 * (Pm + Math.sqrt(Pm * Pm + 1e-4)) // smooth max(P,0)
  switch (d.kind) {
    case 'orifice':
      return 0.8 * d.v * Math.sqrt(2 * G * ps)
    case 'pc':
    {
      // a pressure-compensating emitter: rises with the square root of pressure, then levels off (smoothly)
      const x = Math.sqrt(ps / (d.minM ?? PC_MIN_M))
      return ((d.v / 3.6e6) * x) / (1 + x ** 4) ** 0.25
    }
    case 'soak':
      return (d.v / 3.6e6) * Math.sqrt(ps / (0.7 * M_PER_BAR))
    case 'sprinkler':
      return (d.v / 60000) * Math.sqrt(ps / M_PER_BAR)
  }
}
const nodeDemand = (n: Node, P: number) => {
  let q = 0
  for (const d of n.dem) q += demandQ(d, P)
  return q
}

function edgeEval(e: Edge, delta: number): { Q: number; Gc: number } {
  if (e.kind === 'pump') {
    const Qmax = e.Qmax as number
    const Hmax = e.Hmax as number
    const s = Math.min(1.5, 1 + delta / Hmax)
    if (s >= 1.5) return { Q: Qmax * (e.curve === 'linear' ? 1.5 : Math.sqrt(1.5)), Gc: 1e-9 }
    if (e.curve === 'linear') return { Q: Qmax * s, Gc: Qmax / Hmax }
    // quadratic curve H = Hmax (1 - (Q/Qmax)^2); carried on as a straight line below s0 so Newton never sits on a flat spot
    const s0 = 0.02
    if (s >= s0) return { Q: Qmax * Math.sqrt(s), Gc: Qmax / (2 * Hmax * Math.sqrt(s)) }
    return { Q: Qmax * (Math.sqrt(s0) + (s - s0) / (2 * Math.sqrt(s0))), Gc: Qmax / (2 * Hmax * Math.sqrt(s0)) }
  }
  const { R, Km } = e
  if (delta <= 0) {
    // pipes are one-way: a little leak keeps the maths well behaved
    const g0 = (1 / (1.852 * R * 1e-7 ** 0.852 + 2 * Km * 1e-7 + 1e-12)) * 0.01
    return { Q: delta * g0, Gc: g0 }
  }
  let hi = Number.POSITIVE_INFINITY
  if (R > 0) hi = (delta / R) ** (1 / 1.852)
  if (Km > 0) hi = Math.min(hi, Math.sqrt(delta / Km))
  let lo = 0
  for (let i = 0; i < 70; i++) {
    const mid = (lo + hi) / 2
    const loss = R * mid ** 1.852 + Km * mid * mid
    if (loss > delta) hi = mid
    else lo = mid
  }
  const Q = (lo + hi) / 2
  const Qf = Math.max(Q, 1e-7)
  const dh = 1.852 * R * Qf ** 0.852 + 2 * Km * Qf
  return { Q, Gc: 1 / Math.max(dh, 1e-9) }
}

/* sparse symmetric solve by minimum-degree elimination (no fill on tree-like networks) */
function solveSym(n: number, diag: number[], adj: Map<number, number>[], rhs: number[]): number[] {
  const alive = new Array<boolean>(n).fill(true)
  const rec: { k: number; nb: [number, number][]; akk: number; r: number }[] = []
  for (let step = 0; step < n; step++) {
    let k = -1
    let best = Number.POSITIVE_INFINITY
    for (let i = 0; i < n; i++) if (alive[i] && (adj[i] as Map<number, number>).size < best) {
      best = (adj[i] as Map<number, number>).size
      k = i
      if (best <= 1) break
    }
    alive[k] = false
    const nb = [...(adj[k] as Map<number, number>).entries()]
    const akk = diag[k] as number
    for (const [j, akj] of nb) {
      ;(rhs[j] as number) -= (akj / akk) * (rhs[k] as number)
      ;(diag[j] as number) -= (akj * akj) / akk
      ;(adj[j] as Map<number, number>).delete(k)
    }
    for (let x = 0; x < nb.length; x++)
      for (let y = x + 1; y < nb.length; y++) {
        const [j, akj] = nb[x] as [number, number]
        const [l, akl] = nb[y] as [number, number]
        const d = (akj * akl) / akk
        ;(adj[j] as Map<number, number>).set(l, ((adj[j] as Map<number, number>).get(l) ?? 0) - d)
        ;(adj[l] as Map<number, number>).set(j, ((adj[l] as Map<number, number>).get(j) ?? 0) - d)
      }
    rec.push({ k, nb, akk, r: rhs[k] as number })
  }
  const x = new Array<number>(n).fill(0)
  for (let i = rec.length - 1; i >= 0; i--) {
    const { k, nb, akk, r } = rec[i] as (typeof rec)[number]
    let s = r
    for (const [j, akj] of nb) s -= akj * (x[j] as number)
    x[k] = s / akk
  }
  return x
}

/* ------------------------------------------------------------------ build */

const pipeName = (_g: Garden, p: Pipe) => {
  const t = getPipeType(p.kind)
  return `the ${t ? t.name.toLowerCase() : 'pipe'}`
}

function bendK(pts: { x: number; y: number; z: number }[], i0: number, i1: number, hose: boolean): number {
  let K = 0
  for (let i = Math.max(1, i0); i < Math.min(pts.length - 1, i1); i++) {
    const a = pts[i - 1] as (typeof pts)[number]
    const b = pts[i] as (typeof pts)[number]
    const c = pts[i + 1] as (typeof pts)[number]
    const ux = b.x - a.x
    const uy = b.y - a.y
    const uz = b.z - a.z
    const vx = c.x - b.x
    const vy = c.y - b.y
    const vz = c.z - b.z
    const lu = Math.hypot(ux, uy, uz)
    const lv = Math.hypot(vx, vy, vz)
    if (lu < 1e-6 || lv < 1e-6) continue
    const cos = Math.max(-1, Math.min(1, (ux * vx + uy * vy + uz * vz) / (lu * lv)))
    const ang = Math.acos(cos) // 0 = straight on
    if (ang < 0.2) continue
    K += 0.5 * Math.min(1, ang / (Math.PI / 2)) * (hose ? 1.5 : 1)
  }
  return K
}

interface Built {
  nodes: Node[]
  edges: Edge[]
  index: Map<string, number>
  /** pipe → node keys of its ends + split nodes, for pressure reporting */
  pipeNodes: Map<string, { from: number; to: number; fit: [string, number][] }>
  pumpEdges: { item: Item; edge: number; spec: { maxFlowLph: number; maxHeadM: number } }[]
  warnings: string[]
  /** per-pipe emitters: for evenness */
  chunkDemands: Map<string, Demand[]>
}

function build(g: Garden, st: WaterState): Built {
  const nodes: Node[] = []
  const edges: Edge[] = []
  const index = new Map<string, number>()
  const warnings: string[] = []
  const pipeNodes: Built['pipeNodes'] = new Map()
  const pumpEdges: Built['pumpEdges'] = []
  const chunkDemands = new Map<string, Demand[]>()

  const node = (key: string, z: number): number => {
    let i = index.get(key)
    if (i === undefined) {
      i = nodes.length
      index.set(key, i)
      nodes.push({ key, z, dem: [], deg: 0 })
    }
    return i
  }
  const edge = (e: Edge) => {
    edges.push(e)
    ;(nodes[e.a] as Node).deg++
    ;(nodes[e.b] as Node).deg++
  }

  // ---- sources and parts with water ports
  for (const it of g.items) {
    const wps = worldPorts(g, it)
    if (!wps.length) continue
    const sw = smartWater(it.thing)
    if (it.thing === 'tap') {
      const out = wps.find((p) => p.name === 'out')
      if (out && st.on[it.id] !== false) {
        const n = node(`${it.id}:out`, out.y)
        ;(nodes[n] as Node).fixed = out.y + (st.tapBar?.[it.id] ?? DEFAULT_TAP_BAR) * M_PER_BAR
      }
      continue
    }
    if (it.thing === 'tank' || it.thing === 'rain-barrel') {
      const out = wps.find((p) => p.name === 'out')
      const h = sizeOf(it).h
      const lvl = Math.max(0, Math.min(1, st.level?.[it.id] ?? DEFAULT_LEVEL))
      const surface = baseY(g, it) + lvl * h
      if (out) {
        if (surface <= out.y + 0.01) {
          if (g.pipes.some((p) => p.from.item === it.id)) warnings.push(`${it.label ?? getThing(it.thing)?.name ?? 'The tank'} is empty, so nothing comes out of it.`)
        } else {
          const n = node(`${it.id}:out`, out.y)
          ;(nodes[n] as Node).fixed = surface
        }
      }
      continue
    }
    if (sw?.pump) {
      if (st.on[it.id] !== true) continue
      const out = wps.find((p) => p.name === 'out')
      if (!out) continue
      const inP = wps.find((p) => p.name === 'in')
      const inConnected = !!inP && g.pipes.some((p) => (p.to.item === it.id && p.to.port === 'in') || (p.from.item === it.id && p.from.port === 'in'))
      let suction: number | undefined
      let a: number | undefined
      if (inConnected && inP) a = node(`${it.id}:in`, inP.y)
      else {
        const root = it.parent ? rootOf(g, it) : undefined
        if (root && ['tank', 'rain-barrel', 'dwc-bucket', 'tower'].includes(root.thing)) {
          const lvl = Math.max(0, Math.min(1, st.level?.[root.id] ?? DEFAULT_LEVEL))
          suction = baseY(g, root) + lvl * sizeOf(root).h
          if (suction <= out.y - 0.04 && lvl < 0.05) {
            warnings.push('The pump is sitting in an empty tank.')
            continue
          }
          a = node(`suction:${it.id}`, baseY(g, it))
          ;(nodes[a] as Node).fixed = suction
        } else {
          warnings.push('A pump is switched on but has no water to draw from. Put it in a tank, or pipe a tank to it.')
          continue
        }
      }
      const b = node(`${it.id}:out`, out.y)
      // per-item params (set by the hydro builder) override the catalogue pump curve
      const spec = pumpSpecFor(it.thing, it.params) ?? sw.pump
      pumpEdges.push({
        item: it,
        edge: edges.length,
        spec,
      })
      edge({ a, b, kind: 'pump', R: 0, Km: 0, Qmax: spec.maxFlowLph / 3.6e6, Hmax: spec.maxHeadM, curve: spec.curve ?? 'quadratic' })
      continue
    }
    // a smart valve: two ports, open when switched on
    if (sw && wps.length === 2 && wps.some((p) => p.name === 'in') && wps.some((p) => p.name === 'out')) {
      if (st.on[it.id] !== true) continue
      const pi = wps.find((p) => p.name === 'in')
      const po = wps.find((p) => p.name === 'out')
      if (!pi || !po) continue
      const a = node(`${it.id}:in`, pi.y)
      const b = node(`${it.id}:out`, po.y)
      edge({ a, b, kind: 'valve', R: 0, Km: 3 / (2 * G * area(13) ** 2) })
    }
  }

  // ---- pipes
  const teeKey = (pipeId: string, fid: string) => `tee:${pipeId}:${fid}`
  const endKey = (p: Pipe, which: 'from' | 'to'): string => {
    const e = p[which]
    if (e.item) {
      const parent = g.pipes.find((q) => q.id === e.item)
      if (parent) return parent.fittings.some((f) => f.id === e.port) ? teeKey(parent.id, e.port ?? '') : `free:${p.id}:${which}`
      if (itemOf(g, e.item)) return `${e.item}:${e.port}`
    }
    return `free:${p.id}:${which}`
  }

  for (const p of g.pipes) {
    const type = getPipeType(p.kind)
    if (!type) continue
    const pts = pipePoints(p)
    const total = polyLength(pts)
    if (total < 0.01) continue
    const emitterLine = (type.kind === 'drip' && !!type.emitterSpacingM) || type.kind === 'soaker'
    // split points: fractions
    const splits: { t: number; key: string; fit?: Pipe['fittings'][number] }[] = [
      { t: 0, key: endKey(p, 'from') },
      { t: 1, key: endKey(p, 'to') },
    ]
    for (const f of p.fittings) splits.push({ t: f.t, key: teeKey(p.id, f.id), fit: f })
    if (emitterLine) {
      const chunk = Math.max(1, total / 60)
      const n = Math.max(1, Math.ceil(total / chunk))
      for (let i = 1; i < n; i++) splits.push({ t: i / n, key: `mid:${p.id}:${i}` })
    }
    splits.sort((x, y) => x.t - y.t || (x.fit ? 1 : -1))
    const idx: number[] = []
    const tAt: number[] = []
    const posAt: ReturnType<typeof pointAt>[] = []
    for (const s of splits) {
      const pt = pointAt(p, s.t)
      posAt.push(pt)
      tAt.push(s.t)
      idx.push(node(s.key, pt.y))
    }
    const fitNodes: [string, number][] = []
    splits.forEach((s, i) => {
      if (s.fit) fitNodes.push([s.fit.id, idx[i] as number])
    })
    pipeNodes.set(p.id, { from: idx[0] as number, to: idx[idx.length - 1] as number, fit: fitNodes })

    // cumulative length at each point of the polyline
    const cum = [0]
    for (let i = 1; i < pts.length; i++) cum.push((cum[i - 1] as number) + Math.hypot((pts[i]!.x - pts[i - 1]!.x), pts[i]!.y - pts[i - 1]!.y, pts[i]!.z - pts[i - 1]!.z))
    const hose = type.kind === 'hose'
    const innerMm = boreForPipe(p, type, g)
    const A = area(innerMm)
    // a drip line that ends in a bed has a plain (hole-free) feed stretch until it reaches the bed
    let entryS = 0
    const target = p.to.item ? itemOf(g, p.to.item) : undefined
    // a bed with a drip system of its own draws its own flow, instead of the catalogue line's or an open hose's
    const irr = feedable(type.kind) && target && !g.pipes.some((q) => q.id === p.to.item) ? readIrrigation(target) : undefined
    if (type.kind === 'drip' && type.emitterSpacingM && target && getThing(target.thing)?.holdsPlants && !g.pipes.some((q) => q.id === p.to.item)) {
      entryS = total
      for (let s = 0; s <= total; s += 0.05) {
        const q = pointAt(p, s / total)
        if (containerAt(g, q.x, q.z)?.id === target.id) {
          entryS = Math.max(0, s - 0.05)
          break
        }
      }
    }
    let seq = 0
    for (let i = 1; i < splits.length; i++) {
      const a = idx[i - 1] as number
      const b = idx[i] as number
      const s0 = (tAt[i - 1] as number) * total
      const s1 = (tAt[i] as number) * total
      const len = Math.max(1e-3, s1 - s0)
      if (a === b) continue
      const prev = splits[i - 1]
      // closed hand valve: no way through. A state passed by the caller wins; otherwise the valve's
      // own setting in the garden decides, so shutting one in the inspector stops the water at once.
      const closed = prev?.fit?.kind === 'valve' && (st.valves?.[prev.fit.id] ?? fittingOpen(p, prev.fit)) === false
      const v0 = cum.findIndex((c) => c > s0 + 1e-6)
      const v1 = cum.findIndex((c) => c >= s1 - 1e-6)
      let K = bendK(pts, v0 < 0 ? pts.length : v0, v1 < 0 ? pts.length : v1, hose)
      const at = splits[i]
      if (at?.fit?.kind === 'tee') K += 0.3
      if (at?.fit?.kind === 'valve') K += 0.4
      if (!closed)
        edge({ a, b, kind: 'pipe', R: resistance(len, type.hazenC, innerMm), Km: K / (2 * G * A * A), pipeId: p.id, seq: seq++ })
      // emitters along this stretch
      const mids = [0, 1, 2, 3, 4, 5].map((k) => pointAt(p, (s0 + ((k + 0.5) / 6) * len) / total))
      const credits = creditsFor(g, mids)
      if (!irr && type.kind === 'drip' && type.emitterSpacingM && type.emitterLph && s1 - Math.max(s0, entryS) > 1e-3) {
        const count = Math.max(0, s1 - Math.max(s0, entryS)) / type.emitterSpacingM
        const rated = count * type.emitterLph
        const d: Demand = { kind: 'pc', v: rated / 2, minM: PC_MIN_M, credits, pipeId: p.id, rated: rated / 2 }
        const d2: Demand = { ...d }
        ;(nodes[a] as Node).dem.push(d)
        ;(nodes[b] as Node).dem.push(d2)
        const list = chunkDemands.get(p.id) ?? []
        list.push(d, d2)
        chunkDemands.set(p.id, list)
      } else if (type.kind === 'soaker') {
        const ref = (type.soakLphPerM ?? 12) * len
        const d: Demand = { kind: 'soak', v: ref / 2, credits, pipeId: p.id, rated: ref / 2 }
        const d2: Demand = { ...d }
        ;(nodes[a] as Node).dem.push(d)
        ;(nodes[b] as Node).dem.push(d2)
        const list = chunkDemands.get(p.id) ?? []
        list.push(d, d2)
        chunkDemands.set(p.id, list)
      }
      // a dripper fitting at the end of this stretch
      if (at?.fit?.kind === 'dripper') {
        const pt = posAt[i] as ReturnType<typeof pointAt>
        ;(nodes[b] as Node).dem.push({ kind: 'pc', v: dripperLph(p, at.fit, type.emitterLph), minM: PC_MIN_M, credits: creditsFor(g, [pt]), pipeId: p.id })
      }
    }
  }

  // ---- terminal ends: open outlets, end dripper, sprinkler, or capped
  for (const p of g.pipes) {
    const type = getPipeType(p.kind)
    const pn = pipeNodes.get(p.id)
    if (!type || !pn) continue
    const toNode = nodes[pn.to] as Node
    const capped = p.fittings.some((f) => f.kind === 'end-cap' && f.t > 0.9)
    // other pipes meeting here count too (deg is shared)
    if (toNode.deg > 1 || capped) continue
    const credits = endCredits(g, p)
    const target = p.to.item && !g.pipes.some((q) => q.id === p.to.item) ? itemOf(g, p.to.item) : undefined
    const irr = feedable(type.kind) && target ? readIrrigation(target) : undefined
    if (irr && target) {
      // a bed with its own drip system draws its whole demand at the end of the line: emitters × L/h
      const need = irrigationDemand(target, irr)
      toNode.dem.push({ kind: 'pc', v: need.lph, minM: PC_MIN_M, credits, pipeId: p.id, rated: need.lph })
    } else if (type.kind === 'sprinkler') toNode.dem.push({ kind: 'sprinkler', v: type.kFactor ?? 4, credits, pipeId: p.id })
    else if (type.kind === 'drip' && !type.emitterSpacingM) toNode.dem.push({ kind: 'pc', v: type.emitterLph ?? 4, minM: PC_MIN_M, credits, pipeId: p.id, rated: type.emitterLph ?? 4 })
    else if (type.kind === 'drip' || type.kind === 'soaker') {
      /* capped line end */
    } else toNode.dem.push({ kind: 'orifice', v: area(boreMm(p, type.innerMm)), credits, pipeId: p.id })
  }

  return { nodes, edges, index, pipeNodes, pumpEdges, warnings, chunkDemands }
}

const GROUND = '_ground'

function creditsFor(g: Garden, pts: { x: number; z: number }[]): Credit[] {
  const m = new Map<string, number>()
  for (const p of pts) {
    const c = containerAt(g, p.x, p.z)
    const id = c?.id ?? GROUND
    m.set(id, (m.get(id) ?? 0) + 1 / pts.length)
  }
  return [...m].map(([id, w]) => ({ id, w }))
}

function endCredits(g: Garden, p: Pipe): Credit[] {
  const it = p.to.item ? itemOf(g, p.to.item) : undefined
  if (!it) return creditsFor(g, [p.to])
  if (it.thing === 'plant') return [{ id: it.id, w: 1 }, ...(it.parent ? [{ id: it.parent, w: 1 }] : [])]
  return [{ id: it.id, w: 1 }]
}

/* ------------------------------------------------------------------ solve */

export function solveNetwork(g: Garden, state: WaterState): Solution {
  const out: Solution = { flows: {}, pressures: {}, deliveries: {}, wasted: 0, pipes: {}, pumps: {}, warnings: [], converged: true }
  const B = build(g, state)
  out.warnings.push(...B.warnings)
  const { nodes, edges } = B
  const n = nodes.length

  // reachability along the flow direction from sources
  const reach = new Array<boolean>(n).fill(false)
  const stack: number[] = []
  nodes.forEach((nd, i) => {
    if (nd.fixed !== undefined) {
      reach[i] = true
      stack.push(i)
    }
  })
  const outEdges: number[][] = nodes.map(() => [])
  edges.forEach((e, k) => (outEdges[e.a] as number[]).push(k))
  while (stack.length) {
    const i = stack.pop() as number
    for (const k of outEdges[i] as number[]) {
      const b = (edges[k] as Edge).b
      if (!reach[b]) {
        reach[b] = true
        stack.push(b)
      }
    }
  }

  // unknowns: reachable, non-fixed nodes
  const unk = new Array<number>(n).fill(-1)
  const list: number[] = []
  nodes.forEach((nd, i) => {
    if (reach[i] && nd.fixed === undefined) {
      unk[i] = list.length
      list.push(i)
    }
  })
  const H = new Float64Array(n)
  let maxFixed = 0
  nodes.forEach((nd) => {
    if (nd.fixed !== undefined) maxFixed = Math.max(maxFixed, nd.fixed)
  })
  const pumpBoost = B.pumpEdges.reduce((m, p) => Math.max(m, p.spec.maxHeadM), 0)
  nodes.forEach((nd, i) => {
    H[i] = nd.fixed ?? (reach[i] ? maxFixed + pumpBoost * 0.5 : nd.z)
  })
  const live = edges.map((e) => reach[e.a] && reach[e.b])
  const Q = new Float64Array(edges.length)
  const Gc = new Float64Array(edges.length)

  const residual = (h: Float64Array): { F: Float64Array; norm: number } => {
    const F = new Float64Array(list.length)
    edges.forEach((e, k) => {
      if (!live[k]) return
      const r = edgeEval(e, (h[e.a] as number) - (h[e.b] as number))
      Q[k] = r.Q
      Gc[k] = r.Gc
      const ua = unk[e.a] as number
      const ub = unk[e.b] as number
      if (ua >= 0) (F[ua] as number) -= r.Q
      if (ub >= 0) (F[ub] as number) += r.Q
    })
    let norm = 0
    list.forEach((ni, u) => {
      const nd = nodes[ni] as Node
      ;(F[u] as number) -= nodeDemand(nd, (h[ni] as number) - nd.z)
      norm = Math.max(norm, Math.abs(F[u] as number))
    })
    return { F, norm }
  }

  if (list.length) {
    let cur = residual(H)
    let it = 0
    for (; it < 120 && cur.norm > 1e-10; it++) {
      if (typeof process !== 'undefined' && process.env?.HDBG) process.stderr.write(`it ${it} norm ${cur.norm}\n`)
      const diag = new Array<number>(list.length).fill(1e-12)
      const adj = list.map(() => new Map<number, number>())
      edges.forEach((e, k) => {
        if (!live[k]) return
        const ua = unk[e.a] as number
        const ub = unk[e.b] as number
        const c = Gc[k] as number
        if (ua >= 0) (diag[ua] as number) += c
        if (ub >= 0) (diag[ub] as number) += c
        if (ua >= 0 && ub >= 0) {
          ;(adj[ua] as Map<number, number>).set(ub, ((adj[ua] as Map<number, number>).get(ub) ?? 0) - c)
          ;(adj[ub] as Map<number, number>).set(ua, ((adj[ub] as Map<number, number>).get(ua) ?? 0) - c)
        }
      })
      list.forEach((ni, u) => {
        const nd = nodes[ni] as Node
        if (!nd.dem.length) return
        const P = (H[ni] as number) - nd.z
        const d = (nodeDemand(nd, P + 1e-4) - nodeDemand(nd, P)) / 1e-4
        ;(diag[u] as number) += Math.max(0, d)
      })
      const dH = solveSym(list.length, diag, adj, [...cur.F])
      let alpha = 1
      let accepted = false
      for (let ls = 0; ls < 12; ls++) {
        const trial = Float64Array.from(H)
        list.forEach((ni, u) => {
          trial[ni] = (H[ni] as number) + alpha * Math.max(-50, Math.min(50, dH[u] as number))
        })
        const r = residual(trial)
        if (r.norm < cur.norm * (1 - 1e-4 * alpha) || ls === 11) {
          H.set(trial)
          cur = r
          accepted = true
          break
        }
        alpha *= 0.5
      }
      if (!accepted) break
    }
    out.converged = cur.norm < 1e-7
    residual(H) // refresh Q
  }

  // ---- read results
  const lpm = (q: number) => Math.round(q * 60000 * 1000) / 1000
  const bar = (ni: number) => Math.max(0, ((H[ni] as number) - (nodes[ni] as Node).z) / M_PER_BAR)
  const demandTotals = new Map<string, number>()
  const emittedBy = new Map<string, number>()
  const deliversBy = new Map<string, Map<string, number>>()
  for (const nd of nodes) {
    const ni = index(B, nd.key)
    if (!reach[ni] || !nd.dem.length) continue
    const P = (H[ni] as number) - nd.z
    for (const d of nd.dem) {
      const q = demandQ(d, P)
      if (d.pipeId) emittedBy.set(d.pipeId, (emittedBy.get(d.pipeId) ?? 0) + q)
      for (const c of d.credits) {
        demandTotals.set(c.id, (demandTotals.get(c.id) ?? 0) + q * c.w)
        if (d.pipeId && c.id !== GROUND) {
          const m = deliversBy.get(d.pipeId) ?? new Map<string, number>()
          m.set(c.id, (m.get(c.id) ?? 0) + q * c.w)
          deliversBy.set(d.pipeId, m)
        }
      }
    }
  }
  for (const [id, q] of demandTotals) {
    if (id === GROUND) out.wasted = lpm(q)
    else out.deliveries[id] = lpm(q)
  }

  const warn = (s: string) => {
    if (!out.warnings.includes(s)) out.warnings.push(s)
  }
  for (const p of g.pipes) {
    const type = getPipeType(p.kind)
    const pn = B.pipeNodes.get(p.id)
    if (!type || !pn) continue
    const pe = edges.map((e, k) => ({ e, k })).filter(({ e }) => e.pipeId === p.id).sort((a, b) => (a.e.seq ?? 0) - (b.e.seq ?? 0))
    const first = pe[0]
    const last = pe[pe.length - 1]
    const inQ = first && live[first.k] ? (Q[first.k] as number) : 0
    const outQ = last && live[last.k] ? (Q[last.k] as number) : 0
    const lenM = polyLength(pipePoints(p))
    const reached = reach[pn.from]
    const res: PipeResult = {
      inLpm: lpm(Math.max(0, inQ)),
      outLpm: lpm(Math.max(0, outQ)),
      emittedLpm: lpm(emittedBy.get(p.id) ?? 0),
      velocity: Math.round((Math.max(0, inQ) / area(boreForPipe(p, type, g))) * 100) / 100,
      startBar: reached ? Math.round(bar(pn.from) * 100) / 100 : 0,
      endBar: reach[pn.to] ? Math.round(bar(pn.to) * 100) / 100 : 0,
      lengthM: Math.round(lenM * 100) / 100,
      delivers: {},
    }
    // weakest emitter along a drip line or soaker (as a share of what it should give)
    const ds = B.chunkDemands.get(p.id)
    if (ds?.length && reached) {
      const refP = (H[pn.from] as number) - (nodes[pn.from] as Node).z
      let worst = 1
      for (const d of ds) {
        const nd = nodes.find((x) => x.dem.includes(d)) as Node
        const P = (H[index(B, nd.key)] as number) - nd.z
        const want = type.kind === 'soaker' ? demandQ(d, refP) : (d.rated ?? d.v) / 3.6e6
        if (want > 0) worst = Math.min(worst, demandQ(d, P) / want)
      }
      res.evenness = Math.round(worst * 100) / 100
    }
    for (const [id, q] of deliversBy.get(p.id) ?? []) res.delivers[id] = lpm(q)
    out.pipes[p.id] = res
    out.flows[p.id] = res.inLpm
    out.pressures[`${p.id}:from`] = res.startBar
    out.pressures[`${p.id}:to`] = res.endBar
    for (const [fid, ni] of pn.fit) out.pressures[fid] = reach[ni] ? Math.round(bar(ni) * 100) / 100 : 0

    if (reached && res.startBar > type.maxBar) warn(`Too much pressure for ${pipeName(g, p)} (${res.startBar.toFixed(1)} bar, it is rated for ${type.maxBar}). Add a pressure regulator or use a stronger pipe.`)
    if (res.inLpm > 0.5 && res.velocity > 3) warn(`Water is rushing through ${pipeName(g, p)} (${res.velocity.toFixed(1)} m/s). A wider pipe would waste less pressure.`)
    if (res.evenness !== undefined && res.evenness < 0.8 && res.inLpm > 0.01) {
      warn(`Too many drippers on ${pipeName(g, p)}: the far end gets only ${Math.round(res.evenness * 100)}% of its water. Use a shorter line, fatter feed pipe or a stronger pump.`)
    }
  }

  // pumps
  for (const pe of B.pumpEdges) {
    const e = edges[pe.edge] as Edge
    const q = Math.max(0, lpm(Q[pe.edge] as number))
    const headM = Math.round(((H[e.b] as number) - (H[e.a] as number)) * 100) / 100
    out.pumps[pe.item.id] = { lpm: q, headM }
    const maxLpm = pe.spec.maxFlowLph / 60
    if (q < maxLpm * 0.02) {
      const outNode = nodes[e.b] as Node
      if (outNode.deg <= 1) warn('A pump is on but nothing is connected to it. Connect a pipe from its outlet.')
      else {
        // how high does the water need to go?
        const lifted = nodes.some((nd, i) => reach[i] && nd.dem.length && nd.z > ((nodes[e.a] as Node).fixed ?? (nodes[e.a] as Node).z) + pe.spec.maxHeadM * 0.95)
        if (lifted) warn(`Pump can't lift water that high. It can push about ${pe.spec.maxHeadM} m up, and the end of the pipe is higher.`)
        else warn('The pump is on but almost no water is moving. Check that the end of the pipe is open and the pipes are not blocked.')
      }
    }
  }

  // pipes drawn the wrong way round
  for (const p of g.pipes) {
    const pn = B.pipeNodes.get(p.id)
    if (!pn || reach[pn.from]) continue
    const toIt = p.to.item ? itemOf(g, p.to.item) : undefined
    const fromIt = p.from.item ? itemOf(g, p.from.item) : undefined
    const role = (it: Item | undefined, port?: string) => (it ? portsOfItem(g, it).find((x) => x.name === port)?.role : undefined)
    if (role(toIt, p.to.port) === 'out' && role(fromIt, p.from.port) !== 'out') warn(`${cap(pipeName(g, p))} points the wrong way: water would have to go from a bed or pipe back to the source. Press "Flip direction".`)
  }

  // water on the ground
  if (out.wasted > 0.3) warn(`About ${out.wasted.toFixed(1)} L a minute runs onto the ground instead of into a bed or pot. Check where the pipes end.`)
  return out
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const index = (B: Built, key: string) => B.index.get(key) as number

/** the types a flow estimate needs, exported for the UI */
export type { PipeType }
