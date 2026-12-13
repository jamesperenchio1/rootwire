import type { Dir } from './geom'

export interface Pt {
  x: number
  y: number
}

/** a smooth cable between two pins that leaves each pin the way it faces */
export function wirePath(a: Pt, ao: Dir, b: Pt, bo: Dir): string {
  const d = Math.hypot(a.x - b.x, a.y - b.y)
  const k = Math.min(260, Math.max(46, d * 0.45))
  return `M ${a.x} ${a.y} C ${a.x + ao.x * k} ${a.y + ao.y * k}, ${b.x + bo.x * k} ${b.y + bo.y * k}, ${b.x} ${b.y}`
}

/** the middle of the curve (for the little dot you tap) */
export function wireMid(a: Pt, ao: Dir, b: Pt, bo: Dir): Pt {
  const d = Math.hypot(a.x - b.x, a.y - b.y)
  const k = Math.min(260, Math.max(46, d * 0.45))
  const c1 = { x: a.x + ao.x * k, y: a.y + ao.y * k }
  const c2 = { x: b.x + bo.x * k, y: b.y + bo.y * k }
  return { x: (a.x + 3 * c1.x + 3 * c2.x + b.x) / 8, y: (a.y + 3 * c1.y + 3 * c2.y + b.y) / 8 }
}

/**
 * A tidy cable: it leaves each pin straight out, runs in orthogonal segments with rounded corners, and takes its own
 * lane (`lane` shifts the middle run) so neighbouring cables sit side by side instead of piling up. Returns the SVG
 * path and a point on the longest run for the cable's tag.
 */
export function routeCable(a: Pt, ao: Dir, b: Pt, bo: Dir, lane = 0): { d: string; mid: Pt; ends: [Pt, Pt] } {
  const stub = 22 + Math.abs(lane) * 0.5
  const sa = { x: a.x + ao.x * stub, y: a.y + ao.y * stub }
  const sb = { x: b.x + bo.x * stub, y: b.y + bo.y * stub }
  const pts: Pt[] = [a, sa]
  const horizA = ao.x !== 0
  const horizB = bo.x !== 0
  if (horizA && horizB) {
    // both leave sideways: meet on a vertical run
    let mx = ao.x === bo.x ? (ao.x > 0 ? Math.max(sa.x, sb.x) : Math.min(sa.x, sb.x)) + ao.x * 14 : (sa.x + sb.x) / 2
    mx += lane
    pts.push({ x: mx, y: sa.y }, { x: mx, y: sb.y })
  } else if (!horizA && !horizB) {
    let my = ao.y === bo.y ? (ao.y > 0 ? Math.max(sa.y, sb.y) : Math.min(sa.y, sb.y)) + ao.y * 14 : (sa.y + sb.y) / 2
    my += lane
    pts.push({ x: sa.x, y: my }, { x: sb.x, y: my })
  } else if (horizA) pts.push({ x: sb.x + lane * 0.3, y: sa.y }, { x: sb.x + lane * 0.3, y: sb.y })
  else pts.push({ x: sa.x, y: sb.y + lane * 0.3 }, { x: sb.x, y: sb.y + lane * 0.3 })
  pts.push(sb, b)
  // drop repeated points
  const p = pts.filter((q, i) => i === 0 || Math.hypot(q.x - (pts[i - 1] as Pt).x, q.y - (pts[i - 1] as Pt).y) > 0.5)
  let d = `M ${(p[0] as Pt).x} ${(p[0] as Pt).y}`
  for (let i = 1; i < p.length - 1; i++) {
    const prev = p[i - 1] as Pt
    const cur = p[i] as Pt
    const next = p[i + 1] as Pt
    const r = Math.min(12, Math.hypot(cur.x - prev.x, cur.y - prev.y) / 2, Math.hypot(next.x - cur.x, next.y - cur.y) / 2)
    const l1 = Math.hypot(cur.x - prev.x, cur.y - prev.y) || 1
    const l2 = Math.hypot(next.x - cur.x, next.y - cur.y) || 1
    d += ` L ${cur.x + ((prev.x - cur.x) / l1) * r} ${cur.y + ((prev.y - cur.y) / l1) * r} Q ${cur.x} ${cur.y} ${cur.x + ((next.x - cur.x) / l2) * r} ${cur.y + ((next.y - cur.y) / l2) * r}`
  }
  const last = p[p.length - 1] as Pt
  d += ` L ${last.x} ${last.y}`
  let best = 0
  let mid = a
  for (let i = 1; i < p.length; i++) {
    const l = Math.hypot((p[i] as Pt).x - (p[i - 1] as Pt).x, (p[i] as Pt).y - (p[i - 1] as Pt).y)
    if (l > best) {
      best = l
      mid = { x: ((p[i] as Pt).x + (p[i - 1] as Pt).x) / 2, y: ((p[i] as Pt).y + (p[i - 1] as Pt).y) / 2 }
    }
  }
  return { d, mid, ends: [sa, sb] }
}
