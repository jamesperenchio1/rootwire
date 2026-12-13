/** Things you can do to a running world from outside: poke an item, change options, jump in time. */
import type { Rule } from './rules'
import { newController } from './rules'
import { readSensor, sensorChannels } from './electronics'
import { doseResult, type DoseKind } from '@/lib/dosing'
import { emit } from './events'
import { resyncTime, step } from './step'
import { fillSoil } from './soil'
import type { SensorFault, SimOptions, World } from './types'

/**
 * What `poke(itemId, patch)` understands (all optional):
 *  - `on: true|false|null`   force a pump/valve/light/tap/relay on or off by hand (null gives control back)
 *  - `level: 0..1`           how hard (lights and pumps), with `on: true`
 *  - `fault: 'stuck'|'dead'|'drift'|'noisy'|null`  break a sensor (or fix it)
 *  - `fill: 0..1`            set how full a tank or bucket is
 *  - `moisture: 0..100`      set how wet a bed or pot is (same scale a soil sensor reads)
 *  - `repair: true`          replace a burnt-out part
 *  - `ecDelta`, `phDelta`   dose a reservoir or bucket by hand (nutrients raise EC, pH up/down moves pH)
 *  - `topUpL`                add plain water (dilutes EC, no pH buffer change) up to the brim
 *  - `flush: true`           empty it and refill with fresh water (EC 0.3, pH 7.0)
 * Special ids:
 *  - `@weather`  { tempC?, rainMmH?, rhPct?, cloud?, hours? }  override the weather for `hours` (default 3)
 *  - `@options`  { gardener?, noise?, gardenerHour? }
 */
export interface Poke {
  on?: boolean | null
  level?: number
  fault?: SensorFault | null
  fill?: number
  moisture?: number
  repair?: boolean
  /** pour `ml` of a concentrate into a reservoir or bucket: the pH and EC move by how much per litre (see lib/dosing) */
  doseMl?: { kind: DoseKind; ml: number }
  ecDelta?: number
  phDelta?: number
  topUpL?: number
  flush?: boolean
  rainMmH?: number
  tempC?: number
  rhPct?: number
  cloud?: number
  hours?: number
  /** `@cover`: protect outdoor plants ~3 C for `hours` (default 12); `cover: false` takes it off */
  cover?: boolean
  gardener?: boolean
  noise?: number
  gardenerHour?: number
}

export function poke(w: World, id: string, p: Poke): void {
  if (id === '@weather') {
    const patch: NonNullable<World['wxOverride']>['patch'] = {}
    if (p.rainMmH !== undefined) patch.rainMmH = p.rainMmH
    if (p.tempC !== undefined) patch.tempC = p.tempC
    if (p.rhPct !== undefined) patch.rhPct = p.rhPct
    if (p.cloud !== undefined) patch.cloud = p.cloud
    w.wxOverride = Object.keys(patch).length ? { until: w.t + (p.hours ?? 3) * 3_600_000, patch } : undefined
    w.nowUntil = 0
    return
  }
  if (id === '@cover') {
    if (p.cover === false) w.cover = undefined
    else {
      w.cover = { until: w.t + (p.hours ?? 12) * 3_600_000 }
      emit(w, 'Fleece is over the plants. It keeps the frost off, about 3 °C warmer.', 'good')
    }
    return
  }
  if (id === '@options') {
    const o: Partial<SimOptions> = {}
    if (p.gardener !== undefined) o.gardener = p.gardener
    if (p.noise !== undefined) o.noise = p.noise
    if (p.gardenerHour !== undefined) o.gardenerHour = p.gardenerHour
    Object.assign(w.options, o)
    return
  }
  if (p.on !== undefined) {
    if (p.on === null) delete w.manual[id]
    else w.manual[id] = { on: p.on, level: p.level }
  }
  if (p.fault !== undefined) {
    if (p.fault === null) {
      delete w.faults[id]
      delete w.faultAt[id]
    } else {
      // a stuck sensor freezes at what it reads right now
      const sb = w.circuit.sensors[id]
      if (sb && p.fault === 'stuck' && !w.faults[id])
        for (const ch of sensorChannels(sb.smartId)) {
          const r = readSensor(w, id, ch)
          if (r && !Number.isNaN(r.value)) w.held[`${id}:${ch}`] = r.value
        }
      w.faults[id] = p.fault
      w.faultAt[id] = w.t
    }
  }
  const tank0 = w.tanks[id]
  const ci0 = w.cIndex[id]
  const bucket0 = ci0 !== undefined && w.containers[ci0]?.hydro === 'bucket' ? w.containers[ci0] : undefined
  const sol = tank0 ?? bucket0
  if (sol) {
    if (p.flush) {
      sol.volumeL = sol.capacityL
      sol.ec = 0.3
      sol.ph = 7
    }
    if (p.topUpL !== undefined && p.topUpL > 0) {
      const add = Math.min(p.topUpL, sol.capacityL - sol.volumeL)
      if (add > 0) {
        sol.ec = (sol.ec * sol.volumeL + 0.3 * add) / (sol.volumeL + add)
        sol.ph = (sol.ph * sol.volumeL + 7.2 * add) / (sol.volumeL + add)
        sol.volumeL += add
      }
    }
    if (p.doseMl) {
      const r = doseResult(sol, p.doseMl.kind, p.doseMl.ml)
      sol.ph = r.ph
      sol.ec = r.ec
    }
    if (p.ecDelta) sol.ec = Math.min(6, Math.max(0, sol.ec + p.ecDelta))
    if (p.phDelta) sol.ph = Math.min(10, Math.max(3, sol.ph + p.phDelta))
  }
  const tank = w.tanks[id]
  if (tank && p.fill !== undefined) tank.volumeL = Math.max(0, Math.min(1, p.fill)) * tank.capacityL
  const ci = w.cIndex[id]
  const c = ci !== undefined ? w.containers[ci] : undefined
  if (c) {
    if (p.fill !== undefined && c.hydro === 'bucket') c.volumeL = Math.max(0, Math.min(1, p.fill)) * c.capacityL
    if (p.moisture !== undefined && c.kind === 'soil') {
      const x = (Math.max(0, Math.min(100, p.moisture)) - 10) / 90
      c.waterL = Math.max(c.wiltL * 0.4, c.wiltL + x * (c.satL - c.wiltL))
    }
  }
  if (p.repair) {
    delete w.burnt[id]
    emit(w, `${w.names[id] ?? 'The part'} was replaced.`, 'info', id)
  }
}

/** swap the rules while running (the controller state starts fresh) */
export function replaceRules(w: World, rules: Rule[]) {
  w.rules = rules
  w.ctrl = newController()
}

/** run `seconds` of sim time as fast as possible in steps of at most `h` seconds */
export function fastForward(w: World, seconds: number, h = 60) {
  let left = seconds
  while (left > 1e-9) {
    const dt = Math.min(h, left)
    step(w, dt)
    left -= dt
  }
}

/** move the clock. Forward: simulate the gap quickly. Backward: not possible (the caller reloads). */
export function jumpTo(w: World, ms: number): boolean {
  if (ms < w.t) return false
  fastForward(w, (ms - w.t) / 1000)
  resyncTime(w)
  return true
}

export { fillSoil }
