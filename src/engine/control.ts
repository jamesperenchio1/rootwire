/** Things you can do to a running world from outside: poke an item, change options, jump in time. */
import type { Rule } from './rules'
import { newController } from './rules'
import { readSensor, sensorChannels } from './electronics'
import { emit } from './events'
import { resyncTime, step } from './step'
import { fillSoil } from './soil'
import { addProduct, getProduct } from './hydro/products'
import { alkForPh, cloneChem, ecOf, mixInto, phOf } from './hydro/chem'
import { tapChem } from './hydro/mix'
import { repairFault } from './hydro/faults'
import { applyTreatment, getTreatment } from './hydro/problems'
import { syncMeters } from './hydro/solution'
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
 *  - `flush: true`           empty it and refill with fresh tap water (no nutrients; pathogens mostly rinsed away)
 *  - `dose: { product, amount }`  pour a bottle or bag in (ml or g, see PRODUCTS in hydro/products.ts)
 *  - `setPh: number`         add acid or base (what you would dose to reach it) until the pH meter reads this
 *  - `treat: 'neem'|'soap'|'predators'|'sticky'|'bt'|'sulfur'|'fungicide'|'fan'|'prune'|...` see problems.ts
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
  ecDelta?: number
  phDelta?: number
  setPh?: number
  /** room appliances: where the thermostat/hygrostat is set (deg C or % RH) */
  setpoint?: number
  /** hands-on fixes: clean a jam or clogged line, seal a leak, recalibrate a probe */
  clean?: boolean
  seal?: boolean
  /** seed tray: put the humid dome on or take it off */
  dome?: boolean
  calibrate?: boolean
  /** a treatment for the plant (or every plant in the bed/bucket): 'neem', 'soap', 'predators', 'sticky-cards', 'bti', 'sulfur', 'fungicide', 'prune-leaves' */
  treat?: string
  dose?: { product: string; amount: number }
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
  // room appliances have a thermostat/hygrostat of their own: `on` enables it, `setpoint` moves it
  for (const z of w.zones) {
    const dev = z.devices?.find((d) => d.id === id)
    if (!dev) continue
    if (p.on !== undefined && p.on !== null) dev.enabled = p.on
    if (p.setpoint !== undefined) dev.setpoint = p.setpoint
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
    const co2 = w.zones[w.zoneOf[id] ?? 0]?.co2ppm ?? 420
    const chem = sol.chem
    if (p.flush) {
      sol.volumeL = sol.capacityL
      if (chem) {
        const fresh = cloneChem(tapChem(w.options.tapWater))
        fresh.pathogen = chem.pathogen * 0.15
        sol.chem = fresh
      }
    }
    if (chem && sol.chem) {
      const ch = sol.chem
      if (p.topUpL !== undefined && p.topUpL > 0) {
        const add = Math.min(p.topUpL, sol.capacityL - sol.volumeL)
        if (add > 0) {
          mixInto(ch, sol.volumeL, tapChem(w.options.tapWater), add)
          sol.volumeL += add
        }
      }
      if (p.dose && getProduct(p.dose.product)) addProduct(ch, p.dose.product, p.dose.amount, Math.max(1, sol.volumeL))
      if (p.ecDelta) {
        // dose both parts (or dilute with tap water) until the meter moves by that much
        const target = Math.max(0, Math.min(6, ecOf(ch) + p.ecDelta))
        for (let i = 0; i < 400 && (p.ecDelta > 0 ? ecOf(ch) < target : ecOf(ch) > target); i++) {
          if (p.ecDelta > 0) {
            addProduct(ch, 'part-a', 0.05, 1)
            addProduct(ch, 'part-b-grow', 0.05, 1)
          } else mixInto(ch, 1000, tapChem(w.options.tapWater), 8)
        }
      }
      if (p.phDelta) ch.alk = alkForPh(Math.max(3, Math.min(10, phOf(ch, co2) + p.phDelta)), ch.ions.P, co2)
      if (p.setPh !== undefined) ch.alk = alkForPh(Math.max(3, Math.min(10, p.setPh)), ch.ions.P, co2)
      syncMeters(sol, co2)
    } else if (!chem) {
      if (p.ecDelta) sol.ec = Math.max(0, Math.min(6, sol.ec + p.ecDelta))
      if (p.phDelta) sol.ph = Math.max(3, Math.min(10, sol.ph + p.phDelta))
    }
  }
  if (p.treat && getTreatment(p.treat)) {
    const pi = w.plantOf[id]
    const ci1 = w.cIndex[id]
    const targets = pi !== undefined ? [w.plants[pi]!] : ci1 !== undefined ? w.plants.filter((q) => q.container === ci1) : []
    let n = 0
    for (const ps of targets) {
      const hit = applyTreatment((ps.ail ??= {}), (ps.shield ??= {}), p.treat, w.t)
      if (hit.length) n++
    }
    if (targets.length) emit(w, `${getTreatment(p.treat)!.name} on ${w.names[id] ?? 'the plants'}${n ? '' : ': nothing to treat, but it is covered for a while'}.`, n ? 'good' : 'info', id)
  }
  const tank = w.tanks[id]
  if (tank && p.fill !== undefined) tank.volumeL = Math.max(0, Math.min(1, p.fill)) * tank.capacityL
  const ci = w.cIndex[id]
  const c = ci !== undefined ? w.containers[ci] : undefined
  if (c) {
    if (p.dome !== undefined && c.dome !== undefined) c.dome = p.dome
    if (p.fill !== undefined && c.hydro === 'bucket') c.volumeL = Math.max(0, Math.min(1, p.fill)) * c.capacityL
    if (p.moisture !== undefined && c.kind === 'soil') {
      const x = (Math.max(0, Math.min(100, p.moisture)) - 10) / 90
      c.waterL = Math.max(c.wiltL * 0.4, c.wiltL + x * (c.satL - c.wiltL))
    }
  }
  if (p.clean) repairFault(w, id, 'clean')
  if (p.seal) repairFault(w, id, 'seal')
  if (p.calibrate) repairFault(w, id, 'calibrate')
  if (p.repair) {
    const fixed = repairFault(w, id, 'repair')
    delete w.burnt[id]
    if (!fixed) emit(w, `${w.names[id] ?? 'The part'} was replaced.`, 'info', id)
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
