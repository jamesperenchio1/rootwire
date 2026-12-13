/**
 * Drip irrigation for one soil bed: how the tube is actually laid, what it draws, and what it saves.
 *
 * A bed's watering is a *system*, not a number. One config says which tube, how many lines across it,
 * how far apart the lines and the emitters are, what the mulch is, how deep the soil is, what mix it is
 * and where the water should go (even, at the edges or down the middle). Everything else is derived:
 * the line geometry, the emitter count, the metres of tube, litres an hour, how much of the surface
 * actually gets wet, the daily litres and the minutes the pump has to run.
 *
 * Pure and deterministic (no DOM, no randomness), so the panel preview, the parts summary, the
 * hydraulics solver and the watering plan all read the same numbers.
 *
 * The settings live in `item.params` under `irr/…` (see `IRR`), so a bed's system travels with the
 * garden and needs no schema change. `readIrrigation` returns `undefined` when a bed has none, which
 * is how `hydraulics.ts` and `schedule.ts` know to fall back to the catalogue figures.
 *
 * The daily-litre figure mirrors `waterPlan` in `schedule.ts` on purpose: ET0 × Kc × the used area,
 * times a pot factor, times the mulch and soil-depth factors below. `waterPlan` passes its own Kc and
 * shade cover in, so a configured bed's number and the calendar's number are the same number rather
 * than two opinions.
 */
import { getPipeType, type PipeType } from '@/catalog/pipes'
import { getSmart } from '@/catalog/smart'
import { getThing } from '@/catalog/things'
import { type Garden, type Item } from '@/model/garden'
import { sizeOf } from './layout'

export type Mulch = 'none' | 'straw' | 'compost' | 'plastic'
export type Wetting = 'even' | 'edge' | 'centre'

/** A bed's drip system. All lengths in metres, water in litres. */
export interface IrrigationConfig {
  /** id in catalog/pipes.ts (a drip or soaker type) */
  tubeId: string
  /** nominal tube size, mm */
  tubeMm: number
  /** how many lines run along the bed */
  lines: number
  /** metres between neighbouring lines */
  spacingM: number
  /** litres an hour of one emitter */
  emitterLph: number
  /** metres between neighbouring emitters along a line */
  emitterSpacingM: number
  mulch: Mulch
  /** soil depth, cm */
  depthCm: number
  /** id from SOILS (the garden's own soil names) */
  soilMix: string
  wetting: Wetting
}

/** where the settings live in `item.params`. One place, so a saved garden can always be read back. */
export const IRR = {
  tube: 'irr/tube',
  tubeMm: 'irr/tubeMm',
  lines: 'irr/lines',
  spacing: 'irr/spacing',
  lph: 'irr/lph',
  emit: 'irr/emit',
  mulch: 'irr/mulch',
  depth: 'irr/depthCm',
  soil: 'irr/soil',
  wetting: 'irr/wetting',
} as const

export const MULCHES: { id: Mulch; name: string; factor: number; hint: string }[] = [
  { id: 'none', name: 'Bare soil', factor: 1, hint: 'No cover. The surface dries fastest.' },
  { id: 'straw', name: 'Straw', factor: 0.75, hint: 'Loose straw: cheap, airy, keeps the surface damp.' },
  { id: 'compost', name: 'Compost', factor: 0.85, hint: 'A compost mulch feeds the soil as it holds water.' },
  { id: 'plastic', name: 'Plastic', factor: 0.65, hint: 'Woven plastic sheet: the least evaporation, but rain cannot get in.' },
]

export const SOILS: { id: string; name: string }[] = [
  { id: 'sandy', name: 'Sandy' },
  { id: 'loam', name: 'Loam' },
  { id: 'clay', name: 'Clay' },
  { id: 'potting-mix', name: 'Potting mix' },
]

export const WETTINGS: { id: Wetting; name: string; hint: string }[] = [
  { id: 'even', name: 'Even', hint: 'Lines spread across the whole bed.' },
  { id: 'edge', name: 'Edges', hint: 'Lines pushed to the two long edges: good for a row of plants down each side.' },
  { id: 'centre', name: 'Centre', hint: 'Lines kept together down the middle: good for one row of big plants.' },
]

/** nominal tube sizes you can buy, mm */
export const TUBE_MM = [4, 6, 8, 13, 16]

/** the tube types a bed's system can be built from */
export const TUBE_IDS = ['micro-4', 'drip-16', 'soaker']

/** a mild, ordinary growing day: the same reference the starter kits use */
export const REFERENCE_ET0_MM = 4.5
/** crop coefficient assumed when nobody told us what is planted (a generic vegetable bed) */
export const REFERENCE_KC = 0.8
/** share of the bed that is planted when nobody told us (bare soil between rows still evaporates) */
export const REFERENCE_COVER = 0.6

/* ------------------------------------------------------------------ little helpers */

const r2 = (v: number) => Math.round(v * 100) / 100
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const round3 = (v: number) => Math.round(v * 1000) / 1000
const finite = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : fallback)

/** how far in from each end a line stops, metres */
const END_INSET = 0.06
/** how far in from each side the outer line can sit, metres */
const SIDE_INSET = 0.06
/** tube used to reach the bed from the tap or pump, and the header across the lines, metres */
const LEADER_M = 0.35
/** at this pressure a drip system is expected to work: 0.1 bar */
const SUPPLY_BAR = 0.1
/** the length of run the supply check assumes, metres */
const SUPPLY_RUN_M = 10

const plural = (word: string, n: number) => (n === 1 ? word : word.endsWith('ch') ? `${word}es` : `${word}s`)
const trim = (v: number) => (Number.isInteger(v) ? `${v}` : `${Math.round(v * 10) / 10}`)

/* ------------------------------------------------------------------ physics-ish */

/** the bore of a nominal tube, mm: a 6 mm tube carries about 4.8 mm of water */
export function tubeBoreMm(nominalMm: number): number {
  if (nominalMm <= 4) return 3.2
  if (nominalMm <= 6) return 4.8
  if (nominalMm <= 8) return 6.4
  if (nominalMm <= 13) return 10.6
  return 13.6
}

/** how differently the soil spreads water sideways: clay smears, sand runs straight down */
const SOIL_SPREAD: Record<string, number> = { sandy: 0.82, loam: 1, clay: 1.12, 'potting-mix': 0.92 }

/**
 * Diameter of the wet patch one emitter makes, metres.
 * Published figures for pressure-compensating drippers put 2 L/h at roughly 30-40 cm on loam and
 * 4 L/h at 40-50 cm; the square root in the flow is the usual bulb-growth approximation.
 */
export function wettedDiameterM(emitterLph: number, soilMix: string): number {
  const q = clamp(emitterLph, 0.3, 20)
  const spread = SOIL_SPREAD[soilMix] ?? 1
  return r2((0.16 + 0.13 * Math.sqrt(q)) * spread)
}

/**
 * What a tube passes at 0.1 bar over 10 m, litres an hour (Hazen-Williams with C = 140).
 * A drip line is expected to work at low pressure: past this the emitters at the far end starve.
 */
export function supplyLph(tubeMm: number): number {
  const d = tubeBoreMm(tubeMm) / 1000
  const head = SUPPLY_BAR * 10.197
  const q = ((head * 140 ** 1.852 * d ** 4.87) / (10.67 * SUPPLY_RUN_M)) ** (1 / 1.852)
  // m³/s → L/h
  return Math.round(q * 3600 * 1000 * 10) / 10
}

/** how much of the daily loss still evaporates through this mulch */
export function mulchFactor(mulch: Mulch): number {
  return MULCHES.find((m) => m.id === mulch)?.factor ?? 1
}

/**
 * Evaporation multiplier for soil depth: 30 cm (a raised bed) is the neutral point, a shallow seed
 * tray dries proportionally faster and a deep bed holds water longer.
 */
export function soilDepthFactor(depthCm: number): number {
  const cm = clamp(Number.isFinite(depthCm) ? depthCm : 30, 5, 200)
  return Math.round(clamp(1 + (30 - cm) * 0.004, 0.82, 1.24) * 100) / 100
}

/* ------------------------------------------------------------------ defaults */

interface Bed {
  /** along the lines */
  lengthM: number
  /** across the lines */
  widthM: number
  round: boolean
  areaM2: number
}

function bedOf(item: Item): Bed {
  const t = getThing(item.thing)
  const s = sizeOf(item)
  const round = !!t?.round
  const w = Math.max(0.1, round ? Math.max(s.w, s.d) : s.w)
  const d = Math.max(0.1, round ? w : s.d)
  return { lengthM: w, widthM: d, round, areaM2: round ? Math.PI * (w / 2) ** 2 : w * d }
}

/** tube, emitter and bore that suit a tube type; used when the user picks a pill */
export function tubeDefaults(tubeId: string): { tubeMm: number; emitterLph: number; emitterSpacingM: number } {
  const type = getPipeType(tubeId)
  if (!type) return { tubeMm: 6, emitterLph: 2, emitterSpacingM: 0.3 }
  if (type.kind === 'soaker') return { tubeMm: 13, emitterLph: 2, emitterSpacingM: 0.3 }
  if (type.id === 'drip-16') return { tubeMm: 16, emitterLph: type.emitterLph ?? 2, emitterSpacingM: type.emitterSpacingM ?? 0.3 }
  return { tubeMm: 4, emitterLph: type.emitterLph ?? 4, emitterSpacingM: 0.4 }
}

/**
 * Sensible starting numbers for a container: a 1.2 m raised bed gets two lines of 6 mm tube 30 cm
 * apart with a 2 L/h emitter every 30 cm under straw; a pot gets one line and a single 4 L/h dripper.
 * Every stock size in the catalogue starts with a config that its own `irrigationFit` accepts.
 */
export function irrigationDefaults(thingId: string, size?: { w?: number; d?: number; h?: number }): IrrigationConfig {
  const t = getThing(thingId)
  const round = !!t?.round
  const w = Math.max(0.1, size?.w ?? t?.size.w ?? 0.5)
  const d = Math.max(0.1, round ? w : (size?.d ?? t?.size.d ?? 0.4))
  const area = round ? Math.PI * (w / 2) ** 2 : w * d
  const usableWidth = Math.max(0.05, d - 2 * SIDE_INSET)
  const potish = round || thingId === 'planter' || thingId === 'grow-bag'
  const spacingM = 0.3
  const big = !round && (area >= 1.5 || w >= 2)
  const potDrips = round && w >= 0.45 ? 2 : 1
  const emitterSpacingM = round ? (potDrips === 2 ? r2(Math.max(0.15, (w - 2 * END_INSET) / 2)) : 0.5) : 0.3
  const lines = round ? 1 : Math.max(1, Math.ceil(d / spacingM - 1e-6))
  let tubeId = big ? 'drip-16' : 'micro-4'
  let tubeMm = big ? 16 : usableWidth < 0.25 && w <= 1.5 ? 4 : 6
  // the tube has to pass the flow: pick the narrowest micro-tube that does, or a 16 mm drip line if none will
  if (!big) {
    const lineLen = Math.max(0.1, w - 2 * END_INSET)
    const perLine = round ? potDrips : Math.max(1, Math.ceil(lineLen / emitterSpacingM - 1e-6))
    const flow = lines * perLine * (round ? 4 : 2) * 1.15
    const needed = [4, 6, 8].find((mm) => supplyLph(mm) >= flow)
    if (needed === undefined) {
      tubeId = 'drip-16'
      tubeMm = 16
    } else tubeMm = Math.max(tubeMm, needed)
  }
  return {
    tubeId,
    tubeMm,
    lines: round ? 1 : lines,
    spacingM,
    emitterLph: round ? 4 : 2,
    emitterSpacingM,
    mulch: potish ? 'none' : 'straw',
    depthCm: Math.round((t?.soilDepth ?? Math.min(0.3, (size?.h ?? t?.size.h ?? 0.3) * 0.85)) * 100),
    soilMix: potish ? 'potting-mix' : 'loam',
    wetting: round ? 'centre' : 'even',
  }
}

/** the settings as `item.params` keys, ready to write inside `edit()` */
export function irrigationParams(config: IrrigationConfig): Record<string, string | number | boolean> {
  return {
    [IRR.tube]: config.tubeId,
    [IRR.tubeMm]: config.tubeMm,
    [IRR.lines]: config.lines,
    [IRR.spacing]: config.spacingM,
    [IRR.lph]: config.emitterLph,
    [IRR.emit]: config.emitterSpacingM,
    [IRR.mulch]: config.mulch,
    [IRR.depth]: config.depthCm,
    [IRR.soil]: config.soilMix,
    [IRR.wetting]: config.wetting,
  }
}

/** the config saved on an item, or `undefined` when it has no drip system of its own */
export function readIrrigation(item: Item): IrrigationConfig | undefined {
  const p = item.params
  if (!p || typeof p[IRR.tube] !== 'string' || !getPipeType(p[IRR.tube] as string)) return undefined
  const d = irrigationDefaults(item.thing, sizeOf(item))
  const pick = <T extends string>(key: string, allowed: readonly T[], fallback: T): T => {
    const v = p[key]
    return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback
  }
  return {
    tubeId: p[IRR.tube] as string,
    tubeMm: finite(p[IRR.tubeMm], 3, 25, d.tubeMm),
    lines: Math.round(finite(p[IRR.lines], 1, 24, d.lines)),
    spacingM: finite(p[IRR.spacing], 0.05, 3, d.spacingM),
    emitterLph: finite(p[IRR.lph], 0.5, 20, d.emitterLph),
    emitterSpacingM: finite(p[IRR.emit], 0.1, 2, d.emitterSpacingM),
    mulch: pick(IRR.mulch, MULCHES.map((m) => m.id), d.mulch),
    depthCm: finite(p[IRR.depth], 5, 150, d.depthCm),
    soilMix: pick(IRR.soil, SOILS.map((s) => s.id), d.soilMix),
    wetting: pick(IRR.wetting, WETTINGS.map((w) => w.id), d.wetting),
  }
}

/* ------------------------------------------------------------------ layout */

export interface IrrigationLine {
  /** local metres from the bed centre; x runs along the bed, z across it */
  from: { x: number; z: number }
  to: { x: number; z: number }
  emitters: { x: number; z: number }[]
}

export interface IrrigationLayout {
  lines: IrrigationLine[]
  /** every emitter on the bed */
  points: { x: number; z: number }[]
  emitters: number
  /** metres of tube, including the header and the leader to the bed */
  tubeM: number
  /** litres an hour for the whole bed */
  lph: number
  /** share of the bed surface that lies under a wet patch, 0..1 */
  coverage: number
  /** metres between neighbouring lines, 0 when there is only one */
  lineGapM: number
  /** metres between neighbouring emitters along a line */
  emitterGapM: number
  /** wetted diameter of one emitter, metres */
  wettedM: number
  /** the bed, so a preview can draw it without asking again */
  lengthM: number
  widthM: number
  areaM2: number
  round: boolean
}

/** evenly spaced values from a to b inclusive */
function spread(n: number, a: number, b: number): number[] {
  if (n <= 1) return [round3((a + b) / 2)]
  return Array.from({ length: n }, (_, i) => round3(a + ((b - a) * i) / (n - 1)))
}

/** a line's length at a given z for a round container (a chord), or the full length of a rectangular one */
function lineLengthAt(bed: Bed, z: number): number {
  if (!bed.round) return Math.max(0.1, bed.lengthM - 2 * END_INSET)
  const half = bed.lengthM / 2
  const chord = 2 * Math.sqrt(Math.max(0, half * half - z * z))
  return Math.max(0.05, chord - 2 * END_INSET)
}

/** sample the bed surface and count the share within `radius` of a wet point */
function coverageOf(bed: Bed, pts: { x: number; z: number }[], radius: number): number {
  if (!pts.length) return 0
  const nx = Math.round(clamp(bed.lengthM / 0.05, 6, 26))
  const nz = Math.round(clamp(bed.widthM / 0.05, 6, 26))
  const rx = bed.lengthM / 2
  const rz = bed.widthM / 2
  let hit = 0
  let total = 0
  for (let i = 0; i < nx; i++) {
    const x = -rx + ((i + 0.5) / nx) * 2 * rx
    for (let j = 0; j < nz; j++) {
      const z = -rz + ((j + 0.5) / nz) * 2 * rz
      if (bed.round && Math.hypot(x, z) > rx) continue
      total++
      for (const p of pts) {
        if ((p.x - x) ** 2 + (p.z - z) ** 2 <= radius * radius) {
          hit++
          break
        }
      }
    }
  }
  return total ? Math.round((hit / total) * 100) / 100 : 0
}

/** the config with the numbers pulled into range: a half-typed value never breaks the maths */
function sanitise(config: IrrigationConfig): IrrigationConfig {
  const type = getPipeType(config.tubeId)
  return {
    tubeId: type ? config.tubeId : 'micro-4',
    tubeMm: clamp(Number.isFinite(config.tubeMm) ? config.tubeMm : 6, 3, 25),
    lines: Math.round(clamp(Number.isFinite(config.lines) ? config.lines : 1, 1, 24)),
    spacingM: clamp(Number.isFinite(config.spacingM) ? config.spacingM : 0.3, 0.05, 3),
    emitterLph: clamp(Number.isFinite(config.emitterLph) ? config.emitterLph : 2, 0.5, 20),
    emitterSpacingM: clamp(Number.isFinite(config.emitterSpacingM) ? config.emitterSpacingM : 0.3, 0.1, 2),
    mulch: MULCHES.some((m) => m.id === config.mulch) ? config.mulch : 'none',
    depthCm: clamp(Number.isFinite(config.depthCm) ? config.depthCm : 30, 5, 150),
    soilMix: SOILS.some((s) => s.id === config.soilMix) ? config.soilMix : 'loam',
    wetting: WETTINGS.some((w) => w.id === config.wetting) ? config.wetting : 'even',
  }
}

const tubeOf = (config: IrrigationConfig): PipeType | undefined => getPipeType(config.tubeId)
export const isSoaker = (config: IrrigationConfig): boolean => tubeOf(config)?.kind === 'soaker'

/** the actual geometry: line positions across the bed, emitters along each line, metres and litres */
export function irrigationLayout(item: Item, config: IrrigationConfig): IrrigationLayout {
  const cfg = sanitise(config)
  const bed = bedOf(item)
  const usableWidth = Math.max(0.05, bed.widthM - 2 * SIDE_INSET)
  const n = cfg.lines
  const wanted = (n - 1) * cfg.spacingM
  // 'centre' pulls the lines together, 'edge' pushes them to the sides (each one shrinks the wet middle)
  const span = n > 1 ? Math.min(usableWidth, cfg.wetting === 'centre' ? wanted * 0.55 : cfg.wetting === 'edge' ? usableWidth : wanted) : 0
  const lineGapM = n > 1 ? round3(span / (n - 1)) : 0
  const zs = n === 1 ? [cfg.wetting === 'edge' ? round3(-usableWidth / 2) : 0] : spread(n, -span / 2, span / 2)
  const soaker = isSoaker(cfg)
  const wettedM = wettedDiameterM(cfg.emitterLph, cfg.soilMix)

  const lines: IrrigationLine[] = []
  const points: { x: number; z: number }[] = []
  let emitters = 0
  let emitterGapM = 0
  let tubeM = 0
  let lineM = 0
  for (const z of zs) {
    const length = lineLengthAt(bed, z)
    const count = soaker ? 0 : Math.max(1, Math.ceil(length / cfg.emitterSpacingM - 1e-6))
    const em: { x: number; z: number }[] = []
    for (let i = 0; i < count; i++) em.push({ x: round3(-length / 2 + ((i + 0.5) * length) / count), z: round3(z) })
    lines.push({ from: { x: round3(-length / 2), z: round3(z) }, to: { x: round3(length / 2), z: round3(z) }, emitters: em })
    points.push(...em)
    emitters += count
    tubeM += length
    lineM += length
    if (!soaker) emitterGapM = round3(length / count)
    else {
      // a soaker seeps all the way along: sample it so coverage is still measured, not assumed
      for (let s = 0.05; s < length; s += 0.08) points.push({ x: round3(-length / 2 + s), z: round3(z) })
    }
  }
  tubeM = round3(tubeM + (n > 1 ? span : 0) + LEADER_M)
  const soakRate = tubeOf(cfg)?.soakLphPerM ?? 12
  // only the lines seep: the header and the leader to the bed do not count towards the flow
  const lph = soaker ? Math.round(soakRate * lineM * 10) / 10 : Math.round(emitters * cfg.emitterLph * 10) / 10
  const radius = (soaker ? 0.12 : wettedM / 2)
  return {
    lines,
    points,
    emitters,
    tubeM,
    lph,
    coverage: coverageOf(bed, points, radius),
    lineGapM,
    emitterGapM: soaker ? 0 : emitterGapM,
    wettedM: soaker ? 0.24 : wettedM,
    lengthM: bed.lengthM,
    widthM: bed.widthM,
    areaM2: Math.round(bed.areaM2 * 100) / 100,
    round: bed.round,
  }
}

/* ------------------------------------------------------------------ does it add up */

export interface IrrigationFit {
  warnings: string[]
  coverage: number
}

/**
 * What does not add up, in plain words. Only things a gardener would act on: lines that cannot fit,
 * spacing coarser than the water spreads, more flow than the tube can pass, mulch and depth that
 * waste what is put on, and an outer row of plants the nearest line never reaches.
 */
export function irrigationFit(item: Item, config: IrrigationConfig): IrrigationFit {
  const cfg = sanitise(config)
  const bed = bedOf(item)
  const layout = irrigationLayout(item, cfg)
  const warnings: string[] = []
  const what = bed.round ? 'pot' : 'bed'
  const t = getThing(item.thing)
  const soaker = isSoaker(cfg)

  // ---- lines that do not fit across the bed
  const usableWidth = Math.max(0.05, bed.widthM - 2 * SIDE_INSET)
  if (cfg.lines > 1 && (cfg.lines - 1) * 0.08 > usableWidth)
    warnings.push(`${cfg.lines} lines need at least ${Math.round((cfg.lines - 1) * 8)} cm across, and this ${what} has ${Math.round(usableWidth * 100)} cm. Take a line out, or make the ${what} wider.`)
  else if (cfg.lines > 1 && (cfg.lines - 1) * cfg.spacingM > usableWidth + Math.max(0.05, usableWidth * 0.15))
    warnings.push(
      `${cfg.lines} lines ${trim(cfg.spacingM * 100)} cm apart need ${Math.round((cfg.lines - 1) * cfg.spacingM * 100)} cm, so across ${Math.round(usableWidth * 100)} cm they end up ${Math.round(layout.lineGapM * 100)} cm apart.`,
    )

  // ---- spacing coarser than the water spreads
  if (!soaker) {
    const perLine = layout.lines.length ? layout.emitters / layout.lines.length : 0
    // the count is derived from the spacing, so only a line with two or more emitters has a real gap to judge
    if (perLine >= 2 && layout.emitterGapM > layout.wettedM + 1e-6)
      warnings.push(`Emitters ${Math.round(layout.emitterGapM * 100)} cm apart, but each one only wets about ${Math.round(layout.wettedM * 100)} cm: the ${what} dries in stripes between them. Halve the spacing or use bigger emitters.`)
    if (layout.lines.length > 1 && layout.lineGapM > layout.wettedM + 1e-6)
      warnings.push(`Lines ${Math.round(layout.lineGapM * 100)} cm apart with a ${Math.round(layout.wettedM * 100)} cm wet patch leave a dry strip down the middle. Add a line or move them closer.`)
  } else {
    const long = layout.lines.reduce((m, l) => Math.max(m, l.to.x - l.from.x), 0)
    if (long > 15) warnings.push(`A ${long.toFixed(1)} m soaker run is past what low pressure pushes evenly: keep runs under 15 m or split it.`)
  }

  // ---- more flow than the tube can pass at 0.1 bar
  if (!soaker) {
    const supply = supplyLph(cfg.tubeMm)
    if (layout.lph > supply + 0.5)
      warnings.push(
        `${layout.emitters} ${plural('emitter', layout.emitters)} × ${trim(cfg.emitterLph)} L/h is ${Math.round(layout.lph)} L/h, but ${trim(cfg.tubeMm)} mm tube only passes about ${Math.round(supply)} L/h at 0.1 bar over ${SUPPLY_RUN_M} m. Use a wider tube or split the ${what} into two runs.`,
      )
  }

  // ---- mulch and depth that waste what goes on
  if (cfg.mulch === 'none' && cfg.depthCm < 20)
    warnings.push(`Bare soil ${Math.round(cfg.depthCm)} cm deep dries out in a day. A straw mulch or 20 cm of soil halves the watering.`)
  if (cfg.mulch === 'plastic' && cfg.depthCm < 15)
    warnings.push(`Plastic over ${Math.round(cfg.depthCm)} cm of soil keeps the rain out and the roots shallow. Use straw or compost at this depth.`)
  const built = Math.round((t?.soilDepth ?? 0.3) * 100)
  if (cfg.depthCm > built * 1.5)
    warnings.push(`The ${what} is built for about ${built} cm of soil; ${Math.round(cfg.depthCm)} cm will sit above the rim.`)

  // ---- plants at the edge the nearest line never reaches (a round pot's rim is judged by the coverage)
  if (!bed.round) {
    const outermost = layout.lines.reduce((m, l) => Math.max(m, Math.abs(l.from.z)), 0)
    const outerGap = bed.widthM / 2 - outermost
    const reach = soaker ? 0.12 : layout.wettedM / 2
    if (outerGap > reach + 0.005 && layout.coverage < 0.9)
      warnings.push(`The nearest line is ${Math.round(outerGap * 100)} cm from the edge and its water only reaches ${Math.round(reach * 100)} cm, so plants in the outer row will struggle.`)
  }

  // ---- wetting that leaves most of the surface dry
  if (layout.coverage < 0.65)
    warnings.push(`Only about ${Math.round(layout.coverage * 100)}% of the surface ends up wet: closer lines or closer emitters would cover it.`)

  // ---- a run you would not want to leave a valve open for
  const plan = irrigationPlan(item, cfg)
  if (plan.minutes > 180)
    warnings.push(`This needs ${Math.round(plan.minutes)} minutes of running a day. Split it into two shorter runs, or use bigger emitters.`)

  return { warnings, coverage: layout.coverage }
}

/* ------------------------------------------------------------------ demand and plan */

export interface IrrigationDemand {
  lph: number
  emitters: number
  tubeM: number
}

/** what the hydraulics solver should draw for this bed, instead of a catalogue constant */
export function irrigationDemand(item: Item, config: IrrigationConfig): IrrigationDemand {
  const layout = irrigationLayout(item, config)
  return { lph: layout.lph, emitters: layout.emitters, tubeM: layout.tubeM }
}

export interface IrrigationPlan {
  /** litres the bed uses on a day like the reference (or the one handed in) */
  dailyL: number
  /** how long the pump has to run to put that much on at this flow */
  minutes: number
  lph: number
  emitters: number
  tubeM: number
  coverage: number
  /** mm of water a day the figure assumes */
  et0Mm: number
  /** the crop coefficient used */
  kc: number
}

/** what the weather and the planting say about a day; all optional, all with a sane reference */
export interface PlanEnv {
  et0Mm?: number
  kc?: number
  /** share of the bed under leaves, 0..1 */
  cover?: number
  /** pots dry faster than a bed in the ground */
  pot?: boolean
}

/**
 * Daily litres and the run length that puts them on.
 *
 * This is the same shape as `waterPlan` in `schedule.ts` — ET0 × Kc × the planted area, times 1.15 for
 * a pot — with the mulch and depth factors on top. `waterPlan` hands its own ET0, Kc and cover in, so a
 * configured bed and the watering calendar cannot disagree; without them a mild 4.5 mm day and a
 * generic 0.8 crop are assumed, which is what the panel shows before there is a plant in the bed.
 */
export function irrigationPlan(item: Item, config: IrrigationConfig, env: PlanEnv = {}): IrrigationPlan {
  const cfg = sanitise(config)
  const layout = irrigationLayout(item, cfg)
  const t = getThing(item.thing)
  const et0 = clamp(finite(env.et0Mm, 0, 20, REFERENCE_ET0_MM), 0, 20)
  const kc = clamp(finite(env.kc, 0, 3, REFERENCE_KC), 0, 3)
  const cover = clamp(finite(env.cover, 0, 1, REFERENCE_COVER), 0, 1)
  const pot = env.pot ?? (!!t?.round || item.thing === 'planter')
  const usedArea = layout.areaM2 * Math.max(0.6, cover)
  const dailyL = et0 * kc * usedArea * (pot ? 1.15 : 1) * mulchFactor(cfg.mulch) * soilDepthFactor(cfg.depthCm)
  const minutes = layout.lph > 0 ? (dailyL / layout.lph) * 60 : 0
  return {
    dailyL: Math.round(dailyL * 10) / 10,
    minutes: Math.round(minutes),
    lph: layout.lph,
    emitters: layout.emitters,
    tubeM: layout.tubeM,
    coverage: layout.coverage,
    et0Mm: et0,
    kc,
  }
}

/** "3 lines · 6 mm tube · 24 × 2 L/h · 48 L/h · straw mulch" */
export function irrigationSummary(config: IrrigationConfig, layout: IrrigationLayout): string {
  const cfg = sanitise(config)
  const soaker = isSoaker(cfg)
  const bits = [
    `${layout.lines.length} ${plural('line', layout.lines.length)}`,
    soaker ? 'soaker hose' : `${trim(cfg.tubeMm)} mm tube`,
    soaker ? `${trim(layout.tubeM)} m` : `${layout.emitters} × ${trim(cfg.emitterLph)} L/h`,
    `${trim(layout.lph)} L/h`,
    cfg.mulch === 'none' ? 'bare soil' : `${cfg.mulch} mulch`,
  ]
  return bits.join(' · ')
}

/* ------------------------------------------------------------------ on a schedule */

/**
 * The rule shape `engine/rules.ts` understands, declared here so this module stays free of the engine
 * (the engine imports the hydraulics, which imports this). The Inspector hands these to `setRules`.
 */
export interface IrrigationRule {
  id: string
  name: string
  board?: string
  when: { type: 'time'; at: string }
  do: { do: 'run'; target: { item: string }; forS: number; maxRunS?: number }[]
  cooldownS?: number
}

export interface IrrigationSchedule {
  ok: boolean
  /** plain sentence when it cannot be done */
  reason?: string
  rules: IrrigationRule[]
  pumpId?: string
  boardId?: string
  dailyL: number
  minutes: number
}

const isWaterPump = (it: Item) => !!getSmart(it.thing)?.pump && it.thing !== 'pump-air'

/** the board a part is wired to, following relays and drivers */
function boardFor(g: Garden, startId: string): string | undefined {
  const seen = new Set([startId])
  let frontier = [startId]
  while (frontier.length) {
    const next: string[] = []
    for (const cur of frontier)
      for (const w of g.wires) {
        const other = w.from.item === cur ? w.to.item : w.to.item === cur ? w.from.item : undefined
        if (!other || seen.has(other)) continue
        seen.add(other)
        const it = g.items.find((i) => i.id === other)
        if (!it) continue
        if (getSmart(it.thing)?.isBoard) return it.id
        next.push(other)
      }
    frontier = next
  }
  return undefined
}

/**
 * Real pump rules for a configured bed: a morning run long enough to put the day's litres on, split in
 * two when that would be a long soak. Refuses in plain words when there is nothing to switch on.
 */
export function irrigationSchedule(g: Garden, item: Item, config: IrrigationConfig): IrrigationSchedule {
  const plan = irrigationPlan(item, config)
  const base: IrrigationSchedule = { ok: false, rules: [], dailyL: plan.dailyL, minutes: plan.minutes }
  if (plan.lph <= 0 || plan.dailyL <= 0) return { ...base, reason: 'This bed has no emitters yet, so a schedule would run the pump for nothing.' }

  const pump =
    g.items.find((i) => isWaterPump(i) && g.pipes.some((p) => p.from.item === i.id && p.to.item === item.id)) ??
    g.items.find((i) => isWaterPump(i) && g.pipes.some((p) => p.from.item === i.id)) ??
    g.items.find(isWaterPump)
  if (!pump) return { ...base, reason: 'No pump is connected to this bed, so there is nothing to switch on. Lay a pipe from a pump to it, or add the auto-water kit.' }
  const board = boardFor(g, pump.id)
  if (!board) return { ...base, pumpId: pump.id, reason: 'The pump has no brain board wired to it yet. Add a board (a box with an ESP32 is easiest) and wire it to the pump.' }

  const total = Math.round(clamp(plan.minutes, 0.5, 600) * 60)
  // the engine cuts anything that moves water off after 30 minutes: a longer soak says so explicitly
  const cap = total + 60
  const half = Math.round(total / 2)
  const rules: IrrigationRule[] =
    total > 40 * 60
      ? [
          { id: `irrigation:${item.id}:am`, name: 'Water this bed (morning)', board, when: { type: 'time', at: '07:00' }, do: [{ do: 'run', target: { item: pump.id }, forS: half, maxRunS: half + 60 }], cooldownS: 6 * 3600 },
          { id: `irrigation:${item.id}:pm`, name: 'Water this bed (evening)', board, when: { type: 'time', at: '19:00' }, do: [{ do: 'run', target: { item: pump.id }, forS: half, maxRunS: half + 60 }], cooldownS: 6 * 3600 },
        ]
      : [{ id: `irrigation:${item.id}`, name: 'Water this bed', board, when: { type: 'time', at: '07:00' }, do: [{ do: 'run', target: { item: pump.id }, forS: total, maxRunS: cap }], cooldownS: 8 * 3600 }]

  return { ok: true, rules, pumpId: pump.id, boardId: board, dailyL: plan.dailyL, minutes: plan.minutes }
}
