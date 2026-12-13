/**
 * Build the live world from a Garden. Everything the simulation needs is derived once here; `step` only moves numbers.
 */
import { cycleDays, getPart, getPlant, stageAt } from '@/catalog'
import { getSmart } from '@/catalog/smart'
import { getThing } from '@/catalog/things'
import { careFactor } from '@/lib/care'
import { daysToHarvest } from '@/lib/grow'
import { containerAt, sizeOf, toLocal, worldPos } from '@/lib/layout'
import { getPipeType } from '@/catalog/pipes'
import { solveNetwork } from '@/lib/hydraulics'
import type { Garden, Item } from '@/model/garden'
import { buildCircuit, smartOf } from './electronics'
import { clockLabel } from './events'
import { collectRules, defaultRules, newController, type Rule } from './rules'
import { fillSoil, soilSpec } from './soil'
import {
  type Container,
  DEFAULT_OPTIONS,
  type Light,
  type PlantState,
  type SimOptions,
  type Tank,
  type World,
  type Zone,
} from './types'
import { ecOf, phOf } from './hydro/chem'
import { newFaultState } from './hydro/faults'
import { starterChem, tapChem } from './hydro/mix'
import { ROOM_DEVICES, type RoomDeviceKind, roomDevice } from './hydro/room'
import { makeWeather, tzOffsetMin, type WeatherInput } from './weather'

export interface LoadOptions {
  /** random seed: same seed + same garden + same start time = same run */
  seed?: number
  /** UTC ms the run starts at (default: now) */
  startMs?: number
  weather?: WeatherInput
  /** simulate the climate of this place (a city preset) instead of where the garden is */
  climate?: { lat: number; lon: number; timezone?: string; normals?: import('./weather').Normals }
  options?: Partial<SimOptions>
  /** override the rules (default: the garden's program, else kit defaults) */
  rules?: Rule[]
  /** starting fill of each tank, 0..1 (default 0.7) */
  levels?: Record<string, number>
  /** emulated boards for real code mode (built by the worker from `EmuProgram`s) */
  emu?: import('./emu/hub').EmuHub
  /** the programs to emulate; the worker (or `useSim.load`) turns them into `emu` before the world is built */
  emuPrograms?: import('./emu/types').EmuProgram[]
  /** rebuilding a running world after an edit: keep the water, nutrients and plant condition of what is still there */
  carry?: boolean
}

export const DEFAULT_TANK_LEVEL = 0.7
/** roof area a rain barrel collects from, m2 (a shed or garage roof) */
export const BARREL_CATCH_M2 = 3

const COEF = { extinction: 0.7, leafAreaPerG: 0.015 }
export { COEF as PLANT_COEF }

export const daysBetweenMs = (a: number, b: number) => (b - a) / 86_400_000

export function idealBiomass(maxG: number, cycle: number, days: number) {
  const x = Math.min(1.2, Math.max(0, days) / Math.max(1, cycle))
  return maxG / (1 + Math.exp(-9 * (x - 0.55)))
}

/**
 * Fresh grams standing on one plant: the crop that has put on mass, from the biomass the light model accumulates.
 * `maxBiomassG` is set in buildWorld so that `biomassG === maxBiomassG` is exactly the catalogue `yieldG`; the first
 * 5 % of the plant is stem, leaf and root, so a seedling has nothing to pick. Clamped at `yieldG`, which makes the
 * yield saturate: a plant left standing another week cannot grow more crop than the catalogue says it carries.
 */
export function readyGrams(biomassG: number, maxBiomassG: number, yieldG: number) {
  if (!(maxBiomassG > 0) || !(yieldG > 0)) return 0
  const f = Math.min(1, Math.max(0, biomassG / maxBiomassG))
  return yieldG * Math.min(1, Math.max(0, (f - 0.05) / 0.95))
}

/** display names: label, else the thing's name with a number when there are several */
function nameItems(g: Garden): Record<string, string> {
  const base = (it: Item) => it.label ?? (it.thing === 'plant' ? (getPlant(it.plantId ?? '')?.common ?? 'Plant') : (getSmart(it.thing)?.name ?? getThing(it.thing)?.name ?? it.thing))
  const counts = new Map<string, number>()
  for (const it of g.items) if (!it.label) counts.set(base(it), (counts.get(base(it)) ?? 0) + 1)
  const seen = new Map<string, number>()
  const out: Record<string, string> = {}
  for (const it of g.items) {
    const b = base(it)
    if (it.label || (counts.get(b) ?? 0) < 2) out[it.id] = b
    else {
      const n = (seen.get(b) ?? 0) + 1
      seen.set(b, n)
      out[it.id] = `${b} ${n}`
    }
  }
  return out
}

const isHydroBucket = (t: string) => t === 'dwc-bucket' || t === 'tower'

/** the tank that feeds an item by following pipes backwards (an NFT channel's reservoir) */
function findSupply(g: Garden, byId: Map<string, Item>, id: string, depth = 0): string | undefined {
  if (depth > 5) return undefined
  for (const p of g.pipes) {
    if (p.to.item !== id) continue
    const src = p.from.item
    if (!src) continue
    const it = byId.get(src)
    if (it) {
      if (it.thing === 'tank' || it.thing === 'rain-barrel') return it.id
      let cur: Item | undefined = it
      for (let n = 0; cur?.parent && n < 4; n++) cur = byId.get(cur.parent)
      if (cur && (cur.thing === 'tank' || cur.thing === 'rain-barrel')) return cur.id
      const up = findSupply(g, byId, src, depth + 1)
      if (up) return up
    } else {
      const parentPipe = g.pipes.find((q) => q.id === src)
      if (parentPipe?.from.item) {
        const it2 = byId.get(parentPipe.from.item)
        if (it2 && (it2.thing === 'tank' || it2.thing === 'rain-barrel')) return it2.id
        const up = it2 ? findSupply(g, byId, it2.id, depth + 1) : undefined
        if (up) return up
      }
    }
  }
  return undefined
}

export function createWorld(g: Garden, lo: LoadOptions = {}): World {
  const seed = (lo.seed ?? 1) >>> 0
  const startT = lo.startMs ?? Date.now()
  const lat = lo.climate?.lat ?? g.place?.lat ?? 45
  const lon = lo.climate?.lon ?? g.place?.lon ?? 0
  const tz = lo.climate?.timezone ?? g.place?.timezone
  const options: SimOptions = { ...DEFAULT_OPTIONS, ...lo.options }
  // no place chosen and no weather loaded: a mild spring day (a real place keeps the real season)
  const mild = !lo.weather?.hourly?.tempC.length && !lo.weather?.days?.length && (!g.place || g.place.source === 'default') && !lo.climate
  const wx = makeWeather(lat, lon, seed, lo.climate?.normals ? { ...lo.weather, normals: lo.climate.normals } : lo.weather, mild)
  const offsetMin = tzOffsetMin(tz, startT)
  const names = nameItems(g)
  const byId = new Map(g.items.map((i) => [i.id, i]))
  const now = wx.at(startT, offsetMin)

  /* ---- zones */
  const indoorRoom = g.kind === 'indoor'
  const zones: Zone[] = [
    {
      id: 'outside',
      env: indoorRoom ? 'indoor' : 'outdoor',
      areaM2: g.size.w * g.size.d,
      volumeM3: g.size.w * g.size.d * 2.6,
      ua: indoorRoom ? g.size.w * g.size.d * 2.2 * 2 : 0,
      tempC: indoorRoom ? 21 : now.tempC,
      rhPct: indoorRoom ? 55 : now.rhPct,
      heatW: 0,
    },
  ]
  const structures = g.items.filter((i) => i.thing === 'tent' || i.thing === 'greenhouse')
  for (const s of structures) {
    const sz = sizeOf(s)
    const area = sz.w * sz.d
    const tent = s.thing === 'tent'
    zones.push({
      id: s.id,
      env: tent ? 'indoor' : 'covered',
      item: s.id,
      areaM2: area,
      volumeM3: area * sz.h * (tent ? 1 : 0.75),
      ua: area * 2.2 * (tent ? 8 : 6),
      tempC: tent ? 21 : now.tempC,
      rhPct: tent ? 55 : now.rhPct,
      heatW: 0,
    })
  }
  const zoneAt = (x: number, z: number): number => {
    let best = 0
    let bestArea = Number.POSITIVE_INFINITY
    structures.forEach((s, i) => {
      const l = toLocal(g, s, x, z)
      const sz = sizeOf(s)
      if (Math.abs(l.x) <= sz.w / 2 && Math.abs(l.z) <= sz.d / 2 && sz.w * sz.d < bestArea) {
        best = i + 1
        bestArea = sz.w * sz.d
      }
    })
    return best
  }
  const zoneOf: Record<string, number> = {}
  for (const it of g.items) {
    const wp = worldPos(g, it)
    zoneOf[it.id] = zoneAt(wp.x, wp.z)
  }

  /* ---- hydro in the garden decides the water chemistry of tanks */
  const hasHydro = g.items.some((i) => getThing(i.thing)?.group === 'hydro')
  const co2 = 420
  const startChem = () => (hasHydro ? starterChem(options.tapWater, 1.3, 5.9, co2) : tapChem(options.tapWater))
  const tapEc = hasHydro ? ecOf(startChem()) : ecOf(tapChem(options.tapWater))
  const tapPh = hasHydro ? 5.9 : phOf(tapChem(options.tapWater), co2)

  /* ---- containers */
  const containers: Container[] = []
  const cIndex: Record<string, number> = {}
  const autoWatered = new Set<string>()
  for (const it of g.items) {
    const t = getThing(it.thing)
    if (!t?.holdsPlants) continue
    const sz = sizeOf(it)
    const area = t.round ? Math.PI * (sz.w / 2) ** 2 : sz.w * sz.d
    const zone = zoneOf[it.id] ?? 0
    const env = zones[zone]?.env ?? 'outdoor'
    const c: Container = {
      id: it.id,
      name: names[it.id] ?? t.name,
      kind: t.group === 'hydro' ? 'hydro' : 'soil',
      zone,
      areaM2: area,
      waterL: 0,
      wiltL: 0,
      fcL: 0,
      satL: 0,
      capacityL: 0,
      volumeL: 0,
      ec: tapEc,
      ph: tapPh,
      tempC: zones[zone]?.tempC ?? 20,
      doMgL: 8,
      chem: undefined,
      dome: it.thing === 'seed-tray' || undefined,
      sinceFlowS: 0,
      rainFed: env === 'outdoor' && !isHydroBucket(it.thing) && it.thing !== 'nft-channel',
      demandArea: 0,
      cover: 0,
      ppfd: 0,
      dliToday: 0,
      dliYesterday: 0,
      stressW: 1,
      handWatered: false,
      plants: [],
      lampPpf: 0,
      puddleL: 0,
    }
    if (c.kind === 'soil') fillSoil(c, soilSpec(g, it).awcL, 0.8)
    else if (isHydroBucket(it.thing)) {
      c.hydro = 'bucket'
      c.capacityL = t.capacityL ?? 19
      c.volumeL = c.capacityL * 0.9
      c.chem = starterChem(options.tapWater, 1.3, 5.9, co2)
      c.ec = ecOf(c.chem)
      c.ph = phOf(c.chem, co2)
    } else {
      c.hydro = 'nft'
      c.supply = findSupply(g, byId, it.id)
      if (!c.supply) c.chem = starterChem(options.tapWater, 1.3, 5.9, co2)
      c.ec = c.chem ? ecOf(c.chem) : tapEc
      c.ph = c.chem ? phOf(c.chem, co2) : tapPh
    }
    cIndex[it.id] = containers.length
    containers.push(c)
  }

  /* ---- plants (lone plants such as trees get a root-zone bucket of their own) */
  const plants: PlantState[] = []
  const plantOf: Record<string, number> = {}
  const cohorts = new Map<string, number>()
  for (const it of g.items) {
    if (it.thing !== 'plant' || !it.plantId) continue
    const p = getPlant(it.plantId)
    if (!p) continue
    let ci = it.parent ? cIndex[it.parent] : undefined
    if (ci === undefined) {
      const wp = worldPos(g, it)
      const host = it.parent ? undefined : containerAt(g, wp.x, wp.z)
      ci = host ? cIndex[host.id] : undefined
    }
    if (ci === undefined) {
      const zone = zoneOf[it.id] ?? 0
      const spacing = Math.max(0.3, p.spacingCm / 100)
      const area = Math.max(1, spacing * spacing)
      const c: Container = {
        id: `root:${it.id}`,
        name: names[it.id] ?? p.common,
        kind: 'soil',
        zone,
        areaM2: area,
        waterL: 0,
        wiltL: 0,
        fcL: 0,
        satL: 0,
        capacityL: 0,
        volumeL: 0,
        ec: 0,
        ph: 7,
        tempC: 20,
        doMgL: 8,
        chem: undefined,
        sinceFlowS: 0,
        rainFed: zones[zone]?.env === 'outdoor',
        demandArea: 0,
        cover: 0,
        ppfd: 0,
        dliToday: 0,
        dliYesterday: 0,
        stressW: 1,
        handWatered: false,
        virtual: true,
        plants: [],
        lampPpf: 0,
        puddleL: 0,
      }
      const depth = Math.min(1, Math.max(0.4, p.rootDepthCm / 100 / 1.5))
      fillSoil(c, 1.6 * depth * 100 * area * (g.soil === 'sandy' ? 0.5 : g.soil === 'clay' ? 1.2 : 1), 0.8)
      ci = containers.length
      cIndex[c.id] = ci
      cIndex[it.id] = ci
      containers.push(c)
    }
    const planted = it.plantedAt ? Date.parse(it.plantedAt) : startT
    const devDays = Math.max(0, daysBetweenMs(planted, startT))
    const future = planted > startT
    // plants of one kind, planted the same day, in one bed share one state (a cohort): thousands of plants stay cheap
    const gkey = `${ci}|${p.id}|${future ? `f${Math.round(planted / 86_400_000)}` : Math.round(devDays)}|${careFactor(it.care).toFixed(2)}`
    const gi = cohorts.get(gkey)
    if (gi !== undefined) {
      const g0 = plants[gi] as PlantState
      g0.items.push(it.id)
      g0.count++
      plantOf[it.id] = gi
      continue
    }
    const cycle = cycleDays(p)
    const maxBiomassG = Math.max(1, (p.yieldG * 0.1) / Math.max(0.05, p.harvestIndex))
    const biomassG = future ? 0 : idealBiomass(maxBiomassG, cycle, devDays)
    const spacing = p.spacingCm / 100
    const ps: PlantState = {
      id: it.id,
      itemId: it.id,
      items: [it.id],
      count: 1,
      plantId: p.id,
      container: ci,
      name: p.common,
      devDays,
      biomassG,
      maxBiomassG,
      harvestG: readyGrams(biomassG, maxBiomassG, p.yieldG),
      stage: future ? 'not-planted' : devDays >= cycle ? 'harvest-ready' : stageAt(p, devDays).name,
      stress: { temp: 1, water: 1, light: 1, ec: 1, ph: 1, root: 1, nut: 1 },
      tissue: undefined,
      signs: undefined,
      rot: undefined,
      ail: undefined,
      shield: undefined,
      vig: undefined,
      rooting: it.propagation === 'clone' && devDays < 10 ? 10 - devDays : undefined,
      dryS: undefined,
      openUntil: it.care?.lastPruneAt ? Date.parse(it.care.lastPruneAt) + 10 * 86_400_000 : undefined,
      health: 1,
      droughtS: 0,
      wilt: 0,
      dead: false,
      wilting: false,
      harvestAnnounced: devDays >= daysToHarvest(p),
      harvestDays: Math.max(1, daysToHarvest(p)),
      spacingM2: spacing * spacing,
      future,
      plantedMs: planted,
      careMul: careFactor(it.care),
    }
    ;(containers[ci] as Container).plants.push(plants.length)
    cohorts.set(gkey, plants.length)
    plantOf[it.id] = plants.length
    plants.push(ps)
  }

  /* ---- tanks */
  const tanks: Record<string, Tank> = {}
  for (const it of g.items) {
    if (it.thing !== 'tank' && it.thing !== 'rain-barrel') continue
    const t = getThing(it.thing)
    const sz = sizeOf(it)
    const dflt = t?.size ?? sz
    const capacityL = Math.max(1, (t?.capacityL ?? 60) * ((sz.w * sz.d * sz.h) / Math.max(1e-6, dflt.w * dflt.d * dflt.h)))
    const area = t?.round ? Math.PI * (sz.w / 2) ** 2 : sz.w * sz.d
    const zone = zoneOf[it.id] ?? 0
    const outdoors = zones[zone]?.env === 'outdoor'
    const lvl = Math.max(0, Math.min(1, lo.levels?.[it.id] ?? DEFAULT_TANK_LEVEL))
    tanks[it.id] = {
      id: it.id,
      name: names[it.id] ?? t?.name ?? 'Tank',
      capacityL,
      volumeL: capacityL * lvl,
      catchM2: it.thing === 'rain-barrel' && outdoors ? Math.max(BARREL_CATCH_M2, area) : 0,
      areaM2: area,
      ec: tapEc,
      ph: tapPh,
      tempC: zones[zone]?.tempC ?? 18,
      doMgL: 8,
      chem: startChem(),
      zone,
      low: false,
      empty: false,
      full: false,
      hydro: hasHydro,
      puddleL: 0,
    }
  }

  /* ---- room appliances: each has its own thermostat or hygrostat */
  for (const it of g.items) {
    if (!(ROOM_DEVICES as { kind: string }[]).some((d) => d.kind === (it.thing === 'ac-unit' ? 'ac' : it.thing))) continue
    const kind = (it.thing === 'ac-unit' ? 'ac' : it.thing) as RoomDeviceKind
    const z = zones[zoneOf[it.id] ?? 0]
    if (!z) continue
    ;(z.devices ??= []).push({ id: it.id, kind, setpoint: roomDevice(kind).setpoint, enabled: true, running: false })
  }

  /* ---- lights */
  const lights: Record<string, Light> = {}
  for (const it of g.items) {
    const sm = smartOf(it)
    if (!sm || sm.id !== 'light-bar') continue
    const part = getPart(sm.catalogId)
    const parent = it.parent ? byId.get(it.parent) : undefined
    const zone = zoneOf[it.id] ?? 0
    let targets: number[] = []
    let cover = 0.25
    if (parent && cIndex[parent.id] !== undefined) {
      targets = [cIndex[parent.id] as number]
      cover = Math.max(0.25, (containers[targets[0] as number] as Container).areaM2)
    } else if (zone > 0) {
      targets = containers.map((c, i) => (c.zone === zone ? i : -1)).filter((i) => i >= 0)
      cover = Math.max(0.25, zones[zone]?.areaM2 ?? 1)
    } else {
      const wp = worldPos(g, it)
      const host = containerAt(g, wp.x, wp.z)
      if (host && cIndex[host.id] !== undefined) {
        targets = [cIndex[host.id] as number]
        cover = Math.max(0.25, (containers[targets[0] as number] as Container).areaM2)
      }
    }
    lights[it.id] = { id: it.id, name: names[it.id] ?? 'Grow light', zone, watts: part?.physics.watts ?? 30, ppf: part?.physics.ppfUmolPerS ?? 66, coverM2: cover, targets }
  }

  /* ---- fans: they ventilate the zone they hang in */
  const fans: Record<string, { id: string; zone: number; m3h: number }> = {}
  for (const it of g.items) {
    const sm = smartOf(it)
    if (!sm || sm.id !== 'fan-tent') continue
    fans[it.id] = { id: it.id, zone: zoneOf[it.id] ?? 0, m3h: getPart(sm.catalogId)?.physics.airflowM3h ?? 120 }
  }

  /* ---- which containers are watered automatically (the virtual gardener leaves those alone) */
  for (const p of g.pipes) {
    const type = getPipeType(p.kind)
    const end = p.to.item ? byId.get(p.to.item) : undefined
    if (end) autoWatered.add(end.thing === 'plant' && end.parent ? end.parent : end.id)
    if (type && (type.kind === 'drip' || type.kind === 'soaker' || type.kind === 'sprinkler')) {
      for (let k = 0; k <= 8; k++) {
        const x = p.from.x + ((p.to.x - p.from.x) * k) / 8
        const z = p.from.z + ((p.to.z - p.from.z) * k) / 8
        const c = containerAt(g, x, z)
        if (c) autoWatered.add(c.id)
      }
    }
    if (!end) {
      const c = containerAt(g, p.to.x, p.to.z)
      if (c) autoWatered.add(c.id)
    }
  }
  for (const k of g.intents ?? []) if (k.kind === 'auto-water' && k.target) autoWatered.add(k.target)
  for (const c of containers) c.handWatered = !autoWatered.has(c.id)

  /* ---- electronics and rules */
  const circuit = buildCircuit(g, names)
  const rules =
    lo.rules ??
    collectRules(g) ??
    defaultRules(g, (pump, target) => {
      try {
        return solveNetwork(g, { on: { [pump.id]: true } }).deliveries[target.id] ?? 0
      } catch {
        return 0
      }
    })

  const w: World = {
    seed,
    garden: g,
    names,
    t: startT,
    startT,
    steps: 0,
    lat,
    lon,
    timezone: tz,
    offsetMin,
    offsetCheckT: startT,
    wx,
    now,
    nowUntil: startT,
    zones,
    containers,
    cIndex,
    tanks,
    plants,
    plantOf,
    lights,
    fans,
    circuit,
    ctrl: newController(),
    rules,
    duty: {},
    manual: {},
    faults: {},
    held: {},
    readings: {},
    flows: {},
    itemFlow: {},
    plantAcc: 0,
    faultState: newFaultState(),
    rootG: {},
    frostCheckT: 0,
    sessions: {},
    emu: lo.emu,
    serialOut: [],
    events: [],
    seq: 0,
    seen: {},
    totals: { mainsL: 0, rainL: 0, runoffL: 0, pumpedL: 0, energyWh: 0 },
    warnings: [],
    options,
    gardenerDay: -1,
    taps: g.items.filter((i) => i.thing === 'tap').map((i) => i.id),
    tapOpen: {},
    autoWatered,
    gained: {},
    byId,
    zoneOf,
    burnt: {},
    faultAt: {},
    rain: { on: false, mm: 0, startVol: {} },
    wiltFlag: {},
    aerators: {},
    lightOn: {},
    psuAmps: {},
  }
  for (const tk of Object.values(tanks))
    if (tk.chem && tk.hydro) {
      const tw = worldPos(g, byId.get(tk.id) as Item)
      w.aerators[tk.id] = g.items.filter((i) => i.thing === 'pump-air' && Math.hypot(worldPos(g, i).x - tw.x, worldPos(g, i).z - tw.z) < 0.9).map((i) => i.id)
    }
  for (const c of containers)
    if (c.hydro === 'bucket') {
      const bw = worldPos(g, byId.get(c.id) as Item)
      w.aerators[c.id] = g.items
        .filter((i) => i.thing === 'pump-air' && Math.hypot(worldPos(g, i).x - bw.x, worldPos(g, i).z - bw.z) < 0.9)
        .map((i) => i.id)
    }
  // taps are open when a smart valve sits downstream (the valve decides); otherwise closed until poked open
  for (const it of g.items)
    if (it.thing === 'tap') {
      const seen = new Set<string>()
      const stack = [it.id]
      let valve = false
      while (stack.length) {
        const id = stack.pop() as string
        if (seen.has(id)) continue
        seen.add(id)
        for (const p of g.pipes) {
          if (p.from.item !== id) continue
          const to = p.to.item
          if (!to) continue
          if (byId.get(to)?.thing === 'valve-solenoid') valve = true
          stack.push(to)
        }
        // a valve's own outlet pipe starts at the valve
      }
      w.tapOpen[it.id] = valve
    }
  w.warnings = [...circuit.warnings]
  void clockLabel
  return w
}
