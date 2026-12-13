/**
 * The numbers of the game, in one pure module (no React, no store) so they can be tested and tuned in one place.
 *
 * The idea: a plant is worth its share of the ground for as long as it occupies it. Money per square metre per day is
 * flat across crops, scaled by how rewarding the crop is, so short crops pay out sooner and long, big crops pay out more per
 * plant. Seeds cost a fraction of the crop, so every sown seed is a good bet, and the thing you are really buying is
 * space, time, water and automation.
 */
import { cycleDays, getPlant, type Plant, plants } from '@/catalog'
import { getSmart } from '@/catalog/smart'
import { getThing } from '@/catalog/things'
import type { Item } from '@/model/garden'

export const START_COINS = 600
export const START_PLOT = { w: 6, d: 6 }
/** the game starts in spring, so there is something to plant at once */
export const START_DATE = Date.UTC(2027, 3, 1, 8, 0, 0)

/* ------------------------------------------------------------------------------------------------ crops */

const COINS_PER_M2_DAY = 10
const CATEGORY_RATE: Record<string, number> = {
  leafy: 1,
  brassica: 1.1,
  root: 0.95,
  allium: 1.05,
  legume: 1.05,
  herb: 1.5,
  'fruiting-veg': 1.5,
  cucurbit: 1.25,
  grain: 0.8,
  fungus: 1.7,
  berry: 1.9,
  'vine-fruit': 2.1,
  'tree-fruit': 2.6,
  tropical: 2.6,
  flower: 0,
  houseplant: 0,
  tree: 0,
  microgreen: 0,
}

export interface CropEconomy {
  id: string
  /** sells for something (flowers, houseplants and trees are for the looks) */
  sellable: boolean
  /** coins for one full-size plant picked at the market's normal price */
  unit: number
  /** coins for the seed */
  seed: number
  /** the level at which the seed packet appears in the shop */
  level: number
  /** days from sowing until it can be picked */
  days: number
}

const spacingM = (p: Plant) => p.spacingCm / 100
/** very dense crops (a thousand to a square metre) would flood the garden with items, so they stay out of the game */
const MIN_SPACING_CM = 8

function economyOf(p: Plant): Omit<CropEconomy, 'level'> {
  const days = cycleDays(p)
  const rate = CATEGORY_RATE[p.category] ?? 0
  const sellable = p.yieldG > 0 && rate > 0 && p.spacingCm >= MIN_SPACING_CM && !p.regulated
  // a little extra for the long wait, so patience pays
  const unit = sellable ? COINS_PER_M2_DAY * rate * days * (1 + days / 500) * spacingM(p) ** 2 : 0
  const seed = sellable ? Math.max(0.1, Math.round(unit * 0.2 * 10) / 10) : Math.max(2, Math.round(spacingM(p) * 20))
  return { id: p.id, sellable, unit: Math.round(unit * 10) / 10, seed, days }
}

const crops = new Map<string, CropEconomy>()
{
  const base = plants.filter((p) => !p.regulated).map(economyOf)
  const sellable = base.filter((c) => c.sellable).sort((a, b) => a.days - b.days || a.unit - b.unit)
  const N = sellable.length
  sellable.forEach((c, i) => crops.set(c.id, { ...c, level: 1 + Math.floor((i / N) ** 1.3 * 19) }))
  for (const c of base) if (!c.sellable) crops.set(c.id, { ...c, level: 2 })
}

/** a plant not in the game's tables (regulated ones) is neither sold nor bought */
export const cropOf = (plantId: string | undefined): CropEconomy | undefined => (plantId ? crops.get(plantId) : undefined)
export const sellableCrops = () => [...crops.values()].filter((c) => c.sellable)

/* ------------------------------------------------------------------------------------------------ buildings and parts */

const THING_COST: Record<string, number> = {
  'pot-s': 30,
  'pot-m': 45,
  'pot-l': 70,
  'grow-bag': 40,
  planter: 80,
  'raised-bed': 150,
  'raised-bed-xl': 520,
  row: 100,
  'bato-bucket': 90,
  'dwc-bucket': 80,
  'nft-channel': 220,
  tower: 320,
  tank: 120,
  'rain-barrel': 90,
  tap: 40,
  'watering-can': 25,
  greenhouse: 1800,
  tent: 650,
  trellis: 60,
  'net-trellis': 45,
  path: 20,
  fence: 25,
  bench: 70,
}
const THING_LEVEL: Record<string, number> = {
  'pot-s': 1,
  'pot-m': 1,
  'raised-bed': 1,
  'watering-can': 1,
  path: 1,
  fence: 1,
  'grow-bag': 2,
  'pot-l': 2,
  planter: 2,
  tap: 2,
  bench: 2,
  row: 3,
  tank: 3,
  'rain-barrel': 3,
  trellis: 3,
  'net-trellis': 4,
  'raised-bed-xl': 5,
  tent: 6,
  'bato-bucket': 7,
  'dwc-bucket': 7,
  'nft-channel': 8,
  tower: 9,
  greenhouse: 10,
}

const SMART_COST: Record<string, number> = {
  'board-uno': 120,
  'board-esp32': 160,
  'board-pico': 140,
  'board-pi4': 450,
  'board-pi5': 600,
  'sensor-soil': 50,
  'sensor-dht22': 45,
  'sensor-sht45': 80,
  'sensor-light': 50,
  'sensor-float': 40,
  'sensor-level': 90,
  'sensor-ph': 180,
  'sensor-ec': 180,
  'sensor-watertemp': 60,
  'sensor-rain': 40,
  'pump-submersible': 90,
  'pump-inline': 140,
  'valve-solenoid': 110,
  'pump-air': 70,
  'light-bar': 260,
  'fan-tent': 80,
  'outlet-mains': 50,
  'relay-1ch': 40,
  'mosfet-driver': 30,
  'psu-12v': 90,
  'buck-5v': 40,
  enclosure: 60,
}
const SMART_GROUP_LEVEL: Record<string, number> = { boards: 3, sensors: 3, water: 4, lights: 6, air: 7, power: 3 }
const SMART_LEVEL: Record<string, number> = { 'board-esp32': 4, 'board-pico': 5, 'board-pi4': 8, 'board-pi5': 10, 'sensor-ph': 9, 'sensor-ec': 9, 'sensor-level': 6, 'sensor-watertemp': 7, 'sensor-sht45': 7 }

const PIPE_COST = 2

export interface Price {
  cost: number
  level: number
}

const AREA_STEP: Record<string, boolean> = { 'raised-bed': true, 'raised-bed-xl': true, planter: true, row: true, 'nft-channel': true, greenhouse: true, tent: true, trellis: true, 'net-trellis': true, path: true, fence: true, bench: true }

/** what one placed thing costs and the level it needs. Plants: the seed. Helper parts and unknown things are free. */
export function priceOf(it: Pick<Item, 'thing' | 'plantId' | 'w' | 'd'>): Price {
  if (it.thing === 'plant') {
    const c = cropOf(it.plantId)
    return c ? { cost: c.seed, level: c.level } : { cost: 0, level: 1 }
  }
  const smart = getSmart(it.thing)
  if (smart) {
    if (smart.helper) return { cost: 0, level: 1 }
    return { cost: SMART_COST[smart.id] ?? 60, level: SMART_LEVEL[smart.id] ?? SMART_GROUP_LEVEL[smart.group] ?? 3 }
  }
  const t = getThing(it.thing)
  if (!t) return { cost: 0, level: 1 }
  let cost = THING_COST[t.id] ?? 50
  // resized things cost by size, so a long row is not the price of a short one
  if (AREA_STEP[t.id] && (it.w || it.d)) {
    const k = ((it.w ?? t.size.w) * (it.d ?? t.size.d)) / (t.size.w * t.size.d)
    cost = Math.round(cost * Math.max(0.5, k))
  }
  return { cost, level: THING_LEVEL[t.id] ?? 1 }
}

export const pipeCost = () => PIPE_COST
/** selling a thing back returns this share of what it cost (plants and pipes are not returned) */
export const REFUND = 0.5

/* ------------------------------------------------------------------------------------------------ levels */

/** total XP needed to be at `level` */
export const xpForLevel = (level: number) => (level <= 1 ? 0 : Math.round(120 * (level - 1) ** 2.2))

export function levelOf(xp: number): number {
  let l = 1
  while (xp >= xpForLevel(l + 1)) l++
  return l
}

/* ------------------------------------------------------------------------------------------------ land */

/** every purchase makes the plot two metres wider and deeper; the price rises by a third each time and never stops */
export const LAND_STEP_M = 2
export const landCost = (bought: number, discount = 0) => Math.round(250 * 1.35 ** bought * (1 - discount))

/* ------------------------------------------------------------------------------------------------ the market */

/** how many plants of one crop the market takes before the price falls to half */
export const MARKET_DEPTH = 40
/** the share of what the market has taken that it forgets each game day */
export const MARKET_RECOVERY_PER_DAY = 0.08
export const demandMult = (heat: number) => 1 / (1 + Math.max(0, heat) / MARKET_DEPTH)

/* ------------------------------------------------------------------------------------------------ upgrades */

export type UpgradeId = 'crew' | 'replant' | 'stall' | 'seeds' | 'surveyor' | 'school' | 'storage'

export interface UpgradeDef {
  id: UpgradeId
  name: string
  blurb: string
  maxLevel: number
  /** the player level this appears at */
  level: number
  cost: (lvl: number) => number
  /** what one level does, for the label ("+8% sell price") */
  effect: (lvl: number) => string
}

export const UPGRADES: UpgradeDef[] = [
  {
    id: 'crew',
    name: 'Harvest crew',
    blurb: 'Pickers who walk the beds and pick everything ripe, then sell it at the stall.',
    maxLevel: 12,
    level: 3,
    cost: (l) => Math.round(220 * 1.7 ** l),
    effect: (l) => `${crewRate(l)} plants a day`,
  },
  {
    id: 'replant',
    name: 'Replanting crew',
    blurb: 'Sows the same seed again as soon as a spot is picked, and pays for the seed.',
    maxLevel: 1,
    level: 5,
    cost: () => 900,
    effect: (l) => (l ? 'on' : 'off'),
  },
  {
    id: 'stall',
    name: 'Market stall',
    blurb: 'A better stall, better prices.',
    maxLevel: 20,
    level: 2,
    cost: (l) => Math.round(150 * 1.8 ** l),
    effect: (l) => `+${l * 8}% sell price`,
  },
  {
    id: 'seeds',
    name: 'Seed club',
    blurb: 'Buy seed in bulk.',
    maxLevel: 8,
    level: 3,
    cost: (l) => Math.round(200 * 1.9 ** l),
    effect: (l) => `-${Math.min(60, l * 7)}% seed price`,
  },
  {
    id: 'surveyor',
    name: 'Land surveyor',
    blurb: 'Knows who is selling.',
    maxLevel: 8,
    level: 4,
    cost: (l) => Math.round(400 * 2 ** l),
    effect: (l) => `-${Math.min(60, l * 8)}% land price`,
  },
  {
    id: 'school',
    name: 'Garden school',
    blurb: 'Everything you pick teaches the farm something.',
    maxLevel: 10,
    level: 4,
    cost: (l) => Math.round(300 * 1.9 ** l),
    effect: (l) => `+${l * 10}% XP`,
  },
  {
    id: 'storage',
    name: 'Cold store',
    blurb: 'Hold crops back so the market forgets faster.',
    maxLevel: 10,
    level: 6,
    cost: (l) => Math.round(500 * 1.8 ** l),
    effect: (l) => `market forgets ${l * 15}% faster`,
  },
]

export const upgradeDef = (id: UpgradeId) => UPGRADES.find((u) => u.id === id) as UpgradeDef

/** plants a harvest crew of this level picks per game day */
export const crewRate = (lvl: number) => (lvl <= 0 ? 0 : Math.round(4 * lvl * 1.25 ** (lvl - 1)))
export const sellBonus = (stall: number) => 1 + 0.08 * stall
export const seedDiscount = (seeds: number) => Math.min(0.6, 0.07 * seeds)
export const landDiscount = (surveyor: number) => Math.min(0.6, 0.08 * surveyor)
export const xpBonus = (school: number) => 1 + 0.1 * school
export const recoveryBonus = (storage: number) => 1 + 0.15 * storage

/* ------------------------------------------------------------------------------------------------ contracts */

export interface Contract {
  id: string
  plantId: string
  /** plants to deliver */
  need: number
  have: number
  /** coins and XP when the last one arrives */
  reward: number
  xp: number
}

/** a small deterministic generator (the same seed gives the same contract) */
function rand(seed: number) {
  let t = (seed + 0x6d2b79f5) >>> 0
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/**
 * The next contract: a crop you can already grow, in an amount that grows with how many you have finished, paying
 * well over the market price. Contracts never run out, they get bigger.
 */
export function makeContract(seq: number, level: number, finished: number, avoid: string[] = []): Contract {
  const open = sellableCrops().filter((c) => c.level <= level && c.days <= 160)
  const pool = open.filter((c) => !avoid.includes(c.id))
  const list = pool.length ? pool : open
  const pick = list[Math.floor(rand(seq * 7 + 1) * list.length)] as CropEconomy
  const need = Math.max(3, Math.round((4 + finished * 1.6) * (0.7 + rand(seq * 13 + 5) * 0.6) * (pick.unit < 5 ? 2 : 1)))
  const reward = Math.round(need * pick.unit * 1.8 + 30 * level)
  const xp = Math.round(reward * 0.6)
  return { id: `c${seq}`, plantId: pick.id, need, have: 0, reward, xp }
}

export const plantName = (id: string) => getPlant(id)?.common ?? id
