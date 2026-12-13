/**
 * Things that go wrong on their own: a pump seizes, the power goes out, a heat wave arrives, a drip line clogs,
 * a tank leaks, a probe drifts. They happen at a rate you choose (`faultRate`, 0 = never), arrive by seeded dice
 * (the same run always breaks the same things), and each has a cause you can find and a fix.
 */
import { unit } from '../rng'
import { emit } from '../events'
import type { World } from '../types'

export type FaultKind = 'pump-seized' | 'pump-burnt' | 'air-pump-failed' | 'light-failed' | 'outage' | 'heat-wave' | 'cold-snap' | 'clog' | 'leak' | 'probe-drift'

export interface ActiveFault {
  id: string
  kind: FaultKind
  item?: string
  startT: number
  /** sim ms it ends by itself (outages, weather); undefined = until someone fixes it */
  endT?: number
  /** the real reason, for a "reveal the cause" view and for tests */
  cause: string
  /** how to fix it: 'clean' | 'repair' | 'seal' | 'calibrate' | 'none' */
  fix: string
}

export interface FaultState {
  active: ActiveFault[]
  /** item -> why its power is cut (a failed pump, light) */
  down: Record<string, string>
  /** container id -> clog 0..1 */
  clog: Record<string, number>
  /** tank id -> litres per hour leaking */
  leak: Record<string, number>
  /** a spell of unusual weather added to the real one */
  shift?: { until: number; dT: number; kind: 'heat-wave' | 'cold-snap' }
  /** the last hour index the dice were rolled for */
  lastHour: number
  /** until when the whole place is without mains power */
  outageUntil: number
}

export const newFaultState = (): FaultState => ({ active: [], down: {}, clog: {}, leak: {}, lastHour: -1, outageUntil: 0 })

const DAY = 86_400_000
const HOUR = 3_600_000

/** per-day chance for each kind, for one item (or for the whole place) at faultRate 1 */
const RATE: Record<FaultKind, number> = {
  'pump-seized': 0.0025,
  'pump-burnt': 0.0012,
  'air-pump-failed': 0.003,
  'light-failed': 0.0015,
  outage: 0.018,
  'heat-wave': 0.01,
  'cold-snap': 0.006,
  clog: 0.004,
  leak: 0.0015,
  'probe-drift': 0.004,
}

const nameOf = (w: World, id: string) => w.names[id] ?? 'the part'
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

function begin(w: World, f: ActiveFault) {
  const fs = w.faultState
  fs.active.push(f)
  const name = f.item ? nameOf(w, f.item) : ''
  switch (f.kind) {
    case 'pump-seized':
      fs.down[f.item as string] = 'jammed'
      emit(w, `${cap(name)} has stopped and nothing comes out of the line. Feel it: is it humming (jammed) or silent (burnt out)? Check the intake.`, 'bad', f.item)
      break
    case 'pump-burnt':
      fs.down[f.item as string] = 'burnt out'
      emit(w, `${cap(name)} has stopped and it is silent. Check the power, then the motor.`, 'bad', f.item)
      break
    case 'air-pump-failed':
      fs.down[f.item as string] = 'stopped'
      emit(w, `${cap(name)} stopped bubbling. The water will lose oxygen, fast on a warm day.`, 'bad', f.item)
      break
    case 'light-failed':
      fs.down[f.item as string] = 'burnt out'
      emit(w, `${cap(name)} went dark.`, 'bad', f.item)
      break
    case 'outage':
      emit(w, 'The power went out. Pumps, lights and fans are off until it comes back.', 'bad')
      break
    case 'heat-wave':
      emit(w, `A heat wave is moving in: about ${Math.round(fs.shift?.dT ?? 8)} degrees hotter than normal for a few days. Shade, cool the water, run the fans.`, 'warn')
      break
    case 'cold-snap':
      emit(w, `A cold snap: about ${Math.round(-(fs.shift?.dT ?? -8))} degrees colder than normal for a day or two. Cover outdoor plants, check your heaters.`, 'warn')
      break
    case 'clog':
      emit(w, `Flow through ${name} is dropping. Something is clogging the line: algae, scale or roots. Clean it.`, 'warn', f.item)
      break
    case 'leak':
      emit(w, `${cap(name)} is losing water slowly. Look for a drip at a fitting or a crack, and seal it.`, 'warn', f.item)
      break
    case 'probe-drift':
      emit(w, `${cap(name)} has started to read oddly. Compare it with a hand test and recalibrate it.`, 'warn', f.item)
      break
  }
}

/** fix something by hand. Returns whether anything was fixed. */
export function repairFault(w: World, item: string, how: 'clean' | 'repair' | 'seal' | 'calibrate'): boolean {
  const fs = w.faultState
  let done = false
  fs.active = fs.active.filter((f) => {
    if (f.item !== item) return true
    const ok = f.fix === how || (how === 'repair' && f.fix !== 'seal' && f.fix !== 'calibrate')
    if (!ok) return true
    done = true
    delete fs.down[item]
    delete fs.clog[item]
    delete fs.leak[item]
    if (f.kind === 'probe-drift') {
      delete w.faults[item]
      delete w.faultAt[item]
    }
    return false
  })
  if (done) emit(w, `${cap(nameOf(w, item))} is fixed.`, 'good', item)
  return done
}

const has = (w: World, kind: FaultKind, item?: string) => w.faultState.active.some((f) => f.kind === kind && f.item === item)

/** roll the dice once per sim hour */
export function rollFaults(w: World): void {
  const rate = w.options.faultRate
  const fs = w.faultState
  // expire timed ones
  fs.active = fs.active.filter((f) => {
    if (f.endT !== undefined && w.t >= f.endT) {
      if (f.kind === 'outage') emit(w, 'The power is back.', 'good')
      if (f.kind === 'heat-wave' || f.kind === 'cold-snap') {
        emit(w, 'The weather is back to normal.', 'info')
        fs.shift = undefined
        w.nowUntil = 0
      }
      return false
    }
    return true
  })
  if (!(rate > 0)) return
  const hour = Math.floor(w.t / HOUR)
  if (hour === fs.lastHour) return
  const hours = fs.lastHour < 0 ? 1 : Math.min(48, hour - fs.lastHour)
  fs.lastHour = hour
  const p = (kind: FaultKind, extra = 1) => RATE[kind] * rate * extra * (hours / 24)
  const roll = (kind: FaultKind, id: string) => unit(w.seed, 'fault', kind, id, hour)

  const acts = Object.values(w.circuit.actuators)
  for (const a of acts) {
    if (fs.down[a.item]) continue
    if (a.kind === 'pump' && roll('pump-seized', a.item) < p('pump-seized') + p('pump-burnt')) {
      const jam = unit(w.seed, 'which', a.item, hour) < 0.68
      begin(w, { id: `f${hour}-${a.item}`, kind: jam ? 'pump-seized' : 'pump-burnt', item: a.item, startT: w.t, cause: jam ? 'debris in the impeller' : 'worn-out motor', fix: jam ? 'clean' : 'repair' })
    } else if (a.kind === 'airpump' && roll('air-pump-failed', a.item) < p('air-pump-failed')) begin(w, { id: `f${hour}-${a.item}`, kind: 'air-pump-failed', item: a.item, startT: w.t, cause: 'diaphragm split', fix: 'repair' })
    else if (a.kind === 'light' && roll('light-failed', a.item) < p('light-failed')) begin(w, { id: `f${hour}-${a.item}`, kind: 'light-failed', item: a.item, startT: w.t, cause: 'driver failed', fix: 'repair' })
  }
  if (acts.length && fs.outageUntil <= w.t && roll('outage', 'grid') < p('outage')) {
    const len = (1 + Math.floor(unit(w.seed, 'outlen', hour) * 7)) * HOUR
    fs.outageUntil = w.t + len
    begin(w, { id: `f${hour}-outage`, kind: 'outage', startT: w.t, endT: w.t + len, cause: 'grid failure', fix: 'none' })
  }
  const outdoorsish = w.zones.some((z) => z.env !== 'indoor')
  if (outdoorsish && !fs.shift) {
    if (roll('heat-wave', 'sky') < p('heat-wave')) {
      const len = (2 + Math.floor(unit(w.seed, 'hwlen', hour) * 3)) * DAY
      fs.shift = { until: w.t + len, dT: 7 + unit(w.seed, 'hwdt', hour) * 5, kind: 'heat-wave' }
      w.nowUntil = 0
      begin(w, { id: `f${hour}-heat`, kind: 'heat-wave', startT: w.t, endT: w.t + len, cause: 'weather', fix: 'none' })
    } else if (roll('cold-snap', 'sky') < p('cold-snap')) {
      const len = (1 + Math.floor(unit(w.seed, 'cslen', hour) * 2)) * DAY
      fs.shift = { until: w.t + len, dT: -(6 + unit(w.seed, 'csdt', hour) * 5), kind: 'cold-snap' }
      w.nowUntil = 0
      begin(w, { id: `f${hour}-cold`, kind: 'cold-snap', startT: w.t, endT: w.t + len, cause: 'weather', fix: 'none' })
    }
  }
  for (const t of Object.values(w.tanks)) {
    if (!has(w, 'leak', t.id) && roll('leak', t.id) < p('leak')) {
      fs.leak[t.id] = 0.3 + unit(w.seed, 'leakrate', t.id, hour) * 0.9
      begin(w, { id: `f${hour}-${t.id}`, kind: 'leak', item: t.id, startT: w.t, cause: 'cracked fitting', fix: 'seal' })
    }
  }
  // drip lines and channels clog where there is algae or scale to clog them
  for (const c of w.containers) {
    if (c.hydro !== 'nft' || has(w, 'clog', c.id)) continue
    const tank = c.supply ? w.tanks[c.supply] : undefined
    const chem = tank?.chem ?? c.chem
    if (!chem) continue
    const scale = chem.ions.Ca > 70 && chem.alk > 1 ? 1 : 0
    const k = 1 + 15 * chem.algae + 2 * scale + 3 * Math.max(0, chem.pathogen - 0.3)
    if (roll('clog', c.id) < p('clog', k)) {
      fs.clog[c.id] = 0.4
      begin(w, { id: `f${hour}-${c.id}`, kind: 'clog', item: c.id, startT: w.t, cause: chem.algae > 0.15 ? 'algae in the line' : scale ? 'mineral scale' : 'root fibres', fix: 'clean' })
    }
  }
  for (const s of Object.values(w.circuit.sensors)) {
    if (w.faults[s.item] || has(w, 'probe-drift', s.item)) continue
    if (!/ph|ec/.test(s.smartId)) continue
    if (roll('probe-drift', s.item) < p('probe-drift')) {
      w.faults[s.item] = 'drift'
      w.faultAt[s.item] = w.t
      begin(w, { id: `f${hour}-${s.item}`, kind: 'probe-drift', item: s.item, startT: w.t, cause: 'probe out of calibration', fix: 'calibrate' })
    }
  }
}

/** called each tick: cut power to broken things and during outages, grow clogs and leaks */
export function applyFaults(w: World, dt: number): void {
  const fs = w.faultState
  const out = fs.outageUntil > w.t
  if (out || Object.keys(fs.down).length)
    for (const a of Object.values(w.circuit.actuators)) {
      if (out || fs.down[a.item]) w.duty[a.item] = 0
    }
  if (out) for (const l of Object.values(w.lights)) w.duty[l.id] = 0
  for (const [id, lph] of Object.entries(fs.leak)) {
    const t = w.tanks[id]
    if (t) t.volumeL = Math.max(0, t.volumeL - (lph * dt) / 3600)
  }
  for (const id of Object.keys(fs.clog)) fs.clog[id] = Math.min(1, (fs.clog[id] as number) + (0.08 * dt) / 86_400)
}

/** is this item stopped by a fault, and why (for the status line) */
export const downReason = (w: World, item: string): string | undefined => (w.faultState.outageUntil > w.t ? 'no power' : w.faultState.down[item])
