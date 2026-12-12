/**
 * Smart snapping while dragging: line the edges and middle of the moving item up with the edges and
 * middles of its neighbours (and the plot edges), and report guide lines to draw. Falls back to the grid.
 */
import { sizeOf } from '@/lib/layout'
import type { Garden } from '@/model/garden'
import { footprint } from './transform'

export interface Guide {
  /** 'x': a vertical line at x = at (spanning z a..b); 'z': a horizontal line at z = at (spanning x a..b) */
  axis: 'x' | 'z'
  at: number
  a: number
  b: number
  /** an edge of the plot rather than a neighbour */
  plot?: boolean
}

export interface SnapResult {
  x: number
  z: number
  guides: Guide[]
  /** snapped to a neighbour on that axis */
  hitX: boolean
  hitZ: boolean
}

const r3 = (x: number) => Math.round(x * 1000) / 1000
const gridSnap = (v: number, step: number) => r3(Math.round(v / step) * step)

interface Box {
  x0: number
  x1: number
  z0: number
  z1: number
}

export function snapMove(
  g: Garden,
  mover: { x: number; z: number; rot: number; w: number; d: number },
  ignore: Set<string>,
  opts: { grid?: number; tol?: number; off?: boolean } = {},
): SnapResult {
  const grid = opts.grid ?? 0.05
  const tol = opts.tol ?? 0.12
  const c = Math.abs(Math.cos(mover.rot))
  const s = Math.abs(Math.sin(mover.rot))
  const hw = (mover.w * c + mover.d * s) / 2
  const hd = (mover.w * s + mover.d * c) / 2
  if (opts.off) return { x: r3(mover.x), z: r3(mover.z), guides: [], hitX: false, hitZ: false }

  const others: { box: Box; plot?: boolean }[] = []
  for (const it of g.items) {
    if (it.parent || ignore.has(it.id)) continue
    if (it.thing === 'plant' && sizeOf(it).w < 0.5) continue
    const f = footprint(g, it)
    others.push({ box: f })
  }
  const hwp = g.size.w / 2
  const hdp = g.size.d / 2
  others.push({ box: { x0: -hwp, x1: hwp, z0: -hdp, z1: hdp }, plot: true })

  const pick = (axis: 'x' | 'z') => {
    const pos = axis === 'x' ? mover.x : mover.z
    const h = axis === 'x' ? hw : hd
    const mine = [pos - h, pos, pos + h]
    let best: { delta: number; at: number } | undefined
    for (const o of others) {
      const lo = axis === 'x' ? o.box.x0 : o.box.z0
      const hi = axis === 'x' ? o.box.x1 : o.box.z1
      const cs = o.plot ? [lo, hi, (lo + hi) / 2] : [lo, (lo + hi) / 2, hi]
      for (const m of mine) for (const cand of cs) if (Math.abs(cand - m) <= tol && (!best || Math.abs(cand - m) < Math.abs(best.delta) - 1e-9)) best = { delta: cand - m, at: cand }
    }
    return best
  }
  const bx = pick('x')
  const bz = pick('z')
  const x = bx ? r3(mover.x + bx.delta) : gridSnap(mover.x, grid)
  const z = bz ? r3(mover.z + bz.delta) : gridSnap(mover.z, grid)

  const guides: Guide[] = []
  const mBox: Box = { x0: x - hw, x1: x + hw, z0: z - hd, z1: z + hd }
  const eps = 0.004
  for (const axis of ['x', 'z'] as const) {
    if (axis === 'x' ? !bx : !bz) continue
    const lines = new Map<number, Guide>()
    const pos = axis === 'x' ? x : z
    const h = axis === 'x' ? hw : hd
    for (const o of others) {
      const lo = axis === 'x' ? o.box.x0 : o.box.z0
      const hi = axis === 'x' ? o.box.x1 : o.box.z1
      const cs = [lo, (lo + hi) / 2, hi]
      for (const m of [pos - h, pos, pos + h])
        for (const cand of cs)
          if (Math.abs(cand - m) < eps) {
            const a = axis === 'x' ? Math.min(mBox.z0, o.box.z0) : Math.min(mBox.x0, o.box.x0)
            const b = axis === 'x' ? Math.max(mBox.z1, o.box.z1) : Math.max(mBox.x1, o.box.x1)
            const key = Math.round(cand * 1000)
            const prev = lines.get(key)
            lines.set(key, { axis, at: cand, a: prev ? Math.min(prev.a, a) : a, b: prev ? Math.max(prev.b, b) : b, plot: o.plot && !prev?.plot ? true : prev?.plot })
          }
    }
    guides.push(...lines.values())
  }
  return { x, z, guides, hitX: !!bx, hitZ: !!bz }
}
