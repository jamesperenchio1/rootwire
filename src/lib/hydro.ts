/**
 * Build a whole growing system from six numbers.
 *
 * One config covers every method in the catalog: how many sites, how long, how many rows, how far
 * apart, what pipe and tube, how much flow and how big the tank. The generators here are pure and
 * deterministic (no DOM, no randomness), so the same config always gives the same layout — the panel
 * preview, the parts list and the placed items all come from `hydroPlan`.
 *
 * Geometry is always derived, never typed in twice: the site count follows from the channel length
 * and the spacing, the pipe bore follows from the pipe size, the pump head from its flow. `hydroFit`
 * says what does not add up instead of quietly building nonsense.
 */
import { getMedium, getMethod, getPlant, plantsForMethod } from '@/catalog'
import { getHydroSystem, type HydroShape } from '@/catalog/hydroSystems'
import { getPipeType } from '@/catalog/pipes'
import { getSmart } from '@/catalog/smart'
import { getThing } from '@/catalog/things'
import { type Garden, type Item, type Pipe, uid } from '@/model/garden'
import { clampToPlot, sizeOf } from './layout'
import { connectPipe } from './pipes'

/** pipe sizes you can buy, outer mm (the bore used by the solver is a few mm smaller) */
export const PIPE_MM = [13, 16, 20, 25, 32, 40, 50, 90, 110]
/** distribution tube sizes, mm */
export const TUBE_MM = [4, 6, 8]

export interface HydroConfig {
  /** id from catalog/methods.ts */
  method: string
  /** plants, net pots, buckets — one per plant site */
  sites: number
  /** metres: channel / bed / tray length (tower height for a tower) */
  lengthM: number
  /** channels, beds, towers or tiers */
  rows: number
  /** metres between neighbouring sites */
  spacingM: number
  /** feed pipe, outer mm */
  pipeMm: number
  /** distribution tube, mm */
  tubeMm: number
  /** pump, litres per hour */
  flowLph: number
  /** reservoir / fish tank, litres */
  reservoirL: number
  /** medium id from catalog/media */
  medium: string
}

export interface PlanPart {
  name: string
  qty: number
  /** shown right after the number: 'm', 'L', or nothing for a count */
  unit?: 'm' | 'L'
  note?: string
}

export interface PlanItem {
  /** stable local key, so pipes and children can point at it before an id exists */
  key: string
  thing: string
  label?: string
  /** local metres, before the build is moved into the garden */
  x: number
  z: number
  rot: number
  y?: number
  w?: number
  d?: number
  h?: number
  /** another plan key */
  parent?: string
  plantId?: string
  params?: Record<string, string | number | boolean>
}

export interface PlanEnd {
  /** plan key of the item this end is on; bare point when absent */
  key?: string
  port?: string
  x: number
  z: number
  y: number
}

export interface PlanPipe {
  key: string
  /** id in catalog/pipes.ts */
  kind: string
  /** outer diameter, mm (params.pipeMm on the placed pipe is the bore) */
  diameterMm: number
  from: PlanEnd
  to: PlanEnd
  bends: { x: number; z: number; y: number }[]
  fittings: { kind: 'elbow' | 'tee' | 'valve' | 'dripper' | 'end-cap'; t: number }[]
}

export interface HydroPlan {
  config: HydroConfig
  method: string
  name: string
  shape: HydroShape
  sites: number
  items: PlanItem[]
  pipes: PlanPipe[]
  parts: PlanPart[]
  notes: string[]
  /** footprint of everything in the plan, metres */
  bounds: { w: number; d: number }
}

export interface HydroFit {
  /** sites the geometry actually gives you */
  sites: number
  minSites: number
  maxSites: number
  warnings: string[]
}

export interface HydroGeometry {
  rows: number
  /** requested sites, capped to what the rows can hold */
  sites: number
  minSites: number
  maxSites: number
  /** the busiest row */
  perRow: number
  maxPerRow: number
  lengthM: number
  spacingM: number
}

export interface HydroPlacement {
  ok: boolean
  reason?: string
  items: Item[]
  pipes: Pipe[]
  /** id of the new reservoir / fish tank, to select after placing */
  reservoirId?: string
  /** the plan origin that was used */
  at: { x: number; z: number }
  plan: HydroPlan
}

/* ------------------------------------------------------------------ little helpers */

const r3 = (v: number) => Math.round(v * 1000) / 1000
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const safeNum = (v: number, lo: number, hi: number, fallback: number) => (Number.isFinite(v) ? clamp(v, lo, hi) : fallback)

/** the bore of a nominal pipe, mm: 25 mm PVC carries ~22 mm of water, a 4 mm tube ~3.2 */
export function boreFor(nominalMm: number): number {
  if (nominalMm <= 4) return 3.2
  if (nominalMm <= 6) return 4.8
  if (nominalMm <= 8) return 6.4
  if (nominalMm <= 13) return 10.6
  if (nominalMm <= 16) return 13.6
  if (nominalMm <= 20) return 17.4
  if (nominalMm <= 25) return 22
  if (nominalMm <= 32) return 28
  if (nominalMm <= 40) return 36
  if (nominalMm <= 50) return 44
  if (nominalMm <= 90) return 82
  return 100
}

/** the catalogue pipe closest to a nominal size */
function pipeKind(mm: number): string {
  if (mm <= 16) return 'pvc-16'
  if (mm <= 20) return 'pvc-20'
  if (mm <= 25) return 'pvc-25'
  if (mm <= 32) return 'pvc-32'
  if (mm <= 40) return 'pvc-40'
  if (mm <= 50) return 'pvc-50'
  if (mm <= 90) return 'pvc-90'
  return 'pvc-110'
}

const tubeKind = () => 'micro-4'

/** a small submersible pushes more head the stronger it is; a 900 L/h pond pump is good for ~2.7 m */
export function headForFlow(flowLph: number): number {
  return r3(clamp(0.8 + Math.max(0, flowLph) / 500, 1, 14))
}

const plural = (word: string, n: number) => (n === 1 ? word : word.endsWith('tch') ? `${word}es` : `${word}s`)
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/* ------------------------------------------------------------------ defaults */

interface Build {
  /** container thing id per row (multi-site) or per site */
  thing: string
  label: string
  /** one container per site (pots, buckets, bags) instead of one per row */
  perSite: boolean
  /** container footprint for a multi-site row */
  dims?: (c: HydroConfig, g: HydroGeometry) => { w: number; d: number; h: number }
  /** base height (tiered racks, trays on a bench) */
  y?: (c: HydroConfig, row: number) => number
  /** a thing placed under every row (a bench) */
  platform?: { thing: string; label: string; d: number; h: number }
  /** tower pockets spiral around the column instead of running along it */
  spiral?: boolean
  pump: 'in-tank' | 'air' | 'none'
  feed: 'per-container' | 'none'
  /** feed each container with the thin tube instead of the main pipe (pots, buckets, bags) */
  tubeFeed?: boolean
  drain: boolean
  /** litres of medium per site */
  mediumPerSite: (c: HydroConfig, g: HydroGeometry, dims: { w: number; d: number; h: number }) => number
  /** litres of tank per site */
  reservoirLPerSite: number
  /** litres an hour a site wants */
  flowLphPerSite: number
  notes?: string[]
}

const volumeL = (d: { w: number; d: number; h: number }, fill = 0.75) => d.w * d.d * d.h * 1000 * fill

const BUILD: Record<HydroShape, Build> = {
  nft: {
    thing: 'nft-channel',
    label: 'NFT channel',
    perSite: false,
    dims: (_c, g) => ({ w: g.lengthM, d: 0.12, h: 0.9 }),
    pump: 'in-tank',
    feed: 'per-container',
    drain: true,
    mediumPerSite: () => 0.4,
    reservoirLPerSite: 2,
    flowLphPerSite: 3,
    notes: ['A thin film of water runs down each channel; the pump keeps it moving all day.'],
  },
  rack: {
    thing: 'nft-channel',
    label: 'Rack tier',
    perSite: false,
    dims: (_c, g) => ({ w: g.lengthM, d: 0.12, h: 0.12 }),
    y: (_c, row) => r3(0.3 + row * 0.42),
    pump: 'in-tank',
    feed: 'per-container',
    drain: true,
    mediumPerSite: () => 0.4,
    reservoirLPerSite: 1.5,
    flowLphPerSite: 2,
    notes: ['Each tier gets its own feed from the shared reservoir.'],
  },
  ebb: {
    thing: 'raised-bed-xl',
    label: 'Flood table',
    perSite: false,
    dims: (_c, g) => ({ w: g.lengthM, d: 0.6, h: 0.22 }),
    pump: 'in-tank',
    feed: 'per-container',
    drain: true,
    mediumPerSite: (_c, g, d) => volumeL(d, 0.7) / Math.max(1, g.perRow),
    reservoirLPerSite: 3,
    flowLphPerSite: 2,
    notes: ['The table floods on a timer, then drains back into the reservoir.'],
  },
  raft: {
    thing: 'raised-bed-xl',
    label: 'Raft pond',
    perSite: false,
    dims: (_c, g) => ({ w: g.lengthM, d: 1, h: 0.3 }),
    pump: 'in-tank',
    feed: 'per-container',
    drain: true,
    mediumPerSite: () => 0.4,
    reservoirLPerSite: 10,
    flowLphPerSite: 2,
    notes: ['Rafts float on the pond; the pump keeps the water moving and aerated.'],
  },
  aquaponic: {
    thing: 'raised-bed-xl',
    label: 'Media bed',
    perSite: false,
    dims: (_c, g) => ({ w: g.lengthM, d: 0.7, h: 0.35 }),
    pump: 'in-tank',
    feed: 'per-container',
    drain: true,
    mediumPerSite: (_c, g, d) => volumeL(d, 0.8) / Math.max(1, g.perRow),
    reservoirLPerSite: 15,
    flowLphPerSite: 2,
    notes: ['Fish water floods the beds and drains back; the gravel is the biofilter.', 'Add an air stone in the fish tank.'],
  },
  aeroponic: {
    thing: 'raised-bed-xl',
    label: 'Mist chamber',
    perSite: false,
    dims: (_c, g) => ({ w: g.lengthM, d: 0.55, h: 0.35 }),
    pump: 'in-tank',
    feed: 'per-container',
    drain: true,
    mediumPerSite: () => 0,
    reservoirLPerSite: 1,
    flowLphPerSite: 1.5,
    notes: ['Nozzles mist the chamber on a timer; roots hang in air and drain back to the tank.'],
  },
  fog: {
    thing: 'raised-bed-xl',
    label: 'Fog chamber',
    perSite: false,
    dims: (_c, g) => ({ w: g.lengthM, d: 0.55, h: 0.35 }),
    pump: 'none',
    feed: 'none',
    drain: false,
    mediumPerSite: () => 0,
    reservoirLPerSite: 1,
    flowLphPerSite: 0,
    notes: ['Ultrasonic discs fill the chamber with fog; there is no pump and no nozzle to block.'],
  },
  fodder: {
    thing: 'planter',
    label: 'Fodder tray',
    perSite: false,
    dims: (_c, g) => ({ w: g.lengthM, d: 0.28, h: 0.12 }),
    y: () => 0.9,
    platform: { thing: 'bench', label: 'Tray bench', d: 0.5, h: 0.85 },
    pump: 'in-tank',
    feed: 'per-container',
    drain: true,
    mediumPerSite: () => 0,
    reservoirLPerSite: 0.5,
    flowLphPerSite: 1,
    notes: ['Trays are sprayed or flooded on a timer; harvest in 7-10 days.'],
  },
  tower: {
    thing: 'tower',
    label: 'Grow tower',
    perSite: false,
    dims: (_c, g) => ({ w: 0.45, d: 0.45, h: g.lengthM }),
    spiral: true,
    pump: 'in-tank',
    feed: 'per-container',
    drain: false,
    mediumPerSite: () => 0.5,
    reservoirLPerSite: 1.5,
    flowLphPerSite: 1.2,
    notes: ['Water is pumped to the top and trickles down through the pockets.'],
  },
  dutch: {
    thing: 'bato-bucket',
    label: 'Dutch bucket',
    perSite: true,
    pump: 'in-tank',
    feed: 'per-container',
    tubeFeed: true,
    drain: false,
    mediumPerSite: () => 3,
    reservoirLPerSite: 4,
    flowLphPerSite: 2,
    notes: ['Each bucket gets its own drip; drain lines run back to the reservoir.'],
  },
  drip: {
    thing: 'grow-bag',
    label: 'Drip bag',
    perSite: true,
    pump: 'in-tank',
    feed: 'per-container',
    tubeFeed: true,
    drain: false,
    mediumPerSite: () => 3,
    reservoirLPerSite: 3,
    flowLphPerSite: 2,
    notes: ['A micro tube runs to every pot, each with its own dripper; the pump runs on a timer.'],
  },
  bed: {
    thing: 'raised-bed',
    label: 'Raised bed',
    perSite: false,
    dims: (_c, g) => ({ w: g.lengthM, d: 0.6, h: 0.3 }),
    pump: 'none',
    feed: 'none',
    drain: false,
    mediumPerSite: (_c, g, d) => volumeL(d, 0.85) / Math.max(1, g.perRow),
    reservoirLPerSite: 0,
    flowLphPerSite: 0,
  },
  row: {
    thing: 'row',
    label: 'In-ground row',
    perSite: false,
    dims: (_c, g) => ({ w: g.lengthM, d: 0.6, h: 0.05 }),
    pump: 'none',
    feed: 'none',
    drain: false,
    mediumPerSite: (_c, g, d) => volumeL({ ...d, h: 0.4 }, 1) / Math.max(1, g.perRow),
    reservoirLPerSite: 0,
    flowLphPerSite: 0,
  },
  pot: {
    thing: 'pot-l',
    label: 'Pot',
    perSite: true,
    pump: 'none',
    feed: 'none',
    drain: false,
    mediumPerSite: (_c, _g, d) => volumeL(d, 0.45),
    reservoirLPerSite: 0,
    flowLphPerSite: 0,
  },
  wick: {
    thing: 'pot-m',
    label: 'Wick pot',
    perSite: true,
    pump: 'none',
    feed: 'none',
    drain: false,
    mediumPerSite: (_c, _g, d) => volumeL(d, 0.45),
    reservoirLPerSite: 7,
    flowLphPerSite: 0,
    notes: ['Wicks pull water up from the shared reservoir; keep it topped up.'],
  },
  'wicking-bed': {
    thing: 'raised-bed',
    label: 'Wicking bed',
    perSite: false,
    dims: (_c, g) => ({ w: g.lengthM, d: 0.6, h: 0.35 }),
    pump: 'none',
    feed: 'none',
    drain: false,
    mediumPerSite: (_c, g, d) => volumeL(d, 0.75) / Math.max(1, g.perRow),
    reservoirLPerSite: 10,
    flowLphPerSite: 0,
    notes: ['A water reservoir sits under the soil; it wicks up and the surface stays dry.'],
  },
  bench: {
    thing: 'planter',
    label: 'Bench tray',
    perSite: false,
    dims: (_c, g) => ({ w: g.lengthM, d: 0.3, h: 0.28 }),
    y: () => 0.85,
    platform: { thing: 'bench', label: 'Bench', d: 0.5, h: 0.85 },
    pump: 'none',
    feed: 'none',
    drain: false,
    mediumPerSite: (_c, g, d) => volumeL(d, 0.8) / Math.max(1, g.perRow),
    reservoirLPerSite: 0,
    flowLphPerSite: 0,
  },
  kratky: {
    thing: 'dwc-bucket',
    label: 'Kratky jar',
    perSite: true,
    pump: 'none',
    feed: 'none',
    drain: false,
    mediumPerSite: () => 1,
    reservoirLPerSite: 4,
    flowLphPerSite: 0,
    notes: ['Fill each jar once, then leave it: the level falls and the roots follow it. No power.'],
  },
  dwc: {
    thing: 'dwc-bucket',
    label: 'DWC bucket',
    perSite: true,
    pump: 'air',
    feed: 'none',
    drain: false,
    mediumPerSite: () => 0.6,
    reservoirLPerSite: 0,
    flowLphPerSite: 0,
    notes: ['Each bucket is its own reservoir; one air stone per bucket keeps the roots breathing.'],
  },
  rdwc: {
    thing: 'dwc-bucket',
    label: 'RDWC site',
    perSite: true,
    pump: 'in-tank',
    feed: 'per-container',
    drain: false,
    mediumPerSite: () => 0.6,
    reservoirLPerSite: 6,
    flowLphPerSite: 4,
    notes: ['A circulation pump pushes water round every bucket; keep the control reservoir topped up.'],
  },
}

const SHAPE_DEFAULTS: Record<HydroShape, Partial<HydroConfig>> = {
  nft: { sites: 18, rows: 3, lengthM: 2, spacingM: 0.2, pipeMm: 25, tubeMm: 6, flowLph: 900, reservoirL: 100, medium: 'rockwool' },
  rack: { sites: 24, rows: 3, lengthM: 2, spacingM: 0.15, pipeMm: 25, tubeMm: 6, flowLph: 1200, reservoirL: 150, medium: 'rockwool' },
  ebb: { sites: 18, rows: 1, lengthM: 1.2, spacingM: 0.2, pipeMm: 20, tubeMm: 6, flowLph: 900, reservoirL: 100, medium: 'leca' },
  raft: { sites: 20, rows: 2, lengthM: 1.8, spacingM: 0.25, pipeMm: 25, tubeMm: 6, flowLph: 1200, reservoirL: 200, medium: 'rockwool' },
  aquaponic: { sites: 12, rows: 1, lengthM: 1.6, spacingM: 0.3, pipeMm: 25, tubeMm: 6, flowLph: 1500, reservoirL: 300, medium: 'leca' },
  aeroponic: { sites: 12, rows: 1, lengthM: 1.2, spacingM: 0.25, pipeMm: 20, tubeMm: 6, flowLph: 600, reservoirL: 60, medium: 'none' },
  fog: { sites: 12, rows: 1, lengthM: 1.2, spacingM: 0.25, pipeMm: 20, tubeMm: 6, flowLph: 0, reservoirL: 40, medium: 'none' },
  fodder: { sites: 24, rows: 4, lengthM: 0.6, spacingM: 0.06, pipeMm: 16, tubeMm: 4, flowLph: 300, reservoirL: 40, medium: 'none' },
  tower: { sites: 12, rows: 2, lengthM: 1.6, spacingM: 0.18, pipeMm: 16, tubeMm: 6, flowLph: 900, reservoirL: 70, medium: 'rockwool' },
  dwc: { sites: 4, rows: 2, lengthM: 1, spacingM: 0.4, pipeMm: 13, tubeMm: 6, flowLph: 0, reservoirL: 0, medium: 'leca' },
  rdwc: { sites: 6, rows: 2, lengthM: 1.6, spacingM: 0.4, pipeMm: 20, tubeMm: 6, flowLph: 900, reservoirL: 120, medium: 'leca' },
  kratky: { sites: 6, rows: 2, lengthM: 1, spacingM: 0.3, pipeMm: 13, tubeMm: 4, flowLph: 0, reservoirL: 24, medium: 'rockwool' },
  wick: { sites: 6, rows: 2, lengthM: 1, spacingM: 0.3, pipeMm: 13, tubeMm: 4, flowLph: 0, reservoirL: 40, medium: 'coco-coir' },
  dutch: { sites: 8, rows: 2, lengthM: 1.6, spacingM: 0.4, pipeMm: 20, tubeMm: 4, flowLph: 600, reservoirL: 120, medium: 'perlite' },
  drip: { sites: 8, rows: 2, lengthM: 1.6, spacingM: 0.4, pipeMm: 20, tubeMm: 4, flowLph: 600, reservoirL: 100, medium: 'coco-coir' },
  'wicking-bed': { sites: 12, rows: 1, lengthM: 1.8, spacingM: 0.3, pipeMm: 13, tubeMm: 4, flowLph: 0, reservoirL: 120, medium: 'garden-soil' },
  bench: { sites: 8, rows: 2, lengthM: 1.2, spacingM: 0.3, pipeMm: 13, tubeMm: 4, flowLph: 0, reservoirL: 0, medium: 'potting-mix' },
  pot: { sites: 4, rows: 2, lengthM: 1.2, spacingM: 0.5, pipeMm: 13, tubeMm: 4, flowLph: 0, reservoirL: 0, medium: 'potting-mix' },
  bed: { sites: 12, rows: 2, lengthM: 2, spacingM: 0.3, pipeMm: 13, tubeMm: 4, flowLph: 0, reservoirL: 0, medium: 'garden-soil' },
  row: { sites: 18, rows: 3, lengthM: 3, spacingM: 0.25, pipeMm: 13, tubeMm: 4, flowLph: 0, reservoirL: 0, medium: 'garden-soil' },
}

/** per-method tweaks that the shape defaults cannot know */
const METHOD_DEFAULTS: Record<string, Partial<HydroConfig>> = {
  'aquaponics-media': { reservoirL: 300, medium: 'leca' },
  'aquaponics-nft': { reservoirL: 300, medium: 'rockwool' },
  'aquaponics-raft': { reservoirL: 300, medium: 'rockwool' },
  'aeroponics-hpa': { flowLph: 1200, pipeMm: 20, tubeMm: 6, reservoirL: 80 },
  fogponics: { flowLph: 0, reservoirL: 40 },
  'deep-flow-raft': { sites: 24, rows: 2 },
  'vertical-tower': { sites: 12, rows: 2 },
}

const fallbackMethod = () => getHydroSystem('nft')?.method ?? 'nft'

/** sensible starting numbers for a method: 3 rows of 2 m NFT, a bucket per site for DWC, and so on */
export function hydroDefaults(methodId: string): HydroConfig {
  const sys = getHydroSystem(methodId) ?? getHydroSystem(fallbackMethod())
  const shape = sys?.kind ?? 'nft'
  const method = getMethod(methodId) ?? getMethod(sys?.method ?? '')
  const merged: HydroConfig = {
    method: method?.id ?? sys?.method ?? fallbackMethod(),
    sites: 6,
    lengthM: 1.6,
    rows: 2,
    spacingM: 0.3,
    pipeMm: 20,
    tubeMm: 6,
    flowLph: 600,
    reservoirL: 100,
    medium: method?.defaultMedium ?? 'rockwool',
    ...SHAPE_DEFAULTS[shape],
    ...METHOD_DEFAULTS[methodId],
    ...(method ? { medium: method.defaultMedium } : {}),
  }
  // a method that says it is passive should not start with a pump
  if (method && !method.needsPump) merged.flowLph = 0
  if (method && !method.needsReservoir) merged.reservoirL = 0
  return merged
}

/* ------------------------------------------------------------------ geometry */

export function hydroGeometry(config: HydroConfig): HydroGeometry {
  const lengthM = r3(safeNum(config.lengthM, 0.2, 30, 2))
  const spacingM = r3(safeNum(config.spacingM, 0.04, 3, 0.3))
  const rows = Math.round(safeNum(config.rows, 1, 12, 2))
  const wanted = Math.round(safeNum(config.sites, 1, 400, 6))
  const span = Math.max(0.1, lengthM - 0.24)
  const maxPerRow = Math.max(1, 1 + Math.floor(span / spacingM + 1e-6))
  const maxSites = maxPerRow * rows
  const sites = Math.min(wanted, maxSites)
  const base = Math.floor(sites / rows)
  const extra = sites - base * rows
  return { rows, sites, minSites: rows, maxSites, perRow: base + (extra > 0 ? 1 : 0), maxPerRow, lengthM, spacingM }
}

/** sites in a given row: the remainder is spread over the first rows, so 7 sites over 2 rows is 4 + 3 */
const sitesInRow = (g: HydroGeometry, row: number) => Math.floor(g.sites / g.rows) + (row < g.sites % g.rows ? 1 : 0)

/* ------------------------------------------------------------------ the plan */

/** place sites evenly along a container; the first and last sit a hand's width in from the ends */
function alongPositions(width: number, n: number): number[] {
  if (n <= 1) return [0]
  const usable = Math.max(0.05, width - 0.24)
  return Array.from({ length: n }, (_, i) => r3(-usable / 2 + (i * usable) / (n - 1)))
}

/** pockets spiral round a tower column */
function spiralPositions(width: number, n: number): { x: number; z: number; rot: number }[] {
  const radius = Math.max(0.08, width * 0.3)
  const golden = 2.399963
  return Array.from({ length: n }, (_, i) => {
    const a = i * golden
    return { x: r3(Math.cos(a) * radius), z: r3(Math.sin(a) * radius), rot: r3(a) }
  })
}

/** footprint and height of one per-site container */
function siteDims(c: HydroConfig, thing: string): { w: number; d: number; h: number } {
  const t = getThing(thing)
  const base = t?.size ?? { w: 0.4, d: 0.4, h: 0.35 }
  const w = r3(Math.max(0.1, Math.min(c.spacingM - 0.06, base.w)))
  return { w, d: r3(t?.round ? w : Math.min(base.d, w + 0.1)), h: base.h }
}

/** a tank big enough for `litres`, keeping the catalogue shape (60 L = 0.5 × 0.35 × 0.4 m) */
function tankDims(litres: number): { w: number; d: number; h: number } {
  const s = clamp(Math.cbrt(Math.max(20, litres) / 60), 0.6, 3)
  return { w: r3(0.5 * s), d: r3(0.35 * s), h: r3(0.4 * s) }
}

const plantName = (id: string) => getPlant(id)?.common ?? 'Plant'

export function hydroPlan(config: HydroConfig): HydroPlan {
  const cfg: HydroConfig = { ...config }
  const sys = getHydroSystem(cfg.method)
  if (!sys) throw new Error(`No build for growing method "${cfg.method}"`)
  const build = BUILD[sys.kind]
  const geom = hydroGeometry(cfg)
  const method = getMethod(cfg.method)
  const plantId = plantsForMethod(cfg.method)[0]?.id ?? 'lettuce-butterhead'
  const items: PlanItem[] = []
  const pipes: PlanPipe[] = []

  const rowDims = build.dims?.(cfg, geom) ?? siteDims(cfg, build.thing)
  const potDims = build.perSite ? siteDims(cfg, build.thing) : rowDims
  const rowGap = r3(Math.max(rowDims.d + 0.16, Math.min(0.9, cfg.spacingM + 0.1)))
  const potPitch = r3(Math.max(potDims.w + 0.08, Math.min(cfg.spacingM, rowDims.w)))
  /** how far the growing part reaches sideways (for the tank) */
  const spanX = build.perSite ? ((geom.perRow - 1) / 2) * potPitch + potDims.w / 2 : rowDims.w / 2
  const containers: string[] = []

  for (let row = 0; row < geom.rows; row++) {
    const z = r3((row - (geom.rows - 1) / 2) * rowGap)
    const n = sitesInRow(geom, row)
    let parentKey: string | undefined
    let y = build.y?.(cfg, row) ?? 0
    if (build.platform) {
      const benchKey = `b${row}`
      items.push({
        key: benchKey,
        thing: build.platform.thing,
        label: `${build.platform.label} ${row + 1}`,
        x: 0,
        z,
        rot: 0,
        w: r3(rowDims.w + 0.2),
        d: build.platform.d,
        h: build.platform.h,
      })
      parentKey = benchKey
      y = build.platform.h
    }
    if (!build.perSite) {
      const key = `c${row}`
      const label = `${build.label} ${row + 1}`
      items.push({
        key,
        thing: build.thing,
        label,
        x: 0,
        z,
        rot: 0,
        y,
        w: rowDims.w,
        d: rowDims.d,
        h: rowDims.h,
        parent: parentKey,
        params: { method: cfg.method, rows: 1 },
      })
      containers.push(key)
      const spots = build.spiral
        ? spiralPositions(rowDims.w, n)
        : alongPositions(rowDims.w, n).map((x) => ({ x, z: 0, rot: 0 }))
      spots.forEach((s, i) => {
        items.push({
          key: `${key}p${i}`,
          thing: 'plant',
          plantId,
          label: plantName(plantId),
          parent: key,
          x: s.x,
          z: s.z,
          rot: s.rot,
        })
      })
    } else {
      for (let j = 0; j < n; j++) {
        const x = r3((j - (n - 1) / 2) * potPitch)
        const key = `s${row}_${j}`
        items.push({
          key,
          thing: build.thing,
          label: `${build.label} ${row + 1}.${j + 1}`,
          x,
          z,
          rot: 0,
          y,
          w: potDims.w,
          d: potDims.d,
          h: potDims.h,
          parent: parentKey,
          params: { method: cfg.method },
        })
        containers.push(key)
        items.push({ key: `${key}p`, thing: 'plant', plantId, label: plantName(plantId), parent: key, x: 0, z: 0, rot: 0 })
      }
    }
  }

  // ---- the tank, and the pump in it
  let tankKey: string | undefined
  if (sys.tank !== 'none') {
    const dims = tankDims(cfg.reservoirL)
    tankKey = 'tank'
    items.push({
      key: tankKey,
      thing: 'tank',
      label: sys.tank === 'fish-tank' ? 'Fish tank' : 'Reservoir',
      x: r3(-spanX - 0.3 - dims.w / 2),
      z: 0,
      rot: 0,
      w: dims.w,
      d: dims.d,
      h: dims.h,
      params: { capacityL: cfg.reservoirL, method: cfg.method },
    })
  }
  let pumpKey: string | undefined
  if (build.pump === 'in-tank' && tankKey) {
    pumpKey = 'pump'
    items.push({
      key: pumpKey,
      thing: 'pump-submersible',
      label: 'Pump',
      parent: tankKey,
      x: 0,
      z: 0,
      rot: 0,
      y: 0.02,
      params: { maxFlowLph: cfg.flowLph, maxHeadM: headForFlow(cfg.flowLph) },
    })
  } else if (build.pump === 'air') {
    const first = items.find((i) => containers.includes(i.key))
    const size = getSmart('pump-air')?.size ?? { w: 0.07, d: 0.05, h: 0.045 }
    pumpKey = 'air'
    items.push({
      key: pumpKey,
      thing: 'pump-air',
      label: 'Air pump',
      // beside the first bucket on its outer side (never between it and its neighbour), clear of the row
      x: r3(first?.x ?? 0),
      z: r3((first?.z ?? 0) - (first?.d ?? 0.3) / 2 - size.d / 2 - 0.08),
      rot: 0,
    })
  }

  // ---- pipes: a feed to every container and, when it recirculates, a drain back
  const pipeEnd = (key: string, port: string, x: number, z: number, y: number): PlanEnd => ({ key, port, x: r3(x), z: r3(z), y: r3(y) })
  const tankItem = items.find((i) => i.key === tankKey)
  const tankOut = tankItem
    ? pipeEnd(tankItem.key, 'out', tankItem.x + (tankItem.w ?? 0.5) / 2, tankItem.z, 0.06)
    : undefined
  const tankIn = tankItem ? pipeEnd(tankItem.key, 'in', tankItem.x, tankItem.z, tankItem.h ?? 0.4) : undefined
  const feedPort = (c: PlanItem): PlanEnd => {
    const w = c.w ?? 0.3
    const d = c.d ?? 0.3
    if (build.thing === 'nft-channel' || build.thing === 'raised-bed-xl' || build.thing === 'raised-bed' || build.thing === 'row' || build.thing === 'planter') {
      return pipeEnd(c.key, 'in', c.x - (w - 0.1) / 2, c.z - (d - 0.1) / 2, (c.y ?? 0) + (c.h ?? 0.2))
    }
    if (getThing(build.thing)?.round) return pipeEnd(c.key, 'in', c.x - w * 0.3, c.z, (c.y ?? 0) + (c.h ?? 0.3) * 0.92)
    return pipeEnd(c.key, 'in', c.x, c.z, (c.y ?? 0) + (c.h ?? 0.3))
  }
  const drainPort = (c: PlanItem): PlanEnd => {
    const w = c.w ?? 0.3
    const d = c.d ?? 0.3
    if (getThing(build.thing)?.round) return pipeEnd(c.key, 'far', c.x + w * 0.3, c.z, (c.y ?? 0) + (c.h ?? 0.3) * 0.92)
    return pipeEnd(c.key, 'far', c.x + (w - 0.1) / 2, c.z + (d - 0.1) / 2, (c.y ?? 0) + (c.h ?? 0.2))
  }
  const route = (from: PlanEnd, to: PlanEnd): { x: number; z: number; y: number }[] => {
    const pts: { x: number; z: number; y: number }[] = []
    if (Math.abs(from.x - to.x) > 0.01) pts.push({ x: to.x, z: from.z, y: 0 })
    if (Math.abs(from.z - to.z) > 0.01) pts.push({ x: to.x, z: to.z, y: 0 })
    return pts
  }
  let n = 0
  const addPipe = (kind: string, diameterMm: number, from: PlanEnd, to: PlanEnd, fittings: PlanPipe['fittings'] = []) => {
    pipes.push({ key: `p${n++}`, kind, diameterMm, from, to, bends: route(from, to), fittings })
  }

  const mainKind = pipeKind(cfg.pipeMm)
  const containerItems = items.filter((i) => containers.includes(i.key))

  if (build.feed !== 'none' && pumpKey) {
    const pumpItem = items.find((i) => i.key === pumpKey)
    const out = (x: number, z: number, y: number): PlanEnd => ({ key: pumpKey, port: 'out', x: r3(x), z: r3(z), y: r3(y) })
    const pumpOutY = (pumpItem?.y ?? 0) + 0.05
    if (tankOut) {
      for (const c of containerItems) {
        const feedKind = build.tubeFeed ? tubeKind() : mainKind
        const feedMm = build.tubeFeed ? cfg.tubeMm : cfg.pipeMm
        addPipe(feedKind, feedMm, { ...tankOut, key: pumpKey, port: 'out', y: pumpOutY }, feedPort(c), [{ kind: 'elbow', t: 0.5 }])
        if (build.drain) addPipe(mainKind, cfg.pipeMm, drainPort(c), tankIn ?? tankOut, [{ kind: 'elbow', t: 0.5 }])
      }
    }
  }

  // medium, parts and notes
  const medium = getMedium(cfg.medium)
  const mediumL = Math.round(geom.sites * build.mediumPerSite(cfg, geom, potDims))
  const containerCount = containerItems.length
  const pipeMetres = new Map<string, { mm: number; metres: number }>()
  for (const p of pipes) {
    const prev = pipeMetres.get(p.kind)
    pipeMetres.set(p.kind, { mm: p.diameterMm, metres: r3((prev?.metres ?? 0) + polyLen(p)) })
  }
  const parts: PlanPart[] = []
  if (containerCount) {
    const size = build.perSite ? `${potDims.w.toFixed(2)} m ${plural(sys.site, containerCount)}` : `${geom.lengthM} m`
    parts.push({ name: build.label, qty: containerCount, note: size })
  }
  if (sys.tank !== 'none') parts.push({ name: sys.tank === 'fish-tank' ? 'Fish tank' : 'Reservoir', qty: Math.round(cfg.reservoirL), unit: 'L' })
  if (build.pump === 'in-tank') parts.push({ name: 'Pump', qty: 1, note: `${Math.round(cfg.flowLph)} L/h · ${headForFlow(cfg.flowLph)} m head` })
  if (build.pump === 'air') parts.push({ name: 'Air pump + stones', qty: 1, note: `${geom.sites} ${plural('stone', geom.sites)}` })
  parts.push({ name: cap(plural(sys.site, geom.sites)), qty: geom.sites })
  parts.push({ name: 'Plants', qty: geom.sites })
  if (mediumL > 0 && medium) parts.push({ name: medium.name, qty: mediumL, unit: 'L' })
  for (const [kind, { metres }] of [...pipeMetres].sort((a, b) => b[1].mm - a[1].mm))
    parts.push({ name: getPipeType(kind)?.name ?? `${kind} pipe`, qty: Math.round(metres * 10) / 10, unit: 'm' })
  const elbows = pipes.reduce((s, p) => s + p.bends.length, 0)
  if (elbows) parts.push({ name: 'Elbows', qty: elbows })
  const caps = pipes.reduce((s, p) => s + p.fittings.filter((f) => f.kind === 'end-cap').length, 0)
  if (caps) parts.push({ name: 'End caps', qty: caps })
  if (build.pump === 'in-tank') parts.push({ name: 'Timer / controller', qty: 1, note: method?.pump ? `${method.pump.mode} · ${method.pump.onMin} min on` : 'runs continuously' })

  const notes = [...(build.notes ?? [])]
  if (method) notes.push(`${method.name}: ${method.summary}`)
  if (sys.tank === 'fish-tank') notes.push('Cycle the fish tank before planting: ammonia has to become nitrate first.')

  // ---- centre the whole build on the origin
  let minX = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let minZ = Number.POSITIVE_INFINITY
  let maxZ = Number.NEGATIVE_INFINITY
  for (const it of items) {
    if (it.parent) continue
    const w = it.w ?? 0.3
    const d = it.d ?? 0.3
    minX = Math.min(minX, it.x - w / 2)
    maxX = Math.max(maxX, it.x + w / 2)
    minZ = Math.min(minZ, it.z - d / 2)
    maxZ = Math.max(maxZ, it.z + d / 2)
  }
  // pipe runs reach past the beds, so they count towards the footprint too
  for (const p of pipes) {
    for (const q of [{ x: p.from.x, z: p.from.z }, ...p.bends, { x: p.to.x, z: p.to.z }]) {
      minX = Math.min(minX, q.x)
      maxX = Math.max(maxX, q.x)
      minZ = Math.min(minZ, q.z)
      maxZ = Math.max(maxZ, q.z)
    }
  }
  if (!items.length) {
    minX = 0
    maxX = 0
    minZ = 0
    maxZ = 0
  }
  const dx = r3(-(minX + maxX) / 2)
  const dz = r3(-(minZ + maxZ) / 2)
  if (dx || dz) {
    for (const it of items) {
      if (it.parent) continue
      it.x = r3(it.x + dx)
      it.z = r3(it.z + dz)
    }
    for (const p of pipes) {
      for (const e of [p.from, p.to]) {
        e.x = r3(e.x + dx)
        e.z = r3(e.z + dz)
      }
      for (const b of p.bends) {
        b.x = r3(b.x + dx)
        b.z = r3(b.z + dz)
      }
    }
  }

  return {
    config: cfg,
    method: cfg.method,
    name: method?.name ?? sys.name,
    shape: sys.kind,
    sites: geom.sites,
    items,
    pipes,
    parts,
    notes,
    bounds: { w: r3(maxX - minX), d: r3(maxZ - minZ) },
  }
}

function polyLen(p: PlanPipe): number {
  const pts = [{ x: p.from.x, z: p.from.z }, ...p.bends.map((b) => ({ x: b.x, z: b.z })), { x: p.to.x, z: p.to.z }]
  let len = 0
  for (let i = 1; i < pts.length; i++) len += Math.hypot((pts[i] as { x: number }).x - (pts[i - 1] as { x: number }).x, (pts[i] as { z: number }).z - (pts[i - 1] as { z: number }).z)
  return len
}

/* ------------------------------------------------------------------ fit */

/** What is wrong with this config, in plain words. Never silently builds the impossible. */
export function hydroFit(config: HydroConfig): HydroFit {
  const sys = getHydroSystem(config.method)
  if (!sys) throw new Error(`No build for growing method "${config.method}"`)
  const build = BUILD[sys.kind]
  const geom = hydroGeometry(config)
  const warnings: string[] = []
  const asked = Math.round(safeNum(config.sites, 1, 400, geom.sites))

  if (geom.sites < asked)
    warnings.push(
      `Only ${geom.sites} of ${asked} sites fit: ${geom.rows} row${geom.rows === 1 ? '' : 's'} × ${geom.maxPerRow} at ${geom.spacingM} m apart in ${geom.lengthM} m.`,
    )
  if (geom.spacingM >= geom.lengthM)
    warnings.push(`Sites are ${geom.spacingM} m apart but the run is only ${geom.lengthM} m long, so each row gets one.`)
  if (config.tubeMm > config.pipeMm)
    warnings.push(`A ${config.tubeMm} mm tube is wider than the ${config.pipeMm} mm feed pipe, so the feed becomes the bottleneck.`)
  if (build.feed !== 'none' && config.flowLph > 0) {
    // a feed run wants to stay under ~1.5 m/s; past that the friction eats the pump
    const area = Math.PI * (boreFor(config.pipeMm) / 1000) ** 2 / 4
    const velocity = config.flowLph / 3.6e6 / area
    if (velocity > 1.5)
      warnings.push(`Water will race through the ${config.pipeMm} mm feed at ${velocity.toFixed(1)} m/s: a wider pipe loses less head.`)
  }  if (build.pump !== 'none' && build.feed !== 'none' && build.flowLphPerSite > 0) {
    const need = Math.round(geom.sites * build.flowLphPerSite)
    if (config.flowLph <= 0) warnings.push('This build needs a pump: set a flow rate above zero.')
    else if (config.flowLph < need)
      warnings.push(`A ${Math.round(config.flowLph)} L/h pump is thin for ${geom.sites} sites: about ${need} L/h keeps the far ends fed.`)
  }
  if (sys.tank !== 'none' && build.reservoirLPerSite > 0) {
    const need = Math.round(geom.sites * build.reservoirLPerSite)
    if (config.reservoirL < need)
      warnings.push(
        `The ${sys.tank === 'fish-tank' ? 'fish tank' : 'reservoir'} holds ${Math.round(config.reservoirL)} L; ${geom.sites} sites want about ${need} L.`,
      )
  }
  if (sys.kind === 'tower' && geom.lengthM > 2)
    warnings.push(`A ${geom.lengthM} m tower is above head height: you will need a step or ladder to plant the top pockets.`)
  if (geom.rows > 6) warnings.push(`${geom.rows} rows is a long walk round; check you can reach the middle one.`)
  if (asked > 200) warnings.push(`${asked} sites is a commercial-sized build: the pump sizing and the parts list both get serious.`)
  if (sys.kind === 'aquaponic' || sys.tank === 'fish-tank')
    warnings.push('Fish first, plants second: a new tank needs a few weeks to cycle before it can carry plants.')
  return { sites: geom.sites, minSites: geom.minSites, maxSites: geom.maxSites, warnings }
}

/* ------------------------------------------------------------------ into the garden */

/** does the plan fit here? returns the reason it does not */
function fitProblem(garden: Garden, plan: HydroPlan, at: { x: number; z: number }): string | undefined {
  if (Math.abs(at.x) + plan.bounds.w / 2 > garden.size.w / 2 + 1e-6 || Math.abs(at.z) + plan.bounds.d / 2 > garden.size.d / 2 + 1e-6)
    return `${plan.name} needs ${plan.bounds.w.toFixed(1)} × ${plan.bounds.d.toFixed(1)} m and this spot puts it outside the plot. Try fewer rows or a shorter run.`
  for (const pi of plan.items) {
    if (pi.parent) continue
    const w = pi.w ?? 0.3
    const d = pi.d ?? 0.3
    const x = at.x + pi.x
    const z = at.z + pi.z
    if (Math.abs(x) + w / 2 > garden.size.w / 2 + 1e-6 || Math.abs(z) + d / 2 > garden.size.d / 2 + 1e-6)
      return `${plan.name} needs ${plan.bounds.w.toFixed(1)} × ${plan.bounds.d.toFixed(1)} m and this spot puts it outside the plot. Try fewer rows or a shorter run.`
    const hit = overlappingItem(garden, pi.thing, x, z, w, d)
    if (hit) return `No room here: the ${pi.label?.toLowerCase() ?? 'build'} would sit on the ${hit.label?.toLowerCase() ?? hit.thing.replace(/-/g, ' ')}.`
  }
  return undefined
}

/** the top-level item a new footprint would overlap (plants and pass-throughs ignored) */
function overlappingItem(garden: Garden, thing: string, x: number, z: number, w: number, d: number): Item | undefined {
  const EPS = 0.01
  if (thing === 'plant') return undefined
  return garden.items.find((i) => {
    if (i.parent) return false
    const sz = sizeOf(i)
    const halfW = sz.w / 2
    const halfD = sz.d / 2
    return x - w / 2 < i.x + halfW - EPS && x + w / 2 > i.x - halfW + EPS && z - d / 2 < i.z + halfD - EPS && z + d / 2 > i.z - halfD + EPS
  })
}

/** why a hydro build cannot be centred here (plain words), or undefined when it fits */
export function hydroFitProblem(garden: Garden, config: HydroConfig, at: { x: number; z: number }): string | undefined {
  return fitProblem(garden, hydroPlan(config), at)
}

/** map a plan into real items and pipes, ready to push inside `edit()`; nothing is mutated */
export function hydroGardenItems(garden: Garden, config: HydroConfig, at: { x: number; z: number }): HydroPlacement {
  const plan = hydroPlan(config)
  const problem = fitProblem(garden, plan, at)
  if (problem) return { ok: false, reason: problem, items: [], pipes: [], at, plan }

  const ids = new Map<string, string>()
  for (const pi of plan.items) ids.set(pi.key, uid(pi.thing === 'plant' ? 'p' : 't'))
  const now = new Date().toISOString()
  const items: Item[] = []
  const temp: Garden = { ...garden, items: [...garden.items], pipes: [...garden.pipes] }
  for (const pi of plan.items) {
    const id = ids.get(pi.key) as string
    const it: Item = { id, thing: pi.thing, x: r3(at.x + pi.x), z: r3(at.z + pi.z), rot: pi.rot }
    if (pi.w !== undefined) it.w = pi.w
    if (pi.d !== undefined) it.d = pi.d
    if (pi.h !== undefined) it.h = pi.h
    if (pi.y !== undefined) it.y = pi.y
    if (pi.label !== undefined) it.label = pi.label
    if (pi.params !== undefined) it.params = { ...pi.params }
    const parent = pi.parent ? ids.get(pi.parent) : undefined
    if (parent) it.parent = parent
    if (pi.plantId) {
      it.plantId = pi.plantId
      it.plantedAt = now
    }
    if (!it.parent) clampToPlot(temp, it)
    temp.items.push(it)
    items.push(it)
  }

  const pipes: Pipe[] = []
  for (const pp of plan.pipes) {
    const from = pp.from.key ? { item: ids.get(pp.from.key) as string, port: pp.from.port, x: at.x + pp.from.x, z: at.z + pp.from.z, y: pp.from.y } : { x: at.x + pp.from.x, z: at.z + pp.from.z, y: pp.from.y }
    const to = pp.to.key ? { item: ids.get(pp.to.key) as string, port: pp.to.port, x: at.x + pp.to.x, z: at.z + pp.to.z, y: pp.to.y } : { x: at.x + pp.to.x, z: at.z + pp.to.z, y: pp.to.y }
    const pipe = connectPipe(temp, from, to, pp.kind)
    pipe.params = { pipeMm: boreFor(pp.diameterMm) }
    pipes.push(pipe)
  }

  const tankKey = plan.items.find((i) => i.key === 'tank')?.key
  return { ok: true, items, pipes, reservoirId: tankKey ? ids.get(tankKey) : undefined, at, plan }
}

/** a free origin for this build, scanning the plot in 40 cm steps from the centre out */
export function hydroSpot(garden: Garden, config: HydroConfig): { x: number; z: number } | undefined {
  const plan = hydroPlan(config)
  if (plan.bounds.w > garden.size.w || plan.bounds.d > garden.size.d) return undefined
  const step = 0.4
  const hx = garden.size.w / 2 - plan.bounds.w / 2
  const hz = garden.size.d / 2 - plan.bounds.d / 2
  const xs: number[] = [0]
  const zs: number[] = [0]
  for (let v = step; v <= hx + 1e-6; v += step) xs.push(v, -v)
  for (let v = step; v <= hz + 1e-6; v += step) zs.push(v, -v)
  const candidates: { x: number; z: number; r: number }[] = []
  for (const x of xs) for (const z of zs) candidates.push({ x: r3(x), z: r3(z), r: Math.hypot(x, z) })
  candidates.sort((a, b) => a.r - b.r || a.z - b.z || a.x - b.x)
  for (const c of candidates) if (!fitProblem(garden, plan, c)) return { x: c.x, z: c.z }
  return undefined
}

// dev and test helper (like window.__garden): `__hydro.build(garden, 'nft')` returns what the Hydro panel would place
if (typeof window !== 'undefined') {
  Object.assign(window, {
    __hydro: {
      build(garden: Garden, method: string, at?: { x: number; z: number }) {
        const config = hydroDefaults(method)
        const spot = at ?? hydroSpot(garden, config) ?? { x: 0, z: 0 }
        return hydroGardenItems(garden, config, spot)
      },
    },
  })
}
