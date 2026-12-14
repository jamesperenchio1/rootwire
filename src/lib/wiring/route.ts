/**
 * Where a cable runs in the 3D garden. Pure maths: world points in metres (x, y up, z).
 * Short runs sag in a gentle catenary; long runs drop to the ground, run along it, and climb up.
 */
import { getBoard } from '@/catalog'
import { getSmart } from '@/catalog/smart'
import type { Garden, Item, Wire } from '@/model/garden'
import { sizeOf, worldPos } from '../layout'

export type V3 = [number, number, number]

/** height of an item's base above the ground (children sit at their parent's base plus their own y) */
export function baseY(g: Garden, it: Item): number {
  let y = 0
  let cur: Item | undefined = it
  let hops = 0
  while (cur && hops++ < 6) {
    y += cur.y ?? 0
    cur = cur.parent ? g.items.find((i) => i.id === cur?.parent) : undefined
  }
  return y
}

/** the point on an item where a pin's cable leaves it (the pin area for boards, the top for others) */
export function pinPoint(g: Garden, it: Item, pin: string): V3 {
  const w = worldPos(g, it)
  const sz = sizeOf(it)
  let lx = 0
  let lz = 0
  const sm = getSmart(it.thing)
  if (sm?.isBoard) {
    const b = getBoard(sm.catalogId)
    const p = b?.pins.find((x) => x.name === pin)
    if (b && p) {
      const same = b.pins.filter((x) => x.side === p.side)
      const max = Math.max(1, ...same.map((x) => x.index))
      const f = p.index / max - 0.5
      lz = p.side === 'left' || p.side === 'top' ? -sz.d * 0.4 : sz.d * 0.4
      lx = f * sz.w * 0.8
    }
  } else {
    // parts: a spot just in front of the top, spread by pin so cables do not start in one point
    const n = Math.max(1, pin.length)
    lx = ((pin.charCodeAt(0) % 5) - 2) * (sz.w / 10) * (n > 0 ? 1 : 0)
  }
  const c = Math.cos(w.rot)
  const s = Math.sin(w.rot)
  return [w.x + lx * c + lz * s, baseY(g, it) + sz.h * (sm?.isBoard ? 1.15 : 0.9), w.z - lx * s + lz * c]
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/** a hanging cable between two points: lowest in the middle */
export function hang(a: V3, b: V3, sag: number, steps = 10, floor = 0.006): V3[] {
  const out: V3[] = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const y = Math.max(floor, lerp(a[1], b[1], t) - sag * 4 * t * (1 - t))
    out.push([lerp(a[0], b[0], t), y, lerp(a[2], b[2], t)])
  }
  return out
}

/** the top of the thing an item stands in (so a cable can climb out of a tank or box) */
function hostTop(g: Garden, it: Item): number {
  const host = it.parent ? g.items.find((i) => i.id === it.parent) : undefined
  return host ? baseY(g, host) + sizeOf(host).h : baseY(g, it) + sizeOf(it).h
}
/** where the outermost host stands on the ground, and how far its edge is from the centre */
function rootHost(g: Garden, it: Item): Item {
  let cur = it
  let hops = 0
  while (cur.parent && hops++ < 6) {
    const p = g.items.find((i) => i.id === cur.parent)
    if (!p) break
    cur = p
  }
  return cur
}

/**
 * The points a wire's cable passes through. `lane` and `lanes` spread parallel cables
 * (all the wires between the same two parts) so they lie side by side, not on top of each other.
 */
export function cablePath(g: Garden, w: Wire, lane = 0, lanes = 1): V3[] | undefined {
  const ia = g.items.find((i) => i.id === w.from.item)
  const ib = g.items.find((i) => i.id === w.to.item)
  if (!ia || !ib) return undefined
  const a = pinPoint(g, ia, w.from.pin)
  const b = pinPoint(g, ib, w.to.pin)
  const d = Math.hypot(a[0] - b[0], a[2] - b[2])
  const off = (lane - (lanes - 1) / 2) * 0.012
  if (w.clips?.length) {
    // hand-routed: leave each part upward, then pass through every clip in order
    const lift = (p: V3): V3 => [p[0], p[1] + 0.05, p[2]]
    return [a, lift(a), ...w.clips.map((c) => [c.x + off, c.y, c.z + off] as V3), lift(b), b]
  }
  const sameHost = ia.parent && ia.parent === ib.parent
  if (d < 0.9 || sameHost) {
    // a short loose cable with a bit of slack, bowed sideways by its lane
    const dx = b[0] - a[0]
    const dz = b[2] - a[2]
    const len = Math.hypot(dx, dz) || 1
    const nx = -dz / len
    const nz = dx / len
    const pts = hang(a, b, Math.min(0.12, 0.03 + d * 0.18), 12)
    return pts.map((p, i) => {
      const t = i / (pts.length - 1)
      const bow = off + Math.sin(t * Math.PI) * 0.015 * (lane % 2 ? -1 : 1)
      return [p[0] + nx * bow, p[1], p[2] + nz * bow] as V3
    })
  }
  // long run: climb out of the host, drop to the ground beside it, run along the ground, climb in
  const ha = rootHost(g, ia)
  const hb = rootHost(g, ib)
  const wa = worldPos(g, ha)
  const wb = worldPos(g, hb)
  const dirX = (b[0] - a[0]) / (d || 1)
  const dirZ = (b[2] - a[2]) / (d || 1)
  const nx = -dirZ
  const nz = dirX
  const reach = (h: Item) => Math.max(sizeOf(h).w, sizeOf(h).d) / 2 + 0.06
  const ga: V3 = [wa.x + dirX * reach(ha) + nx * off, 0.012, wa.z + dirZ * reach(ha) + nz * off]
  const gb: V3 = [wb.x - dirX * reach(hb) + nx * off, 0.012, wb.z - dirZ * reach(hb) + nz * off]
  const topA = Math.max(hostTop(g, ia), a[1]) + 0.04
  const topB = Math.max(hostTop(g, ib), b[1]) + 0.04
  const out: V3[] = []
  out.push(a)
  out.push([a[0], topA, a[2]])
  // arc over the wall of the host and down to the ground
  out.push([lerp(a[0], ga[0], 0.5), topA, lerp(a[2], ga[2], 0.5)])
  out.push([ga[0], lerp(topA, ga[1], 0.45), ga[2]])
  out.push(ga)
  // along the ground
  const steps = Math.max(2, Math.round(Math.hypot(gb[0] - ga[0], gb[2] - ga[2]) / 0.8))
  for (let i = 1; i < steps; i++) {
    const t = i / steps
    out.push([lerp(ga[0], gb[0], t), 0.012, lerp(ga[2], gb[2], t)])
  }
  out.push(gb)
  out.push([gb[0], lerp(topB, gb[1], 0.45), gb[2]])
  out.push([lerp(b[0], gb[0], 0.5), topB, lerp(b[2], gb[2], 0.5)])
  out.push([b[0], topB, b[2]])
  out.push(b)
  return out
}

/** the lane of each wire among those joining the same two parts */
export function lanesOf(wires: Wire[]): Map<string, { lane: number; lanes: number }> {
  const groups = new Map<string, Wire[]>()
  for (const w of wires) {
    const k = [w.from.item, w.to.item].sort().join('|')
    groups.set(k, [...(groups.get(k) ?? []), w])
  }
  const out = new Map<string, { lane: number; lanes: number }>()
  for (const list of groups.values()) list.forEach((w, i) => out.set(w.id, { lane: i, lanes: list.length }))
  return out
}
