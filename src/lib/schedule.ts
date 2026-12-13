/**
 * The grow guide maths: when to sow/plant/harvest for your frost dates, how much to
 * water each bed (FAO-56 style: ET0 × Kc × area, minus rain, through a soil bucket),
 * and the Today list.
 */
import { cycleDays, getPlant, type Plant } from '@/catalog'
import { nowDate } from '@/lib/clock'
import { getThing } from '@/catalog/things'
import type { Day, Frost } from '@/lib/climate'
import { type Garden, type Item, uid } from '@/model/garden'
import { daysSince, daysToHarvest, growthOf } from './grow'
import { irrigationPlan, readIrrigation } from './irrigation'
import { sizeOf } from './layout'

/* ---------------------------------------------------------------- calendar */

/** cool-season crops go out before the last frost, warm-season ones after it */
export function season(p: Plant): 'cool' | 'warm' | 'perennial' | 'indoor' {
  if (['houseplant', 'microgreen', 'fungus'].includes(p.category)) return 'indoor'
  if (p.lifecycle === 'perennial' && ['tree', 'tree-fruit', 'berry', 'vine-fruit'].includes(p.category)) return 'perennial'
  return p.frostKillC <= -3 || p.tempDayC[1] <= 24 ? 'cool' : 'warm'
}

export interface Window {
  what: 'sow-indoors' | 'sow' | 'plant-out' | 'harvest'
  from: Date
  to: Date
}

const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000)

function frostDate(mmdd: string | undefined, year: number, hemisphere: 'N' | 'S', autumn: boolean): Date | undefined {
  if (!mmdd) return undefined
  const [m, d] = mmdd.split('-').map(Number) as [number, number]
  let y = year
  // southern seasons straddle the new year: spring frosts are Jul–Dec
  if (hemisphere === 'S' && !autumn && m < 7) y += 1
  if (hemisphere === 'S' && autumn && m >= 7) y -= 0
  return new Date(Date.UTC(y, m - 1, d))
}

/**
 * Planting windows for a plant this growing season. With no frost (tropics/mild),
 * you can sow most of the year; the windows then follow heat instead.
 */
export function plantingWindows(p: Plant, fr: Frost | undefined, today = new Date()): Window[] {
  const s = season(p)
  const harvest = daysToHarvest(p)
  const y = today.getUTCFullYear()
  const out: Window[] = []
  if (s === 'indoor') return [{ what: 'sow', from: today, to: addDays(today, 365) }]
  if (!fr?.lastSpring || !fr.firstAutumn) {
    // frost-free: sow any time it isn't too hot for cool crops
    out.push({ what: 'sow', from: today, to: addDays(today, 365) })
    out.push({ what: 'harvest', from: addDays(today, harvest), to: addDays(today, harvest + 60) })
    return out
  }
  let last = frostDate(fr.lastSpring, y, fr.hemisphere, false) as Date
  let first = frostDate(fr.firstAutumn, y, fr.hemisphere, true) as Date
  if (first < last) first = new Date(Date.UTC(first.getUTCFullYear() + 1, first.getUTCMonth(), first.getUTCDate()))
  // if this season's autumn frost has passed, look at next season
  if (first < today) {
    last = addDays(last, 365)
    first = addDays(first, 365)
  }
  const transplant = ['fruiting-veg', 'brassica', 'cucurbit', 'flower', 'herb'].includes(p.category) && !['root'].includes(p.category)
  if (s === 'perennial') {
    out.push({ what: 'plant-out', from: addDays(last, -21), to: addDays(last, 35) })
    out.push({ what: 'plant-out', from: addDays(first, -42), to: addDays(first, -14) })
    return out
  }
  if (s === 'cool') {
    if (transplant) out.push({ what: 'sow-indoors', from: addDays(last, -56), to: addDays(last, -28) })
    out.push({ what: transplant ? 'plant-out' : 'sow', from: addDays(last, -28), to: addDays(last, 14) })
    // autumn crop: sow so it matures before hard frost
    out.push({ what: 'sow', from: addDays(first, -harvest - 30), to: addDays(first, -harvest + 7) })
    out.push({ what: 'harvest', from: addDays(last, -28 + harvest), to: addDays(first, 21) })
  } else {
    if (transplant) out.push({ what: 'sow-indoors', from: addDays(last, -49), to: addDays(last, -21) })
    const latest = addDays(first, -harvest - 7)
    out.push({ what: transplant ? 'plant-out' : 'sow', from: addDays(last, 10), to: latest > addDays(last, 10) ? latest : addDays(last, 30) })
    out.push({ what: 'harvest', from: addDays(last, 10 + harvest), to: first })
  }
  return out
}

/** "plant now" badge: is today inside a sow / plant-out window? */
export function goodNow(p: Plant, fr: Frost | undefined, today = new Date()) {
  const w = plantingWindows(p, fr, today).find((x) => x.what !== 'harvest' && x.from <= today && today <= x.to)
  return w?.what
}

/* ---------------------------------------------------------------- water */

const SOIL_AWC: Record<Garden['soil'], number> = {
  // available water, litres per m² per cm of depth
  sandy: 0.8,
  loam: 1.6,
  clay: 1.9,
  'potting-mix': 2.4,
}

export function areaM2(it: Item) {
  const s = sizeOf(it)
  return getThing(it.thing)?.round ? Math.PI * (s.w / 2) ** 2 : s.w * s.d
}

/** crop coefficient for a plant today (FAO-56 ini/mid/end by growth) */
export function kcNow(p: Plant, plantedAt?: string, now = new Date()) {
  const g = growthOf(p.id, plantedAt, now)
  if (g < 0.25) return p.kc.ini
  if (g < 0.9) return p.kc.ini + (p.kc.mid - p.kc.ini) * Math.min(1, (g - 0.25) / 0.4)
  return p.kc.mid
}

export interface WaterPlan {
  itemId: string
  name: string
  /** litres the bed uses on a typical day */
  dailyL: number
  /** reservoir of available water in the root zone */
  capacityL: number
  /** watering events in the next days */
  events: { date: string; litres: number }[]
  skipped: { date: string; why: string }[]
}

/**
 * Simulate each bed's soil bucket across the forecast. Water when the readily
 * available water (half the bucket, a third for pots in sun) is used up.
 */
export function waterPlan(g: Garden, days: Day[], now = new Date()): WaterPlan[] {
  const covered = g.kind === 'indoor' || g.kind === 'greenhouse'
  const plans: WaterPlan[] = []
  for (const bed of g.items) {
    const t = getThing(bed.thing)
    if (!t?.holdsPlants || t.group === 'hydro') continue
    const kids = g.items.filter((i) => i.parent === bed.id && i.plantId)
    if (!kids.length) continue
    const area = areaM2(bed)
    // plants shade only part of a big bed; small pots are fully used
    const cover = Math.min(1, kids.reduce((s, k) => s + (getPlant(k.plantId ?? '')?.spacingCm ?? 30) ** 2 / 10_000, 0) / area)
    const kc = kids.reduce((s, k) => s + kcNow(getPlant(k.plantId ?? '') as Plant, k.plantedAt, now), 0) / kids.length
    const pot = !!t.round || bed.thing === 'planter'
    const depthCm = (t.soilDepth ?? 0.3) * 100
    const soil = pot ? 'potting-mix' : g.soil
    const capacityL = SOIL_AWC[soil] * depthCm * area
    const raised = bed.thing.startsWith('raised-bed')
    const raw = capacityL * (pot ? 0.35 : raised ? 0.4 : 0.5)
    // bare soil between plants still loses water, so count at least 60% of the bed
    const effArea = area * Math.max(0.6, cover)
    // a bed with its own drip system knows more than the general formula: it has a mulch and a depth
    const irr = readIrrigation(bed)
    let used = raw * 0.6 // assume watered a couple of days ago
    const events: WaterPlan['events'] = []
    const skipped: WaterPlan['skipped'] = []
    let dailyL = 0
    days.forEach((d, i) => {
      const indoorEt = covered ? Math.min(d.et0Mm, 3) : d.et0Mm
      // the configured plan is the same formula with its mulch and depth factors on top, so the two cannot disagree
      const use = irr ? irrigationPlan(bed, irr, { et0Mm: indoorEt, kc, cover, pot }).dailyL : indoorEt * kc * effArea * (pot ? 1.15 : 1)
      if (i === 0) dailyL = use
      const rainL = covered ? 0 : Math.max(0, d.rainMm - 2) * 0.8 * area
      used = Math.max(0, used + use - rainL)
      if (used >= raw) {
        const tomorrowRain = !covered && (days[i + 1]?.rainMm ?? 0) * 0.8 * area > used * 0.6 && (days[i + 1]?.rainChance ?? 0) >= 60
        if (tomorrowRain) {
          skipped.push({ date: d.date, why: 'rain expected tomorrow' })
          return
        }
        events.push({ date: d.date, litres: Math.round(used * 10) / 10 })
        used = 0
      } else if (rainL > use && !covered) skipped.push({ date: d.date, why: `${Math.round(d.rainMm)} mm of rain` })
    })
    plans.push({
      itemId: bed.id,
      name: bed.label ?? t.name,
      dailyL: Math.round(dailyL * 10) / 10,
      capacityL: Math.round(capacityL),
      events,
      skipped,
    })
  }
  return plans
}

/* ---------------------------------------------------------------- today */

export interface Task {
  key: string
  kind: 'water' | 'harvest' | 'sow' | 'feed' | 'check' | 'frost' | 'heat'
  title: string
  detail?: string
  itemId?: string
  plantId?: string
  /** harvest: fresh grams the plant is carrying right now */
  grams?: number
  /** harvest: plants that ripen together (same crop, same bed) are shown as one row in Today */
  group?: string
}

/** what the running sim says about one plant, for a Today list that can see the live world */
export interface LivePlant {
  stage?: string
  yieldG?: number
  dead?: boolean
}

/**
 * The Today list. `live` is the running simulation's per-plant state: when it is given, a plant is ripe when the
 * engine says so (so a frosted plant is not asked for), with the grams it is carrying; without it (the editor
 * before you press play) the calendar decides, from the days since planting.
 */
export function todayTasks(g: Garden, days: Day[] | undefined, fr: Frost | undefined, now = new Date(), live?: (itemId: string) => LivePlant | undefined): Task[] {
  const iso = now.toISOString().slice(0, 10)
  const tasks: Task[] = []
  const today = days?.find((d) => d.date === iso) ?? days?.[0]
  if (days) {
    for (const p of waterPlan(g, days, now)) {
      const e = p.events.find((x) => x.date === iso) ?? (p.events[0]?.date === today?.date ? p.events[0] : undefined)
      if (e) tasks.push({ key: `water:${p.itemId}:${iso}`, kind: 'water', title: `Water the ${p.name.toLowerCase()}`, detail: `${e.litres < 2 ? e.litres.toFixed(1) : Math.round(e.litres)} L, best in the morning`, itemId: p.itemId })
      else {
        const s = p.skipped.find((x) => x.date === iso)
        if (s) tasks.push({ key: `skip:${p.itemId}:${iso}`, kind: 'water', title: `No need to water the ${p.name.toLowerCase()}`, detail: s.why, itemId: p.itemId })
      }
    }
    const outdoor = g.kind !== 'indoor' && g.kind !== 'greenhouse'
    const cold = days.slice(0, 3).find((d) => d.tMin <= 1)
    const tender = g.items.filter((i) => i.plantId && (getPlant(i.plantId)?.frostKillC ?? -5) >= -1)
    if (outdoor && cold && tender.length)
      tasks.push({ key: `frost:${cold.date}`, kind: 'frost', title: `Frost risk ${cold.date === iso ? 'tonight' : `on ${new Date(cold.date).toLocaleDateString(undefined, { weekday: 'long' })}`}`, detail: `Down to ${Math.round(cold.tMin)}°C. Cover ${tender.length} tender plant${tender.length > 1 ? 's' : ''} or bring pots in.` })
    const hot = days.slice(0, 2).find((d) => d.tMax >= 33)
    if (outdoor && hot && g.items.some((i) => i.plantId)) tasks.push({ key: `heat:${hot.date}`, kind: 'heat', title: 'Heatwave coming', detail: `${Math.round(hot.tMax)}°C. Water early, mulch, and shade seedlings.` })
  }
  const seen = new Set<string>()
  for (const it of g.items) {
    if (!it.plantId) continue
    const p = getPlant(it.plantId)
    if (!p) continue
    const d = daysSince(it.plantedAt, now)
    // the engine calls a plant "harvest-ready" once it has run its whole cycle, so the list without a sim agrees
    const h = cycleDays(p)
    const l = live?.(it.id)
    // a plant is one task of its own: it carries one plant item, so picking it changes exactly one spot
    const ripe = l ? l.stage === 'harvest-ready' && !l.dead : d >= h
    if (ripe) {
      const grams = l?.yieldG && l.yieldG > 0 ? Math.round(l.yieldG) : undefined
      tasks.push({
        key: `harvest:${it.id}`,
        kind: 'harvest',
        title: `Harvest the ${p.common.toLowerCase()}`,
        detail: grams ? `${grams} g ready to pick` : 'Ready to pick',
        plantId: p.id,
        itemId: it.id,
        grams,
        group: `${p.id}|${it.parent ?? ''}`,
      })
    }
    if (['fruiting-veg', 'cucurbit', 'berry'].includes(p.category) && d > 21 && d % 14 === 0 && !seen.has(`f${p.id}`)) {
      seen.add(`f${p.id}`)
      tasks.push({ key: `feed:${p.id}:${iso}`, kind: 'feed', title: `Feed the ${p.common.toLowerCase()}`, detail: 'Liquid tomato feed or compost tea', plantId: p.id })
    }
  }
  if (g.items.some((i) => i.plantId) && now.getUTCDay() === 6)
    tasks.push({ key: `check:${iso}`, kind: 'check', title: 'Pest check', detail: 'Look under leaves for aphids, eggs and holes' })
  void fr
  return tasks
}

/* ---------------------------------------------------------------- harvest */

export type Picked = { id: string; itemId: string; plantId: string; g: number; at: string }

/** "240 g" / "1.24 kg" */
export const fmtGrams = (g: number) => (g < 1000 ? `${Math.round(g)} g` : `${(g / 1000).toFixed(2)} kg`)

/**
 * Pick one plant. Call inside `useGarden.getState().edit(fn)` so it is one undo step and gets saved.
 * An annual ends its run when it is picked: the plant leaves the bed and the spot is free to sow again.
 * A perennial (a berry, a tree, a vine) stays where it is; its new fruiting cycle starts now.
 * Returns what was recorded, or undefined when the item is not a plant any more.
 */
export function pickPlant(g: Garden, itemId: string, grams: number, now = nowDate()) {
  const it = g.items.find((i) => i.id === itemId)
  const p = it?.plantId ? getPlant(it.plantId) : undefined
  if (!it || !p) return undefined
  const at = now.toISOString()
  const g0 = Math.max(0, Math.round(grams * 10) / 10)
  const picked: Picked = { id: uid('h'), itemId, plantId: p.id, g: g0, at }
  g.harvested = [...(g.harvested ?? []), picked]
  const perennial = p.lifecycle === 'perennial'
  if (perennial) it.plantedAt = at
  else g.items = g.items.filter((i) => i.id !== itemId)
  pruneDone(g, now)
  return { picked, name: p.common, perennial }
}

/**
 * `garden.done` keys carry the date ("water:bed:2026-06-01"), so a garden used for a season would grow a key a day
 * for ever. Drop anything older than `keepDays`; the Today panel prunes on open and every harvest prunes too.
 */
export function pruneDone(g: Garden, now = new Date(), keepDays = 30) {
  const cut = now.getTime() - keepDays * 86_400_000
  let dropped = 0
  for (const [key, at] of Object.entries(g.done)) {
    const t = Date.parse(at)
    if (!Number.isFinite(t) || t < cut) {
      delete g.done[key]
      dropped++
    }
  }
  return dropped
}

/** how much has been picked: everything, and the last seven days */
export function harvestTotals(g: Garden, now = new Date()) {
  const list = g.harvested ?? []
  const weekAgo = now.getTime() - 7 * 86_400_000
  let all = 0
  let week = 0
  for (const h of list) {
    all += h.g
    if (Date.parse(h.at) >= weekAgo) week += h.g
  }
  return { count: list.length, g: all, week }
}
