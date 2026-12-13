/**
 * Dosing pumps: a peristaltic pump on a bottle of concentrate puts a measured amount into the reservoir beside it.
 * Runs once per step after the duty of every actuator is known. A pump with no reservoir within reach does nothing
 * (and says so once); an empty reservoir takes nothing.
 */
import { getSmart } from '@/catalog/smart'
import { doseResult, DOSE_INFO } from '@/lib/dosing'
import { worldPos } from '@/lib/layout'
import { emit, emitOnce } from './events'
import type { World } from './types'

/** how far from a reservoir a dosing pump can stand and still reach it, metres */
const REACH_M = 1.5

type Sess = { ml: number; ph0: number; ec0: number }
const sessions = new WeakMap<World, Record<string, Sess>>()
const targets = new WeakMap<World, Record<string, string | null>>()

function targetOf(w: World, id: string): string | null {
  let t = targets.get(w)
  if (!t) targets.set(w, (t = {}))
  if (id in t) return t[id] as string | null
  const it = w.byId.get(id)
  let best: string | null = null
  if (it) {
    const p = worldPos(w.garden, it)
    let bd = REACH_M
    for (const r of w.garden.items) {
      const isRes = w.tanks[r.id] !== undefined || (w.cIndex[r.id] !== undefined && w.containers[w.cIndex[r.id] as number]?.hydro === 'bucket')
      if (!isRes) continue
      const q = worldPos(w.garden, r)
      const d = Math.hypot(q.x - p.x, q.z - p.z)
      if (d <= bd) {
        bd = d
        best = r.id
      }
    }
  }
  t[id] = best
  return best
}

const solOf = (w: World, id: string) => {
  const t = w.tanks[id]
  if (t) return t
  const ci = w.cIndex[id]
  const c = ci !== undefined ? w.containers[ci] : undefined
  return c?.hydro === 'bucket' ? c : undefined
}

const name = (w: World, id: string) => w.byId.get(id)?.label ?? getSmart(w.byId.get(id)?.thing ?? '')?.name ?? id

export function runDosers(w: World, dt: number): void {
  let sess = sessions.get(w)
  if (!sess) sessions.set(w, (sess = {}))
  for (const a of Object.values(w.circuit.actuators)) {
    if (a.kind !== 'doser') continue
    const sm = getSmart(a.smartId)
    if (!sm?.dose) continue
    const d = Math.min(1, w.duty[a.item] ?? 0)
    const tid = targetOf(w, a.item)
    const sol = tid ? solOf(w, tid) : undefined
    if (d > 1e-4) {
      if (!sol || !tid) {
        emitOnce(w, `nodose:${a.item}`, 3600, `${name(w, a.item)} is running but there is no tank within reach to dose. Stand it right beside a tank or bucket.`, 'warn', a.item)
        continue
      }
      if (sol.volumeL < 0.5) continue
      const ml = sm.dose.mlPerS * d * dt
      const s = (sess[a.item] ??= { ml: 0, ph0: sol.ph, ec0: sol.ec })
      s.ml += ml
      const r = doseResult(sol, sm.dose.kind, ml)
      sol.ph = r.ph
      sol.ec = r.ec
    } else {
      const s = sess[a.item]
      if (s && sol && tid) {
        delete sess[a.item]
        if (s.ml >= 0.05)
          emit(w, `${name(w, a.item)} dosed ${s.ml < 10 ? s.ml.toFixed(1) : Math.round(s.ml)} mL of ${DOSE_INFO[sm.dose.kind].name} into ${name(w, tid)} (pH ${s.ph0.toFixed(1)} → ${sol.ph.toFixed(1)}, EC ${s.ec0.toFixed(2)} → ${sol.ec.toFixed(2)}).`, 'info', a.item)
      }
    }
  }
}
