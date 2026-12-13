/**
 * Shared types of the world engine: the state (`World`), what the UI gets (`Snapshot`) and events.
 * Everything the UI/worker exchange is plain JSON (no Maps, no class instances).
 */
import type { Solution } from '@/lib/hydraulics'
import type { Garden, Item } from '@/model/garden'
import type { Chem } from './hydro/chem'
import type { FaultState } from './hydro/faults'
import type { Sign } from './hydro/crops'
import type { Wx, WeatherModel } from './weather'

/* =========================================================================================
 *  PUBLIC: what the UI receives
 * ========================================================================================= */

export type EventTone = 'info' | 'good' | 'warn' | 'bad'

/** One plain-English line in the activity log */
export interface SimEvent {
  /** increasing id, so the UI can ask "events after n" */
  seq: number
  /** sim time, UTC ms */
  t: number
  /** local wall-clock label "07:00" */
  clock: string
  /** "Day 3" style label: whole sim days since the start */
  day: number
  text: string
  tone: EventTone
  /** the item this is about, so the UI can zoom to it */
  item?: string
}

/** A reading shown floating over a sensor or part */
export interface Gauge {
  item: string
  label: string
  value: number | string
  unit?: string
  /** 0..1 for a bar/needle when it makes sense */
  frac?: number
  tone: 'ok' | 'low' | 'high' | 'bad'
}

/** Per-item live state. Only the fields that apply to the item are present. */
export interface ItemState {
  /** soil bed/pot: moisture as a probe would report it, 0..100 (about 10 = wilting point, 70 = field capacity) */
  moisture?: number
  /** soil bed/pot: litres of water held, and the most it holds before draining */
  waterL?: number
  /** tank/barrel/bucket: how full, 0..1 */
  level?: number
  /** tank/barrel/bucket/NFT supply: litres */
  volumeL?: number
  /** nutrient strength mS/cm and acidity */
  ec?: number
  ph?: number
  /** water or air temperature, deg C */
  tempC?: number
  /** reservoir/bucket: dissolved oxygen, mg/L */
  doMgL?: number
  /** pump/valve/light/air pump/relay: energised right now (any part of this step) */
  on?: boolean
  /** share of the last step it was on, 0..1 (below 1 only at fast speeds) */
  duty?: number
  /** pump/valve: current flow L/min */
  flowLpm?: number
  /** plant: 0 = fine, 1 = fully wilted */
  wilt?: number
  /** plant: 0..1 along the way to harvest (same scale as `growthOf` in grow.ts) */
  growth?: number
  /** plant: overall health 0..1, and the current stage name */
  health?: number
  stage?: string
  /**
   * plant: fresh grams standing on this plant right now, the mass you would pick. 0 at sowing and again when
   * it dies, rising with growth and saturating at the catalogue yield, so a late harvest cannot keep doubling.
   */
  yieldG?: number
  dead?: boolean
  /** seed tray: is the dome on */
  dome?: boolean
  /** a short plain reason when something is wrong ("soil too dry", "too hot") */
  problem?: string
  /** light: PPFD reaching the plants, umol/m2/s. Containers: PPFD at the canopy */
  ppfd?: number
  /** sensor: what the board would read, in `unit` (undefined when it can't be read) */
  value?: number
  unit?: string
  /** sensor: a second reading for two-channel sensors (humidity) */
  value2?: number
  unit2?: string
  /** sensor: 'ok' or why there's no reading ("not wired", "no power") */
  status?: string
  /** sensor fault being simulated */
  fault?: SensorFault
  /** container: PPFD, sun cover etc are not exposed; puddle: litres lying on the ground near it (overflow) */
  puddleL?: number
  /** board: powered, and the pins it is driving (name -> 0/1) */
  powered?: boolean
  pins?: Record<string, number>
  /** psu: amps drawn and the most it gives */
  amps?: number
  maxAmps?: number
  /** a part that burnt out (wrong voltage) */
  burnt?: boolean
  /** hydro / tank: a short note */
  note?: string
  /** tent/room/greenhouse: relative humidity %, CO2 ppm, circulation 0..1 and air changes per hour */
  rhPct?: number
  co2ppm?: number
  airflow?: number
  ach?: number
  /** a device that is a room appliance: its setpoint, and whether the thermostat has it running */
  setpoint?: number
  /** reservoir/bucket: ppm of each nutrient, alkalinity, peroxide and the water's health, as a lab test would give */
  water?: WaterReport
  /** plant: what a grower sees, worst first (hands-on inspection) */
  signs?: Sign[]
  /** plant: how good the harvest would be right now */
  quality?: { score: number; grade: 'A' | 'B' | 'C' | 'cull'; notes: string[] }
}

/** everything a lab strip or a close-up inspection of a reservoir can show */
export interface WaterReport {
  /** mg/L of each element (N is NO3-N + NH4-N) */
  ppm: Record<string, number>
  /** nitrogen forms, mg/L as N */
  no3: number
  nh4: number
  /** alkalinity as mg/L CaCO3 (what a test kit reports) */
  alkMgL: number
  h2o2: number
  /** 0..1: root pathogen load, algae, beneficial microbes */
  pathogen: number
  algae: number
  benefic: number
}

export type SensorFault = 'stuck' | 'dead' | 'drift' | 'noisy'

export interface Snapshot {
  v: 1
  /** sim time, UTC ms */
  time: number
  /** local clock "HH:MM" and "YYYY-MM-DD" in the garden's time zone */
  clock: string
  date: string
  /** whole days since the start of this run */
  day: number
  /** seconds of sim time per second of real time, and whether it is running */
  speed: number
  running: boolean
  weather: {
    tempC: number
    rhPct: number
    rainMmH: number
    cloud: number
    windKmh: number
    solarWm2: number
    et0MmH: number
    isDay: boolean
    sunElevation: number
    sunAzimuth: number
    source: 'real' | 'forecast' | 'typical'
  }
  items: Record<string, ItemState>
  /** L/min entering each pipe (averaged over the last step), for the water particles */
  flows: Record<string, number>
  /** events since the previous snapshot (the store keeps the history) */
  events: SimEvent[]
  /** floating labels over sensors and parts */
  gauges: Gauge[]
  /** plain-English problems with the setup right now (pump in an empty tank, pin cannot read analog...) */
  warnings: string[]
  totals: {
    mainsL: number
    rainL: number
    runoffL: number
    pumpedL: number
    energyWh: number
    /** fresh grams standing on the plants that are ripe right now (what a harvest would pick) */
    cropG: number
    /** how many pickings are recorded in the garden this run was built from */
    harvested: number
  }
  /** frames/ticks computed so far (for debugging and tests) */
  steps: number
  /** text printed by emulated boards (real code mode) since the previous snapshot */
  serial?: { board: string; text: string }[]
}

/* =========================================================================================
 *  INTERNAL: the world
 * ========================================================================================= */

export interface Zone {
  id: string
  /** 'outdoor' | 'covered' (greenhouse) | 'indoor' (tent or room) */
  env: 'outdoor' | 'covered' | 'indoor'
  /** item that makes the zone (tent / greenhouse) */
  item?: string
  areaM2: number
  volumeM3: number
  /** W/K to the outside */
  ua: number
  tempC: number
  rhPct: number
  /** extra heat from lights this step, W */
  heatW: number
  /** air moved out by running fans this step, m3/h */
  fanM3h?: number
  /** CO2 in the air, ppm (undefined: outdoor 420, a room 550) */
  co2ppm?: number
  /** absolute humidity, g of water per m3 of air (rooms, tents, greenhouses) */
  ah?: number
  /** how well the air moves over the leaves, 0..1 */
  airflow?: number
  /** air changes per hour (leaks plus fans) */
  ach?: number
  /** g/h of vapour given off by plants and water, mg/s of CO2 they take: set by the plant update */
  vaporGh?: number
  co2UseMgS?: number
  /** the dehumidifier/AC/heater/humidifier/circulation fans in it, each with its own thermostat */
  devices?: import('./hydro/room').RoomDevice[]
  /** litres the dehumidifier has emptied from the air in total */
  collectedL?: number
}

export interface Container {
  id: string
  name: string
  kind: 'soil' | 'hydro'
  /** hydro: 'bucket' holds its own solution, 'nft' is fed by a reservoir */
  hydro?: 'bucket' | 'nft'
  zone: number
  areaM2: number
  /** soil bucket, litres of water in the root zone (0 = bone dry) */
  waterL: number
  wiltL: number
  fcL: number
  satL: number
  /** standing water above field capacity drains slowly */
  /** solution volume (hydro bucket) or reservoir link (nft) */
  capacityL: number
  volumeL: number
  ec: number
  ph: number
  tempC: number
  doMgL: number
  /** what is dissolved in the water (hydro bucket). NFT channels read the tank that feeds them. */
  chem?: Chem
  /** NFT: the tank that feeds it (when plumbed) */
  supply?: string
  /** sim seconds since water last flowed into it (recirculating hydro) */
  sinceFlowS: number
  /** rain falls on it (open and outdoors) */
  rainFed: boolean
  /** summed kc x cover x plant area (m2) of the plants in it, for water use */
  demandArea: number
  /** bare-soil fraction share for evaporation */
  cover: number
  ppfd: number
  dliToday: number
  dliYesterday: number
  /** share of water stress seen by the plants, 0..1 (1 = fine) */
  stressW: number
  /** a virtual gardener waters it (no automatic supply) */
  handWatered: boolean
  /** a seed tray's humid dome is on: 88 % humidity under it, still air, and it overheats in strong light */
  dome?: boolean
  /** hours of light the plants got today / yesterday */
  lightH?: number
  lightHY?: number
  /** a pot/bed with no plant items of its own, or lone trees */
  virtual?: boolean
  plants: number[]
  /** lamp PPF landing on it this step, umol/s */
  lampPpf: number
  puddleL: number
}

export interface Tank {
  id: string
  name: string
  capacityL: number
  volumeL: number
  /** gets rain */
  catchM2: number
  areaM2: number
  ec: number
  ph: number
  tempC: number
  doMgL: number
  /** what is dissolved in the water (hydro systems); plain water tanks carry the tap profile */
  chem?: Chem
  zone: number
  low: boolean
  empty: boolean
  full: boolean
  hydro?: boolean
  puddleL: number
}

export interface PlantState {
  id: string
  /** the first plant item of this cohort (plants of one kind, planted together, in one bed share one state) */
  itemId: string
  /** every plant item in the cohort, and how many */
  items: string[]
  count: number
  plantId: string
  container: number
  name: string
  /** physiological age, days */
  devDays: number
  biomassG: number
  maxBiomassG: number
  /** fresh grams standing on one plant of this cohort; saturates at the catalogue yield */
  harvestG: number
  stage: string
  stress: { temp: number; water: number; light: number; ec: number; ph: number; root: number; nut: number }
  /** hydroponic crops: how well fed the tissue is per nutrient, 0 = starved, 1 = fine (lags the water by a day or two) */
  tissue?: Record<string, number>
  /** what a grower would see on the leaves and roots right now, worst first */
  signs?: Sign[]
  /** root rot severity from the water, 0..1 */
  rot?: number
  /** pests, moulds and disorders on this crop, 0..1 each (see hydro/problems.ts) */
  ail?: Record<string, number>
  /** until when (sim ms) a treatment keeps an ailment off, by ailment id; `traps` for sticky cards */
  shield?: Record<string, number>
  /** cuttings: days of rooting left under a humid dome, and how long the cutting has been too dry */
  rooting?: number
  dryS?: number
  /** the canopy is open (pruned) until this sim time, ms */
  openUntil?: number
  /** running vigour, 0..1: how well it has grown over its life (feeds harvest quality) */
  vig?: number
  health: number
  droughtS: number
  wilt: number
  dead: boolean
  /** problem state for event edges */
  wilting: boolean
  problem?: string
  harvestAnnounced: boolean
  /** days to harvest on the same scale as grow.ts */
  harvestDays: number
  spacingM2: number
  /** plant not yet in the ground (plantedAt in the future) */
  future: boolean
  /** UTC ms it goes in the ground */
  plantedMs: number
  /** crop multiplier from hands-on care (pruning, training) */
  careMul?: number
}

export interface Light {
  id: string
  name: string
  container?: number
  zone: number
  watts: number
  ppf: number
  /** area it lights, m2 */
  coverM2: number
  /** containers it lights */
  targets: number[]
}

/** How a sensor is hooked up (computed once from the wires) */
export interface SensorBind {
  item: string
  smartId: string
  catalogId: string
  /** channel name -> binding */
  ch: Record<string, { ok: boolean; board?: string; pin?: string; why?: string }>
  /** the sensor has power and ground */
  powered: boolean
  boardId?: string
  logical: boolean
  /** plain-English problems found while wiring up */
  issues: string[]
  burnt?: boolean
}

export interface ActuatorBind {
  item: string
  smartId: string
  catalogId: string
  kind: 'pump' | 'valve' | 'light' | 'fan' | 'airpump' | 'doser' | 'other'
  /** which board pin drives it (through a relay/MOSFET), or 'logical' for kit links */
  boardId?: string
  pin?: string
  /** the switching part in between */
  via?: string
  activeLow: boolean
  /** goes through a supply (psu item) */
  psu?: string
  /** always connected to power (no switch in the way) */
  alwaysOn: boolean
  /** powered at all (a supply is connected correctly) */
  powered: boolean
  loadAmps: number
  loadV: number
  /** 0..1 how much of its rated voltage it gets */
  voltRatio: number
  logical: boolean
  issues: string[]
}

export interface BoardBind {
  item: string
  smartId: string
  catalogId: string
  name: string
  logicV: number
  powered: boolean
  /** current GPIO outputs, 0..1 duty */
  pins: Record<string, number>
}

export interface Circuit {
  boards: Record<string, BoardBind>
  sensors: Record<string, SensorBind>
  actuators: Record<string, ActuatorBind>
  /** psu item -> { volts, amps } */
  psus: Record<string, { volts: number; amps: number }>
  /** relay-like parts and their coil state (duty) */
  switches: Record<string, { on: boolean; duty: number }>
  warnings: string[]
  wired: boolean
}

export type ActuatorKey = string

export interface RuleRun {
  /** seconds left on a timed run per action index */
  left: Record<number, number>
  /** next time (sim s) this rule can fire again */
  readyAt: number
  /** hold/band state */
  holding: boolean
  /** fired already (start triggers) */
  done: boolean
  /** every-N / time-of-day bookkeeping */
  lastSlot: number
}

export interface Controller {
  rules: Record<string, RuleRun>
  /** latched on/off from on/off actions: item -> level */
  latched: Record<string, number>
  /** how long an actuator has been continuously on, s (for the max-run safety) */
  onFor: Record<string, number>
  tripped: Record<string, boolean>
}

export interface RunSession {
  startT: number
  seconds: number
  litres: number
  /** soil moisture at the start, per container */
  before: Record<string, number>
  /** litres put into each container */
  gain: Record<string, number>
}

export interface World {
  seed: number
  garden: Garden
  names: Record<string, string>
  /** sim time, UTC ms */
  t: number
  startT: number
  steps: number
  lat: number
  lon: number
  timezone?: string
  offsetMin: number
  offsetCheckT: number
  wx: WeatherModel
  now: Wx
  nowUntil: number
  zones: Zone[]
  containers: Container[]
  cIndex: Record<string, number>
  tanks: Record<string, Tank>
  plants: PlantState[]
  /** plant item id -> index in `plants` */
  plantOf: Record<string, number>
  lights: Record<string, Light>
  /** fans, by item: which zone they ventilate and how much air they move at full speed */
  fans: Record<string, { id: string; zone: number; m3h: number }>
  circuit: Circuit
  ctrl: Controller
  rules: import('./rules').Rule[]
  /** actuator duty this step 0..1 (after power and safety), by item */
  duty: Record<string, number>
  /** manual overrides from poke() */
  manual: Record<string, { on?: boolean; level?: number }>
  /** sensor faults and last-known values (for 'stuck') */
  faults: Record<string, SensorFault>
  held: Record<string, number>
  /** latest readings the board sees (noise included) */
  readings: Record<string, { value: number; value2?: number; ok: boolean }>
  /** hydraulics: last solution, cached by the switch/level signature */
  sol?: Solution
  solKey?: string
  /** flows averaged over the last step, per pipe */
  flows: Record<string, number>
  /** pump/valve flow in the last step, L/min, per item */
  itemFlow: Record<string, number>
  /** plant update accumulator, seconds */
  plantAcc: number
  /** things that broke by themselves, power cuts, spells of weather, clogs and leaks (hydro/faults.ts) */
  faultState: FaultState
  /** fresh grams of roots standing in each body of solution (tank or bucket id), recomputed with the plants */
  rootG: Record<string, number>
  /** run sessions for the "pump ran 12 s" events */
  sessions: Record<string, RunSession>
  /** emulated boards (real code mode). Left out = the rule runner drives everything */
  emu?: import('./emu/hub').EmuHub
  /** serial output of emulated boards not yet sent in a snapshot */
  serialOut: { board: string; text: string }[]
  /** events ring buffer */
  events: SimEvent[]
  seq: number
  /** last time an event key fired (cooldowns) */
  seen: Record<string, number>
  totals: { mainsL: number; rainL: number; runoffL: number; pumpedL: number; energyWh: number }
  warnings: string[]
  options: SimOptions
  /** gardener bookkeeping: last day watered */
  gardenerDay: number
  /** tap item ids */
  taps: string[]
  /** tanks that feed taps etc */
  tapOpen: Record<string, boolean>
  /** pipe-end items that mark a container as automatically watered */
  autoWatered: Set<string>
  /** per-step scratch: container -> litres received */
  gained: Record<string, number>
  /** rain bookkeeping for the "it rained" events */
  rain: { on: boolean; mm: number; startVol: Record<string, number> }
  /** containers that are currently wilting (for event edges) */
  wiltFlag: Record<string, boolean>
  /** bucket id -> air pumps beside it */
  aerators: Record<string, string[]>
  /** amps drawn per supply in the last step */
  psuAmps: Record<string, number>
  /** a temporary weather override from poke('@weather') */
  /** fleece over the outdoor plants until this time (ms) */
  cover?: { until: number }
  /** next time to look ahead for frost (ms) */
  frostCheckT: number
  wxOverride?: { until: number; patch: Partial<import('./weather').Wx> }
  /** lights that are on (for on/off events) */
  lightOn: Record<string, boolean>
  /** item lookup */
  byId: Map<string, Item>
  /** item -> zone index */
  zoneOf: Record<string, number>
  /** parts that burnt out */
  burnt: Record<string, boolean>
  /** when a sensor fault started (sim ms) */
  faultAt: Record<string, number>
}

export interface SimOptions {
  /** a virtual gardener who waters/refills things that have no automatic supply */
  gardener: boolean
  /** hour of day (local) the gardener does the rounds */
  gardenerHour: number
  /** noise on sensor readings (1 = typical) */
  noise: number
  /** how often things break by themselves: 0 never, 1 a realistic pace, 3 a bad year */
  faultRate: number
  /** the water from the tap, see WATERS in hydro/products.ts */
  tapWater: string
}

export const DEFAULT_OPTIONS: SimOptions = { gardener: true, gardenerHour: 7, noise: 1, faultRate: 0, tapWater: 'tap' }
