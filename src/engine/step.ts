/**
 * One tick of the world. `step(world, dtSec)` is deterministic: the same world and the same sequence of
 * (dt, pokes) always gives the same result (sensor noise is a pure function of seed, item and step number).
 *
 * Order of a tick:
 *   time and weather -> zone climate -> rules -> electronics (pins, relays, actuator duty)
 *   -> hydraulics (tanks/taps/pumps through pipes into beds) -> tanks -> soil and hydro buckets
 *   -> plants (every 10 sim minutes) -> the virtual gardener -> events.
 * At fast speeds dt is up to 60 s. A pump asked to run for 12 s inside a 60 s step runs exactly 12 s of water
 * (the step is split into phases by actuator duty).
 */
import { getCurvePlant } from './plants'
import { defaultRules, type Rule, tickRules } from './rules'
import { getSmart } from '@/catalog/smart'
import { allOn, solveNetwork, type Solution, type WaterState } from '@/lib/hydraulics'
import { driveCircuit, readSensor } from './electronics'
import { runDosers } from './dosing'
import { clockLabel, emit, emitOnce } from './events'
import { availFrac, DRAIN_TAU_S, moisturePct, waterStress } from './soil'
import type { Container, PlantState, Tank, World } from './types'
import { readyGrams } from './world'
import { tzOffsetMin, satVp, vpd } from './weather'
import { concentrate, mixInto } from './hydro/chem'
import { chunkDue, REAERATION, stepBody, syncMeters } from './hydro/solution'
import { starterChem, tapChem } from './hydro/mix'
import { applyFaults, rollFaults } from './hydro/faults'
import { ahSat, co2Factor, type RoomState, stepRoom } from './hydro/room'
import { type AilmentEdge, ailmentSigns, getAilment, growthFactor, stepAilments } from './hydro/problems'
import { feedStatus, takeFeed, type FeedBody, type Feeding } from './hydro/feed'

void allOn
void defaultRules
export const PLANT_EVERY_S = 600
const NOW_EVERY_MS = 600_000
const MAX_RUN_S = 1800
const clamp01 = (x: number) => Math.max(0, Math.min(1, x))
const clamp = (lo: number, hi: number, x: number) => Math.max(lo, Math.min(hi, x))

/* ------------------------------------------------------------------------------------------------ helpers */

const nameOf = (w: World, id: string) => w.names[id] ?? 'it'
const who = (ps: { name: string; count: number }) => (ps.count === 1 ? ps.name : `${ps.count} ${ps.name.toLowerCase()} plants`)
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const lcFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)
const fmtL = (l: number) => (l < 10 ? l.toFixed(1) : String(Math.round(l)))
const fmtS = (s: number) => (s < 90 ? `${Math.round(s)} s` : s < 5400 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`)

/** local clock seconds since midnight at time `ms` */
const localSec = (w: World, ms: number) => ((((ms + w.offsetMin * 60000) / 1000) % 86400) + 86400) % 86400

/** add water to a soil container; the excess above saturation runs off */
function addWater(w: World, c: Container, litres: number) {
  if (litres <= 0) return
  w.gained[c.id] = (w.gained[c.id] ?? 0) + litres
  for (const s of Object.values(w.sessions)) if (!(c.id in s.before)) s.before[c.id] = moisturePct(c)
  for (const s of Object.values(w.sessions)) s.gain[c.id] = (s.gain[c.id] ?? 0) + litres
  c.waterL += litres
  c.sinceFlowS = 0
  if (c.waterL > c.satL) {
    const extra = c.waterL - c.satL
    c.waterL = c.satL
    c.puddleL += extra
    w.totals.runoffL += extra
    emitOnce(w, `puddle:${c.id}`, 6 * 3600, `${c.name} is overflowing: more water went in than the soil can hold, and it is running onto the ground.`, 'warn', c.id)
  }
}

function addToTank(w: World, t: Tank, litres: number, fresh: boolean) {
  if (litres <= 0) return
  if (fresh && t.chem) {
    mixInto(t.chem, t.volumeL, tapChem(w.options.tapWater), litres)
    syncMeters(t, co2Of(w, t.zone))
  }
  t.volumeL += litres
  if (t.volumeL > t.capacityL) {
    const extra = t.volumeL - t.capacityL
    t.volumeL = t.capacityL
    t.puddleL += extra
    w.totals.runoffL += extra
    emitOnce(w, `overflow:${t.id}`, 6 * 3600, `${t.name} is full and overflowing.`, 'warn', t.id)
  }
}

/** the tank a pump stands in or hangs off (follows parents), if any */
function rootTank(w: World, id: string): string | undefined {
  let it = w.byId.get(id)
  for (let n = 0; it?.parent && n < 5; n++) it = w.byId.get(it.parent)
  return it && w.tanks[it.id] ? it.id : undefined
}

function bodyNotes(w: World, id: string, name: string, n: import('./hydro/solution').BodyNotes) {
  if (n.rotStarted) emitOnce(w, `rot:${id}`, 2 * 86400, `Slimy brown roots: root rot (Pythium) is taking hold in ${name}. Warm, low-oxygen water feeds it. Cool and aerate, add hydrogen peroxide or beneficial microbes.`, 'warn', id)
  if (n.algaeBloom) emitOnce(w, `algae:${id}`, 2 * 86400, `Green algae is growing in ${name}. Block the light and it will die back, but it can clog pumps and drip lines meanwhile.`, 'warn', id)
  if (n.oxygenCrash) emitOnce(w, `oxygen:${id}`, 6 * 3600, `The water in ${name} is running out of oxygen. Add an air stone or cool it down before the roots suffer.`, 'bad', id)
}

/** CO2 in the air of a zone, ppm: ambient outdoors, a closed room runs richer */
function co2Of(w: World, zone: number): number {
  const z = w.zones[zone]
  return z ? (z.co2ppm ?? (z.env === 'outdoor' ? 420 : 550)) : 420
}

/** is there light on the water of this zone right now (sun outdoors/under cover, a lamp indoors) */
function zoneLit(w: World, zone: number): boolean {
  const z = w.zones[zone]
  if (!z || z.env !== 'indoor') return w.now.isDay
  for (const l of Object.values(w.lights)) if (l.zone === zone && (w.duty[l.id] ?? 0) > 0.1) return true
  return false
}

/** reference evapotranspiration at a container, mm per hour */
function et0At(w: World, c: Container): number {
  const z = w.zones[c.zone]
  if (!z || z.env === 'outdoor') return w.now.et0MmH
  if (z.env === 'covered') return w.now.et0MmH * 0.7
  const radW = c.ppfd / 3
  const es = satVp(z.tempC)
  const delta = (4098 * es) / (z.tempC + 237.3) ** 2
  const rad = (1.26 * (delta / (delta + 0.066)) * 0.6 * radW * 0.0036) / 2.45
  return Math.max(0, rad + 0.02 * vpd(z.tempC, z.rhPct))
}

/* ------------------------------------------------------------------------------------------------ the tick */

export function step(w: World, dtSec: number): void {
  const dt = Math.max(0, dtSec)
  if (dt <= 0) return
  const prevT = w.t
  w.t += dt * 1000
  w.gained = {}
  refreshTime(w)
  const hours = dt / 3600
  const vapor: number[] = w.zones.map(() => 0)

  /* ---- weather edges */
  if (w.now.rainMmH > 0.05) {
    if (!w.rain.on) {
      w.rain.on = true
      w.rain.mm = 0
      w.rain.startVol = Object.fromEntries(Object.values(w.tanks).map((t) => [t.id, t.volumeL]))
      emit(w, `It started raining (${w.now.rainMmH.toFixed(1)} mm an hour).`, 'info')
    }
    w.rain.mm += w.now.rainMmH * hours
  } else if (w.rain.on) {
    w.rain.on = false
    const gains = Object.values(w.tanks).filter((t) => t.catchM2 > 0 && t.volumeL - (w.rain.startVol[t.id] ?? t.volumeL) > 0.5)
    let text = `The rain stopped after ${w.rain.mm.toFixed(1)} mm.`
    if (gains.length) text += ` ${gains.map((t) => `${t.name} gained ${fmtL(t.volumeL - (w.rain.startVol[t.id] ?? 0))} L (now ${Math.round((t.volumeL / t.capacityL) * 100)}%)`).join(', ')}.`
    emit(w, text, 'good')
  }

  /* ---- rules */
  const lSec = localSec(w, w.t)
  const prevLSec = localSec(w, prevT)
  const tSec = Math.floor(w.t / 1000)
  const weekday = (((Math.floor((w.t + w.offsetMin * 60000) / 86_400_000) + 4) % 7) + 7) % 7
  const res = tickRules(w.rules as Rule[], w.ctrl, {
    tSec,
    dt,
    localSec: lSec,
    prevLocalSec: prevLSec,
    weekday,
    read: (ref) => {
      const r = readSensor(w, ref.item, ref.channel)
      return r && !Number.isNaN(r.value) ? r.value : undefined
    },
    limit: (item) => {
      const a = w.circuit.actuators[item]
      return a && (a.kind === 'pump' || a.kind === 'valve') ? MAX_RUN_S : 24 * 3600
    },
    nameOf: (id) => nameOf(w, id),
  })
  for (const n of res.notes) emit(w, n.text, n.tone, n.item)
  for (const item of res.trips) emit(w, `${cap(nameOf(w, item))} was switched off after ${Math.round(MAX_RUN_S / 60)} minutes of running so it can't flood or burn out. It will start again when the rules ask for it.`, 'warn', item)
  // manual levels (poke) behave like a rule that always asks
  const levels = { ...res.levels }
  for (const [id, m] of Object.entries(w.manual)) if (m.on !== undefined && !w.circuit.actuators[id]) levels[id] = m.on ? (m.level ?? 1) : 0

  /* ---- real code: emulated boards decide what their relay pins do (the rule runner keeps every other board) */
  if (w.emu?.enabled && dt <= 5) {
    const e = w.emu.tick(w, dt)
    for (const [item, lv] of Object.entries(e.levels)) levels[item] = lv
    for (const c of e.serial) {
      w.serialOut.push(c)
      for (const line of c.text.replace(/\r/g, '').split('\n')) {
        const m = /^\[(info|good|warn|bad)\] (.+)$/.exec(line)
        if (m) emit(w, m[2] as string, m[1] as 'info' | 'good' | 'warn' | 'bad', c.board)
      }
    }
  }

  /* ---- electronics */
  const drive = driveCircuit(w, levels)
  w.duty = drive.duty
  w.psuAmps = drive.amps
  for (const [psu, o] of Object.entries(drive.overload))
    emitOnce(w, `overload:${psu}`, 6 * 3600, `${nameOf(w, psu)} is overloaded: everything on it needs ${o.need.toFixed(1)} A but it only gives ${o.have} A, so pumps and lights slow down. Use a bigger supply or switch things on one at a time.`, 'warn', psu)
  let watts = 0
  for (const a of Object.values(w.circuit.actuators)) {
    const d = w.duty[a.item] ?? 0
    if (d > 0) {
      watts += a.loadAmps * a.loadV * d
      if (a.voltRatio > 1.35 && !w.burnt[a.item]) {
        w.burnt[a.item] = true
        w.duty[a.item] = 0
        emit(w, `${cap(nameOf(w, a.item))} got ${Math.round(a.voltRatio * a.loadV)} V but is made for ${a.loadV} V. It burnt out.`, 'bad', a.item)
      }
    }
  }
  rollFaults(w)
  applyFaults(w, dt)
  watts += Object.keys(w.circuit.boards).length * 1
  w.totals.energyWh += watts * hours

  /* ---- light and zone heat */
  for (const z of w.zones) {
    z.heatW = 0
    z.fanM3h = 0
  }
  for (const f of Object.values(w.fans)) {
    const z = w.zones[f.zone]
    if (z) z.fanM3h = (z.fanM3h ?? 0) + f.m3h * (w.duty[f.id] ?? 0)
  }
  for (const c of w.containers) c.lampPpf = 0
  for (const l of Object.values(w.lights)) {
    const d = w.duty[l.id] ?? 0
    if (d <= 0) continue
    const z = w.zones[l.zone]
    if (z) z.heatW += l.watts * d * 0.6
    for (const ci of l.targets) (w.containers[ci] as Container).lampPpf += (l.ppf * d * 0.8) / l.coverM2
  }
  updateZones(w, dt)

  /* ---- water: pumps, valves, taps through pipes */
  moveWater(w, dt)
  runDosers(w, dt)

  /* ---- tanks, rain, evaporation */
  for (const t of Object.values(w.tanks)) {
    const z = w.zones[t.zone]
    if (t.catchM2 > 0 && w.now.rainMmH > 0) {
      const l = w.now.rainMmH * hours * t.catchM2 * 0.85
      addToTank(w, t, l, true)
      w.totals.rainL += l
    }
    // a lidded tank loses very little; an open barrel a bit more
    const evap = w.now.et0MmH * hours * t.areaM2 * (t.catchM2 > 0 ? 0.1 : 0.02) * (z?.env === 'outdoor' ? 1 : 0.5)
    if (t.chem) concentrate(t.chem, t.volumeL, Math.min(evap, t.volumeL * 0.5))
    t.volumeL = Math.max(0, t.volumeL - evap)
    vapor[t.zone] = (vapor[t.zone] ?? 0) + evap
    t.tempC += ((z?.tempC ?? w.now.tempC) - t.tempC) * (1 - Math.exp(-dt / (6 * 3600)))
    const dtc = t.volumeL > 0.5 ? chunkDue(t.chem, dt) : 0
    if (t.chem && dtc) {
      const pumping = Object.values(w.circuit.actuators).some((a) => a.kind === 'pump' && (w.itemFlow[a.item] ?? 0) > 0.05 && rootTank(w, a.item) === t.id)
      const aerated = (w.aerators[t.id] ?? []).some((id) => (w.duty[id] ?? 0) > 0.5)
      const notes = stepBody(t, {
        dt: dtc,
        reaerate: aerated ? REAERATION.airstone : pumping ? REAERATION.cascade : REAERATION.passive,
        co2ppm: co2Of(w, t.zone),
        rootG: w.rootG[t.id] ?? 0,
        lightFrac: z?.env === 'outdoor' ? 0.2 : 0.06,
        lit: zoneLit(w, t.zone),
      })
      bodyNotes(w, t.id, t.name, notes)
    }
    t.puddleL -= t.puddleL * (1 - Math.exp(-dt / 3600))
    const frac = t.volumeL / t.capacityL
    if (frac < 0.15 && !t.low) {
      t.low = true
      emit(w, `${t.name} is low (${Math.round(frac * 100)}%). Time to refill it.`, 'warn', t.id)
    } else if (frac > 0.3) t.low = false
    // a pump's intake sits just above the floor, so below about 5% nothing more comes out
    if (frac < 0.05 && !t.empty) {
      t.empty = true
      emit(w, `${t.name} is empty. Anything pumping from it has stopped.`, 'bad', t.id)
    } else if (frac > 0.1) t.empty = false
    t.full = frac >= 0.999
  }

  /* ---- soil, hydro buckets */
  const localDay = Math.floor((w.t + w.offsetMin * 60000) / 86_400_000)
  const prevDay = Math.floor((prevT + w.offsetMin * 60000) / 86_400_000)
  for (const c of w.containers) {
    const z = w.zones[c.zone]
    const sunPpfd = z?.env === 'outdoor' ? w.now.solarWm2 * 2.1 : z?.env === 'covered' ? w.now.solarWm2 * 2.1 * 0.7 : 0
    c.ppfd = sunPpfd + c.lampPpf
    if (localDay !== prevDay) {
      c.dliYesterday = c.dliToday / 1e6
      c.dliToday = 0
      c.lightHY = c.lightH ?? 0
      c.lightH = 0
    }
    c.dliToday += c.ppfd * dt
    if (c.ppfd > 5) c.lightH = (c.lightH ?? 0) + hours
    const et0 = et0At(w, c)
    c.tempC += ((z?.tempC ?? w.now.tempC) - c.tempC) * (1 - Math.exp(-dt / (6 * 3600)))
    if (c.kind === 'soil') {
      if (c.rainFed && w.now.rainMmH > 0) {
        const l = w.now.rainMmH * hours * c.areaM2 * 0.9
        w.totals.rainL += l
        addWater(w, c, l)
      }
      // bare-soil evaporation and plant use
      const bare = et0 * hours * 0.4 * (1 - c.cover) * c.areaM2 * availFrac(c)
      const plantUse = et0 * hours * c.demandArea * (0.1 + 0.9 * c.stressW)
      c.waterL = Math.max(c.wiltL * 0.4, c.waterL - bare - plantUse)
      vapor[c.zone] = (vapor[c.zone] ?? 0) + bare + plantUse
      if (c.waterL > c.fcL) {
        const d = (c.waterL - c.fcL) * (1 - Math.exp(-dt / DRAIN_TAU_S))
        c.waterL -= d
      }
      c.puddleL -= c.puddleL * (1 - Math.exp(-dt / 3600))
      c.sinceFlowS += dt
      c.stressW = waterStress(c)
    } else if (c.hydro === 'bucket') {
      const use = et0 * hours * c.demandArea
      if (c.chem && use > 0 && c.volumeL - use > 0.5) {
        concentrate(c.chem, c.volumeL, use)
        c.volumeL -= use
        vapor[c.zone] = (vapor[c.zone] ?? 0) + use
      }
      const dtc = chunkDue(c.chem, dt)
      if (c.chem && dtc) {
        const aerated = (w.aerators[c.id] ?? []).some((id) => (w.duty[id] ?? 0) > 0.5)
        const notes = stepBody(c, { dt: dtc, reaerate: aerated ? REAERATION.airstone : REAERATION.passive, co2ppm: co2Of(w, c.zone), rootG: w.rootG[c.id] ?? 0, lightFrac: 0.05, lit: zoneLit(w, c.zone) })
        bodyNotes(w, c.id, c.name, notes)
      }
      c.sinceFlowS += dt
      c.stressW = c.volumeL > c.capacityL * 0.03 ? 1 : 0
    } else {
      // NFT: water comes from a reservoir; plants draw from it
      const tank = c.supply ? w.tanks[c.supply] : undefined
      const use = et0 * hours * c.demandArea
      if (tank) {
        if (tank.chem && use > 0 && tank.volumeL > 0.5) concentrate(tank.chem, tank.volumeL, Math.min(use, tank.volumeL * 0.3))
        tank.volumeL = Math.max(0, tank.volumeL - use)
        vapor[c.zone] = (vapor[c.zone] ?? 0) + use
        c.ec = tank.ec
        c.ph = tank.ph
        c.tempC = tank.tempC
        c.doMgL = tank.doMgL
      } else if (c.chem) {
        // a channel with no reservoir of its own plumbed: it holds a little water that behaves like a bucket
        const dtc = chunkDue(c.chem, dt)
        if (dtc) stepBody(c, { dt: dtc, reaerate: REAERATION.cascade, co2ppm: co2Of(w, c.zone), rootG: w.rootG[c.id] ?? 0, lightFrac: 0.3, lit: zoneLit(w, c.zone) })
      }
      c.sinceFlowS += dt
      c.stressW = tank ? (tank.volumeL > tank.capacityL * 0.02 ? 1 : 0) : 1
    }
  }

  // plants and open water put vapour into the air of their room (g/h), smoothed so tiny steps do not spike
  w.zones.forEach((z, i) => {
    z.vaporGh = (z.vaporGh ?? 0) * 0.8 + 0.2 * (((vapor[i] ?? 0) * 1000) / Math.max(1e-6, hours))
  })

  /* ---- plants */
  w.plantAcc += dt
  if (w.plantAcc >= PLANT_EVERY_S || w.steps === 0) {
    const dtP = w.steps === 0 ? dt : w.plantAcc
    w.plantAcc = 0
    updatePlants(w, dtP)
  }

  /* ---- the virtual gardener */
  if (w.options.gardener && lSec / 3600 >= w.options.gardenerHour && w.gardenerDay !== localDay) {
    w.gardenerDay = localDay
    doRounds(w)
  }

  /* ---- sessions and edges for the log */
  logRuns(w, dt)

  w.steps++
}

/* ------------------------------------------------------------------------------------------------ time */

function refreshTime(w: World) {
  if (w.t - w.offsetCheckT > 6 * 3600_000) {
    w.offsetMin = tzOffsetMin(w.timezone, w.t)
    w.offsetCheckT = w.t
  }
  if (w.t >= w.nowUntil) {
    w.now = applyOverride(w, w.wx.at(w.t, w.offsetMin))
    w.nowUntil = w.t + NOW_EVERY_MS
  }
}

function applyOverride(w: World, wx0: World['now']): World['now'] {
  const sh = w.faultState.shift
  const wx = sh && w.t < sh.until ? { ...wx0, tempC: wx0.tempC + sh.dT, rhPct: Math.max(8, Math.min(100, wx0.rhPct - sh.dT * 1.5)) } : wx0
  const o = w.wxOverride
  if (!o) return wx
  if (w.t > o.until) {
    w.wxOverride = undefined
    return wx
  }
  const m = { ...wx, ...o.patch }
  if (o.patch.rainMmH !== undefined && o.patch.rainMmH > 0) {
    m.cloud = Math.max(m.cloud, 0.9)
    m.solarWm2 = Math.min(m.solarWm2, wx.solarWm2 * 0.25)
    m.rhPct = Math.max(m.rhPct, 90)
  }
  return m
}

/** call after changing `t` from outside (setTime) */
export function resyncTime(w: World) {
  w.offsetMin = tzOffsetMin(w.timezone, w.t)
  w.offsetCheckT = w.t
  w.now = applyOverride(w, w.wx.at(w.t, w.offsetMin))
  w.nowUntil = w.t + NOW_EVERY_MS
}

/* ------------------------------------------------------------------------------------------------ zones */

function updateZones(w: World, dt: number) {
  const out = w.now
  w.zones.forEach((z, i) => {
    if (z.env === 'outdoor') {
      z.tempC = out.tempC
      z.rhPct = out.rhPct
      z.airflow = Math.min(1, 0.3 + out.windKmh / 20)
      return
    }
    const ambient = i === 0 || z.env === 'indoor' ? 21 : out.tempC
    // an indoor room is warmed or cooled a little by the weather outside
    const base = i === 0 && z.env === 'indoor' ? 21 + (out.tempC - 21) * 0.15 : z.item && z.env === 'indoor' ? 21 + (out.tempC - 21) * 0.15 : ambient
    const covered = z.env === 'covered'
    const outT = covered ? out.tempC : 21
    const outRh = covered ? out.rhPct : 50
    z.ah ??= ahSat(z.tempC) * (z.rhPct / 100)
    const st: RoomState = {
        volumeM3: z.volumeM3,
        tempC: z.tempC,
        ah: z.ah,
        co2ppm: z.co2ppm ?? 550,
        leakAch: covered ? 1.5 : 0.5,
        fanM3h: z.fanM3h ?? 0,
        ua: z.ua,
        baseTempC: base,
        baseAh: ahSat(outT) * (outRh / 100),
        baseCo2: covered ? 420 : 450,
        heatW: z.heatW,
        solarW: covered ? out.solarWm2 * 0.7 * 0.6 * z.areaM2 : 0,
        vaporGh: z.vaporGh ?? 0,
        co2UseMgS: z.co2UseMgS ?? 0,
        devices: z.devices ?? [],
    }
    const r = stepRoom(st, dt)
    z.tempC = st.tempC
    z.ah = st.ah
    z.co2ppm = st.co2ppm
    z.rhPct = r.rhPct
    z.airflow = r.airflow
    z.ach = r.ach
    z.collectedL = (z.collectedL ?? 0) + r.collectedL
    w.totals.energyWh += (r.watts * dt) / 3600
  })
}

/* ------------------------------------------------------------------------------------------------ water */

function levelsOf(w: World): Record<string, number> {
  const lv: Record<string, number> = {}
  for (const t of Object.values(w.tanks)) lv[t.id] = clamp01(t.volumeL / t.capacityL)
  for (const c of w.containers) if (c.hydro === 'bucket') lv[c.id] = clamp01(c.volumeL / c.capacityL)
  return lv
}

function solveFor(w: World, active: string[], tapsOpen: string[], lv: Record<string, number>): Solution {
  const q: Record<string, number> = {}
  for (const k of Object.keys(lv)) q[k] = Math.round((lv[k] as number) * 50) / 50
  const key = `${[...active].sort().join(',')}|${[...tapsOpen].sort().join(',')}|${Object.entries(q).map(([a, b]) => `${a}:${b}`).join(',')}`
  if (w.sol && w.solKey === key) return w.sol
  const on: Record<string, boolean> = {}
  for (const id of active) on[id] = true
  for (const id of w.taps) on[id] = tapsOpen.includes(id)
  const state: WaterState = { on, level: q }
  const sol = solveNetwork(w.garden, state)
  w.sol = sol
  w.solKey = key
  const warns = new Set(w.circuit.warnings)
  for (const s of sol.warnings) warns.add(s)
  w.warnings = [...warns]
  return sol
}

function moveWater(w: World, dt: number) {
  w.flows = {}
  w.itemFlow = {}
  const g = w.garden
  // who is moving water this step?
  const dev: { id: string; duty: number }[] = []
  for (const a of Object.values(w.circuit.actuators)) {
    if (a.kind !== 'pump' && a.kind !== 'valve') continue
    const d = w.duty[a.item] ?? 0
    if (d > 1e-4) dev.push({ id: a.item, duty: Math.min(1, d) })
  }
  const taps = w.taps.filter((id) => w.manual[id]?.on ?? w.tapOpen[id])
  if (!g.pipes.length || (!dev.length && !taps.length)) return
  const lv = levelsOf(w)
  const duties = [...new Set([...dev.map((d) => Math.round(d.duty * 1000) / 1000), ...(taps.length ? [1] : [])])].sort((a, b) => a - b)
  let prev = 0
  for (const lvl of duties) {
    const sec = (lvl - prev) * dt
    prev = lvl
    if (sec <= 0) continue
    const active = dev.filter((d) => d.duty >= lvl - 1e-3).map((d) => d.id)
    const sol = solveFor(w, active, taps, lv)
    // how much would leave each source in this phase?
    const need: Record<string, number> = {}
    for (const t of Object.values(w.tanks)) need[t.id] = 0
    for (const p of g.pipes) {
      const from = p.from.item ? w.byId.get(p.from.item) : undefined
      if (from && w.tanks[from.id]) need[from.id] = (need[from.id] ?? 0) + (sol.flows[p.id] ?? 0)
    }
    for (const [pumpId, pu] of Object.entries(sol.pumps)) {
      const it = w.byId.get(pumpId)
      let root = it
      for (let n = 0; root?.parent && n < 5; n++) root = w.byId.get(root.parent)
      const inConnected = g.pipes.some((p) => p.to.item === pumpId && p.to.port === 'in')
      if (!inConnected && root && w.tanks[root.id]) need[root.id] = (need[root.id] ?? 0) + pu.lpm
      if (!inConnected && root && root !== it) {
        const b = w.containers[w.cIndex[root.id] ?? -1]
        if (b?.hydro === 'bucket') b.volumeL = Math.max(0, b.volumeL) // pumps in buckets recirculate
      }
    }
    let f = 1
    for (const [tid, lpm] of Object.entries(need)) {
      const t = w.tanks[tid] as Tank
      const litres = (lpm * sec) / 60
      if (litres > t.volumeL && litres > 0) {
        f = Math.min(f, t.volumeL / litres)
        emitOnce(w, `dry:${tid}`, 3600, `A pump ran dry: ${t.name} ran out of water.`, 'bad', tid)
      }
    }
    // apply
    const scale = f * (sec / 60)
    for (const [tid, lpm] of Object.entries(need)) {
      const t = w.tanks[tid] as Tank
      t.volumeL = Math.max(0, t.volumeL - lpm * scale)
    }
    for (const p of g.pipes) {
      const q = sol.flows[p.id] ?? 0
      if (q > 0) w.flows[p.id] = (w.flows[p.id] ?? 0) + (q * f * sec) / dt
      const from = p.from.item ? w.byId.get(p.from.item) : undefined
      if (from?.thing === 'tap') w.totals.mainsL += q * scale
    }
    for (const [pumpId, pu] of Object.entries(sol.pumps)) {
      w.itemFlow[pumpId] = (w.itemFlow[pumpId] ?? 0) + (pu.lpm * f * sec) / dt
      w.totals.pumpedL += pu.lpm * scale
    }
    for (const id of active) {
      const a = w.circuit.actuators[id]
      if (a?.kind === 'valve') {
        // a valve's flow is what leaves its outlet
        const out = g.pipes.find((p) => p.from.item === id)
        if (out) w.itemFlow[id] = (w.itemFlow[id] ?? 0) + ((sol.flows[out.id] ?? 0) * f * sec) / dt
      }
    }
    w.totals.runoffL += sol.wasted * scale
    for (const [id, lpm] of Object.entries(sol.deliveries)) {
      const litres = lpm * scale
      if (litres <= 0) continue
      const it = w.byId.get(id)
      if (!it || it.thing === 'plant') continue
      const tank = w.tanks[id]
      if (tank) {
        addToTank(w, tank, litres, !need[id])
        continue
      }
      const c = w.containers[w.cIndex[id] ?? -1]
      if (!c) continue
      c.sinceFlowS = 0
      if (c.kind === 'soil') addWater(w, c, litres)
      else if (c.hydro === 'bucket') {
        if (c.chem) {
          mixInto(c.chem, c.volumeL, tapChem(w.options.tapWater), litres)
          syncMeters(c, co2Of(w, c.zone))
        }
        c.volumeL += litres
        if (c.volumeL > c.capacityL) {
          w.totals.runoffL += c.volumeL - c.capacityL
          c.puddleL += c.volumeL - c.capacityL
          c.volumeL = c.capacityL
        }
      }
    }
    // dry-running pumps: switched on, nothing to pump
    for (const id of active) {
      const a = w.circuit.actuators[id]
      if (a?.kind === 'pump' && (sol.pumps[id]?.lpm ?? 0) < 0.05) {
        const it = w.byId.get(id)
        let root = it
        for (let n = 0; root?.parent && n < 5; n++) root = w.byId.get(root.parent)
        const t = root ? w.tanks[root.id] : undefined
        if (t && t.volumeL < t.capacityL * 0.06) emitOnce(w, `dryrun:${id}`, 3600, `${cap(nameOf(w, id))} is running but ${lcFirst(t.name)} is empty. It could burn out.`, 'bad', id)
      }
    }
  }
}

/* ------------------------------------------------------------------------------------------------ plants */

/** fresh root grams per gram of dry plant (roots are mostly water) */
const ROOT_G_PER_BIOMASS = 2.8

/** the solution the roots of a container sit in: its own bucket, or the reservoir that feeds the channel */
function solBody(w: World, c: Container): { id: string; body: FeedBody; doMgL: number } | undefined {
  const tank = c.hydro === 'nft' && c.supply ? w.tanks[c.supply] : undefined
  if (tank?.chem) return { id: tank.id, body: tank as Tank & FeedBody, doMgL: tank.doMgL }
  if (c.chem) return { id: c.id, body: c as Container & FeedBody, doMgL: c.doMgL }
  return undefined
}

const trapezoid = (v: number, lo: number, hi: number, softLo: number, softHi: number) => (v < lo ? Math.max(0, 1 - (lo - v) / softLo) : v > hi ? Math.max(0, 1 - (v - hi) / softHi) : 1)

/** degrees of frost protection a fleece cover gives */
export const COVER_C = 3

const plural = (name: string) => {
  const n = name.replace(/\s*\(.*\)/, '').toLowerCase()
  return /s$/.test(n) ? n : /(o|ch|sh|x)$/.test(n) ? `${n}es` : /[^aeiou]y$/.test(n) ? `${n.slice(0, -1)}ies` : `${n}s`
}

/** look a few hours ahead and warn (before any damage) when a frost is coming for tender plants outdoors */
function frostWatch(w: World) {
  if (w.t < w.frostCheckT) return
  w.frostCheckT = w.t + 1800_000
  const tender = w.plants.filter((p) => {
    if (p.dead || p.future) return false
    const pl = getCurvePlant(p.plantId)
    return !!pl && pl.frostKillC >= -2 && w.zones[(w.containers[p.container] as Container).zone]?.env === 'outdoor'
  })
  if (!tender.length) return
  let min = Infinity
  for (let h = 0; h <= 14; h += 2) min = Math.min(min, w.wx.at(w.t + h * 3_600_000, w.offsetMin).tempC)
  if (w.cover && w.t <= w.cover.until) min += COVER_C
  const names = [...new Set(tender.filter((p) => (getCurvePlant(p.plantId)?.frostKillC ?? -9) + 3 >= min).map((p) => plural(p.name)))]
  if (!names.length) return
  const list = names.length === 1 ? (names[0] as string) : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
  const first = tender.find((p) => names.includes(plural(p.name)))
  emitOnce(w, 'frost-watch', 10 * 3600, `Frost tonight (down to ${Math.round(min)}°C): ${list} are tender. Cover them or bring pots inside.`, 'warn', first?.itemId)
}

/** a plant dies of a named cause: clear what it was showing and tell the grower */
function killPlant(w: World, ps: PlantState, c: Container, problem: string, text: string) {
  ps.dead = true
  ps.stage = 'dead'
  ps.wilt = 1
  ps.problem = problem
  ps.harvestG = 0
  ps.signs = undefined
  emit(w, `${cap(who(ps))} in ${lcFirst(c.name)} ${text}`, 'bad', ps.itemId)
}

function updatePlants(w: World, dtP: number) {
  frostWatch(w)
  for (const c of w.containers) {
    c.demandArea = 0
    c.cover = 0
  }
  w.rootG = {}
  const co2mg: number[] = w.zones.map(() => 0)
  const bad: Record<number, PlantState[]> = {}
  for (const ps of w.plants) {
    const c = w.containers[ps.container] as Container
    if (ps.dead) continue
    if (ps.future) {
      if (w.t < ps.plantedMs) continue
      ps.future = false
      ps.devDays = 0
      ps.stage = 'germination'
      ps.biomassG = Math.min(0.05, ps.maxBiomassG * 0.01)
    }
    const pl = getCurvePlant(ps.plantId)
    if (!pl) continue
    const z = w.zones[c.zone]
    // fleece or a cloche: about 3 degrees warmer for outdoor plants
    const covered = !!w.cover && w.t <= w.cover.until && z?.env === 'outdoor'
    // under a seed-tray dome the air is humid and still, and strong light cooks it a little
    const domed = !!c.dome
    const temp = (z?.tempC ?? w.now.tempC) + (covered ? COVER_C : 0) + (domed ? (c.ppfd > 50 ? 4 : 1.5) : 0)
    const rhHere = domed ? Math.max(z?.rhPct ?? w.now.rhPct, 88) : z?.rhPct ?? w.now.rhPct
    const openCanopy = ps.openUntil !== undefined && w.t < ps.openUntil
    const airHere = domed ? 0.05 : Math.min(1, (z?.airflow ?? 0.4) + (openCanopy ? 0.15 : 0))
    let feed: Feeding | undefined
    const night = c.ppfd < 5
    const tOpt: [number, number] = night ? [pl.tempNightC[0], Math.max(pl.tempNightC[1], pl.tempDayC[0])] : pl.tempDayC
    ps.stress.temp = trapezoid(temp, tOpt[0], tOpt[1], Math.max(2, tOpt[0] - pl.baseTempC), 10)
    if (temp <= pl.frostKillC) {
      ps.dead = true
      ps.stage = 'dead'
      ps.wilt = 1
      ps.problem = 'frost'
      emit(w, `${cap(who(ps))} in ${lcFirst(c.name)} ${ps.count === 1 ? 'was' : 'were'} killed by frost (${Math.round(temp)}°C).`, 'bad', ps.itemId)
      continue
    }
    const optMid = (pl.tempDayC[0] + pl.tempDayC[1]) / 2
    const devRate = clamp(0, 1.4, (temp - pl.baseTempC) / Math.max(1, optMid - pl.baseTempC))
    ps.devDays += (devRate * dtP) / 86400
    const kc = pl.kcAt(ps.devDays)
    const lai = (0.015 * ps.biomassG) / ps.spacingM2
    const cover = 1 - Math.exp(-0.7 * lai)
    c.demandArea += kc * Math.min(1, cover) * ps.spacingM2 * ps.count
    c.cover += (cover * ps.spacingM2 * ps.count) / Math.max(0.01, c.areaM2)
    // water and root stress
    if (c.kind === 'soil') {
      ps.stress.water = c.stressW
      ps.stress.root = c.waterL > c.satL * 0.97 ? 0.6 : 1
      ps.stress.ec = 1
      ps.stress.ph = 1
      ps.stress.nut = 1
      ps.signs = undefined
      if (ps.stress.water <= 0.05) ps.droughtS += dtP
      else ps.droughtS = 0
    } else {
      ps.stress.water = c.stressW
      const aerated = (w.aerators[c.id] ?? []).length > 0
      const flowOk = (c.hydro === 'bucket' || !c.supply ? 1 : clamp01(1.5 - c.sinceFlowS / 1800)) * (1 - 0.9 * (w.faultState.clog[c.id] ?? 0))
      const sb = solBody(w, c)
      if (sb) {
        w.rootG[sb.id] = (w.rootG[sb.id] ?? 0) + ps.biomassG * ps.count * ROOT_G_PER_BIOMASS
        feed = feedStatus((ps.tissue ??= {}), sb.body, pl, ps.stage, dtP / 86400, /flower|fruit|matur/.test(ps.stage) && pl.category !== 'leafy')
        ps.stress.ec = feed.a.osmotic
        ps.stress.ph = feed.a.phFit
        ps.stress.nut = feed.factor
        ps.signs = feed.signs.slice(0, 4)
        const rot = sb.body.chem.pathogen
        ps.rot = rot
        // roots need oxygen; a rot takes the rest
        const o2 = c.hydro === 'bucket' ? (aerated ? clamp01((sb.doMgL - 3) / 2) : clamp01((sb.doMgL - 2) / 3)) : clamp01((sb.doMgL - 2.5) / 2.5)
        ps.stress.root = Math.min(flowOk, o2) * (1 - 0.85 * clamp01((rot - 0.2) / 0.6))
      } else {
        ps.stress.ec = 1
        ps.stress.ph = 1
        ps.stress.nut = 1
        ps.stress.root = flowOk
      }
      ps.droughtS = Math.min(ps.stress.water, ps.stress.root) < 0.05 ? ps.droughtS + dtP : 0
    }
    ps.stress.light = c.dliYesterday > pl.dli[1] * 1.6 ? 0.85 : 1
    // pests, moulds and disorders: where they come from and how bad they are follow the air, the water and the crop
    const ail = (ps.ail ??= {})
    const shield = (ps.shield ??= {})
    const outdoors = z?.env === 'outdoor'
    const sbNow = c.kind === 'hydro' ? solBody(w, c) : undefined
    const edges: AilmentEdge[] = stepAilments({
      ail,
      shield,
      plant: pl,
      env: {
        tempC: temp,
        rhPct: rhHere,
        airflow: airHere,
        outdoors,
        algae: sbNow?.body.chem?.algae ?? 0,
        wet: c.kind === 'hydro' ? 0.9 : clamp01(availFrac(c)),
        caTissue: ps.tissue?.Ca ?? 1,
        ec: c.kind === 'hydro' ? c.ec : 0,
        ecHi: pl.ec[1],
        photoperiodH: c.lightHY ?? 12,
        dli: c.dliYesterday,
        stage: ps.stage,
        vigour: Math.min(1, (ps.vig ?? 1) + 0.2),
      },
      t: w.t,
      dtDays: dtP / 86400,
      seed: w.seed,
      key: ps.id,
      arrivalPerDay: outdoors ? 0.02 : z?.env === 'covered' ? 0.01 : 0.004,
      trapped: (shield.traps ?? 0) > w.t,
    })
    for (const e of edges) {
      const al = getAilment(e.id)
      if (!al) continue
      if (e.started) emitOnce(w, `ail:${ps.id}:${e.id}`, 3 * 86400, `${al.name} showing on ${lcFirst(who(ps))} in ${lcFirst(c.name)}. ${al.fix}`, 'warn', ps.itemId)
      if (e.bad) emitOnce(w, `ailbad:${ps.id}:${e.id}`, 3 * 86400, `${al.name} is getting bad on ${lcFirst(who(ps))} in ${lcFirst(c.name)}.`, 'bad', ps.itemId)
    }
    // a cutting has no roots yet: it lives on humidity and a damp medium until it strikes
    let rootingNow = false
    if ((ps.rooting ?? 0) > 0) {
      const damp = c.kind === 'soil' ? availFrac(c) > 0.3 : true
      // only a dome can hold the air humid; elsewhere a cutting roots slower in open air
      const humid = rhHere >= 70 || c.dome === undefined
      if (humid && damp) {
        ps.dryS = 0
        ps.rooting = Math.max(0, (ps.rooting ?? 0) - (dtP / 86400) * (clamp(temp - 10, 0, 14) / 14) * (rhHere >= 70 ? 1 : 0.5))
      } else {
        ps.dryS = (ps.dryS ?? 0) + dtP
      }
      rootingNow = (ps.rooting ?? 0) > 0
      if ((ps.dryS ?? 0) > 3 * 86400) {
        killPlant(w, ps, c, 'cutting dried out', 'dried out before it rooted. Cuttings need a humid dome and damp medium.')
        continue
      }
      if (!rootingNow) emitOnce(w, `rooted:${ps.id}`, 86400, `${cap(who(ps))} in ${lcFirst(c.name)} ${ps.count === 1 ? 'has' : 'have'} rooted. Time to harden off and pot on.`, 'good', ps.itemId)
    }
    if ((ail['damping-off'] ?? 0) > 0.85) {
      killPlant(w, ps, c, 'damping off', 'collapsed with damping off. Wet, cool, still air is the cause.')
      continue
    }
    const factor = Math.min(ps.stress.temp, ps.stress.water, ps.stress.root) * ps.stress.ec * ps.stress.ph * ps.stress.light * ps.stress.nut * growthFactor(ail)
    ps.vig = (ps.vig ?? 1) + (Math.min(1, factor) - (ps.vig ?? 1)) * (1 - Math.exp(-dtP / (10 * 86400)))
    const seen = [...(feed?.signs ?? []), ...ailmentSigns(ail)].sort((x, y) => y.sev - x.sev).slice(0, 5)
    ps.signs = seen.length ? seen : undefined
    ps.health += (factor - ps.health) * (1 - Math.exp(-dtP / (2 * 86400)))
    if (ps.droughtS > 4 * 86400) {
      ps.dead = true
      ps.stage = 'dead'
      ps.wilt = 1
      const wet = c.kind === 'hydro'
      const rotted = wet && (ps.rot ?? 0) > 0.4
      ps.problem = rotted ? 'root rot' : wet ? 'roots suffocated' : 'too dry'
      emit(w, `${cap(who(ps))} in ${lcFirst(c.name)} ${rotted ? 'died of root rot' : wet ? 'suffocated: the roots ran out of oxygen or water' : 'died of thirst'}.`, 'bad', ps.itemId)
      continue
    }
    const molAbsorbed = c.ppfd * 1e-6 * dtP * ps.spacingM2 * clamp(0.005, 0.97, cover)
    const headroom = clamp01(1 - ps.biomassG / (ps.maxBiomassG * 1.15))
    const co2f = z && z.env !== 'outdoor' ? co2Factor(z.co2ppm ?? 550) : 1
    const dB = pl.lue * molAbsorbed * factor * headroom * co2f * (rootingNow ? 0.15 : 1)
    co2mg[c.zone] = (co2mg[c.zone] ?? 0) + dB * ps.count * 1470
    ps.biomassG += dB
    if (feed) {
      const sb = solBody(w, c)
      if (sb) takeFeed(sb.body, pl, ps.stage, dB, ps.count, co2Of(w, c.zone))
    }
    // what is standing on the plant to pick: it grows with the crop and stops at the catalogue yield
    ps.harvestG = readyGrams(ps.biomassG, ps.maxBiomassG, pl.yieldG * (ps.careMul ?? 1))
    ps.stage = rootingNow ? 'rooting' : pl.stageName(ps.devDays)
    // how it looks
    const waterWilt = 1 - Math.min(ps.stress.water, ps.stress.root)
    ps.wilt = clamp01(Math.max(waterWilt, (1 - ps.stress.temp) * 0.6))
    ps.problem =
      ps.stress.water < 0.6
        ? c.kind === 'soil' ? 'soil too dry' : 'not enough water'
        : ps.stress.root < 0.7
          ? c.kind === 'soil' ? 'roots drowning' : c.hydro === 'nft' ? 'water has stopped flowing' : 'roots need air'
          : ps.stress.temp < 0.6
            ? temp > tOpt[1] ? 'too hot' : 'too cold'
            : ps.stress.ec < 0.7 || ps.stress.ph < 0.7
              ? ps.signs?.[0]?.label ?? 'nutrient water is off'
              : ps.stress.nut < 0.7
                ? ps.signs?.[0]?.label ?? 'not eating well'
                : (ps.signs?.[0]?.sev ?? 0) > 0.3
                  ? ps.signs?.[0]?.label
                  : undefined
    if (!ps.harvestAnnounced && ps.devDays >= ps.harvestDays) {
      ps.harvestAnnounced = true
      const grams = Math.round(ps.harvestG * ps.count)
      emitOnce(w, `harvest:${ps.plantId}:${c.id}`, 86400, `${cap(who(ps))} in ${lcFirst(c.name)} ${ps.count === 1 ? 'is' : 'are'} ready to harvest${grams >= 10 ? ` (about ${grams} g)` : ''}.`, 'good', ps.itemId)
    }
    if (ps.wilt > 0.35) (bad[ps.container] ??= []).push(ps)
  }
  w.zones.forEach((z, i) => {
    z.co2UseMgS = (co2mg[i] ?? 0) / Math.max(1, dtP)
  })
  // group the wilting talk by container
  w.containers.forEach((c, i) => {
    const list = bad[i]
    const was = w.wiltFlag[c.id]
    if (list?.length && !was) {
      w.wiltFlag[c.id] = true
      const first = list[0] as PlantState
      const why = first.problem ?? 'stressed'
      const n = list.reduce((a, b) => a + b.count, 0)
      const same = list.every((x) => x.plantId === first.plantId)
      const who_ = n === 1 ? first.name : same ? `${n} ${lcFirst(first.name)} plants` : `${n} plants`
      emit(w, `${cap(who_)} in ${lcFirst(c.name)} ${n === 1 ? 'is' : 'are'} wilting: ${why}.`, 'warn', first.itemId)
    } else if (!list?.length && was) {
      const stillBad = c.plants.some((pi) => (w.plants[pi] as PlantState).wilt > 0.15 && !(w.plants[pi] as PlantState).dead)
      if (!stillBad) {
        w.wiltFlag[c.id] = false
        emit(w, `${cap(c.name)} has perked up again.`, 'good', c.id)
      }
    }
  })
}

/* ------------------------------------------------------------------------------------------------ gardener */

function doRounds(w: World) {
  const done: string[] = []
  let litres = 0
  for (const c of w.containers) {
    if (!c.handWatered) continue
    if (c.kind === 'soil') {
      if (!c.plants.length || availFrac(c) >= 0.45) continue
      const add = c.fcL * 0.98 - c.waterL
      if (add <= 0) continue
      addWater(w, c, add)
      litres += add
      done.push(c.name)
    } else if (c.hydro === 'bucket') {
      if (c.volumeL < c.capacityL * 0.7) {
        const add = c.capacityL - c.volumeL
        if (c.chem) {
          mixInto(c.chem, c.volumeL, starterChem(w.options.tapWater, 1.3, 5.9), add)
          syncMeters(c, co2Of(w, c.zone))
        }
        c.volumeL = c.capacityL
        litres += add
        done.push(c.name)
      }
    } else if (!c.supply) {
      // an NFT channel with no plumbing: the gardener checks it by hand
      c.sinceFlowS = 0
    }
  }
  if (done.length) {
    w.totals.mainsL += litres
    emit(w, done.length > 3 ? `You did the morning rounds: watered ${done.length} beds and pots (${fmtL(litres)} L).` : `You watered ${done.map(lcFirst).join(', ')} (${fmtL(litres)} L).`, 'info')
  }
}

/* ------------------------------------------------------------------------------------------------ run log */

function logRuns(w: World, dt: number) {
  for (const a of Object.values(w.circuit.actuators)) {
    const d = w.duty[a.item] ?? 0
    const sm = getSmart(a.smartId)
    const name = cap(nameOf(w, a.item))
    if (a.kind === 'pump' || a.kind === 'valve') {
      const s = w.sessions[a.item]
      if (d > 0) {
        if (!s) w.sessions[a.item] = { startT: w.t - dt * 1000, seconds: 0, litres: 0, before: {}, gain: {} }
        const cur = w.sessions[a.item]
        if (cur) {
          cur.seconds += d * dt
          cur.litres += ((w.itemFlow[a.item] ?? 0) * dt) / 60
        }
      } else if (s) {
        delete w.sessions[a.item]
        const top = Object.entries(s.gain).sort((x, y) => y[1] - x[1])[0]
        const c = top ? w.containers[w.cIndex[top[0]] ?? -1] : undefined
        const verb = a.kind === 'pump' ? 'ran' : 'was open'
        let text = `${name} ${verb} ${fmtS(s.seconds)}`
        if (s.litres > 0.05) text += ` (${fmtL(s.litres)} L)`
        if (c && s.before[c.id] !== undefined) text += ` — ${c.name} moisture ${Math.round(s.before[c.id] as number)}% → ${Math.round(moisturePct(c))}%`
        else if (c) text += ` into ${lcFirst(c.name)}`
        emit(w, `${text}.`, 'info', a.item)
      }
    } else if (a.kind === 'light') {
      const on = d > 0
      if (on !== (w.lightOn[a.item] ?? false)) {
        w.lightOn[a.item] = on
        emit(w, `${name} switched ${on ? 'on' : 'off'}.`, 'info', a.item)
      }
    }
    void sm
  }
}
