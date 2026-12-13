/**
 * The game's state and the rules that change it. Plain data and pure functions (immer drafts), no React and no I/O, so
 * every rule is covered by a test. `store.ts` keeps one of these per garden and `loop.ts` feeds it the simulation.
 */
import { getPlant } from '@/catalog'
import {
  type Contract,
  cropOf,
  demandMult,
  landCost,
  landDiscount,
  levelOf,
  makeContract,
  MARKET_RECOVERY_PER_DAY,
  recoveryBonus,
  seedDiscount,
  sellBonus,
  START_COINS,
  START_DATE,
  type UpgradeId,
  upgradeDef,
  xpBonus,
} from './balance'

export const DAY_MS = 86_400_000

export interface GameState {
  v: 1
  gardenId: string
  coins: number
  xp: number
  /** all coins ever made from crops (goals read this) */
  earned: number
  /** game clock: the simulation's time, UTC ms. Kept here so the world resumes where it stopped */
  clock: number
  /** wall clock when last saved, for the offline catch-up */
  savedAt: number
  /** plots of land bought so far */
  land: number
  up: Partial<Record<UpgradeId, number>>
  /** how much of each crop the market has taken lately */
  heat: Record<string, number>
  /** crops sold, by crop */
  sold: Record<string, number>
  /** plants picked and sold, in all */
  picked: number
  contracts: Contract[]
  contractSeq: number
  contractsDone: number
  /** next goal in the guided chain */
  goal: number
  speed: number
  /** recent income: [game clock ms, coins] pairs of the last ~12 game days, for the "coins per day" gauge */
  recent: [number, number][]
}

export const GAME_SPEEDS = [
  { id: 21600, label: '6h/s' },
  { id: 86400, label: '1d/s' },
  { id: 259200, label: '3d/s' },
] as const
export const DEFAULT_SPEED = 86400

export function newGame(gardenId: string, startMs = START_DATE): GameState {
  const s: GameState = {
    v: 1,
    gardenId,
    coins: START_COINS,
    xp: 0,
    earned: 0,
    clock: startMs,
    savedAt: Date.now(),
    land: 0,
    up: {},
    heat: {},
    sold: {},
    picked: 0,
    contracts: [],
    contractSeq: 0,
    contractsDone: 0,
    goal: 0,
    speed: DEFAULT_SPEED,
    recent: [],
  }
  return s
}

export const levelNow = (s: GameState) => levelOf(s.xp)
export const upLevel = (s: GameState, id: UpgradeId) => s.up[id] ?? 0

/** coins for the seed of a crop right now (the seed club's discount applied) */
export function seedPrice(s: GameState, plantId: string): number {
  const c = cropOf(plantId)
  if (!c) return 0
  return Math.max(0, Math.round(c.seed * (1 - seedDiscount(upLevel(s, 'seeds'))) * 10) / 10)
}

/** what one plant picked at `fraction` of its full size would fetch today */
export function offerFor(s: GameState, plantId: string, fraction = 1): number {
  const c = cropOf(plantId)
  if (!c || !c.sellable) return 0
  return c.unit * Math.min(1.3, Math.max(0, fraction)) * demandMult(s.heat[plantId] ?? 0) * sellBonus(upLevel(s, 'stall'))
}

export interface Sale {
  coins: number
  xp: number
  /** a contract this sale finished */
  finished?: Contract
  levelUp?: number
}

/** keep the contract board three deep, and start with crops that need nothing special */
export function fillContracts(s: GameState, level = levelOf(s.xp)) {
  while (s.contracts.length < 3) {
    s.contractSeq++
    s.contracts.push(makeContract(s.contractSeq, level, s.contractsDone, s.contracts.map((c) => c.plantId)))
  }
}

/** sell `qty` identical plants, each `fraction` of full size. Returns the coins and what it set off. */
export function sell(s: GameState, plantId: string, fraction: number, qty = 1): Sale {
  const out: Sale = { coins: 0, xp: 0 }
  const before = levelOf(s.xp)
  for (let i = 0; i < qty; i++) {
    const v = offerFor(s, plantId, fraction)
    s.heat[plantId] = (s.heat[plantId] ?? 0) + 1
    s.coins += v
    s.earned += v
    out.coins += v
    const xp = v * xpBonus(upLevel(s, 'school'))
    s.xp += xp
    out.xp += xp
    s.picked++
    s.sold[plantId] = (s.sold[plantId] ?? 0) + 1
    s.recent.push([s.clock, v])
    const k = s.contracts.find((c) => c.plantId === plantId && c.have < c.need)
    if (k) {
      k.have++
      if (k.have >= k.need) out.finished = k
    }
  }
  if (s.recent.length > 400) s.recent = s.recent.slice(-300)
  const done = out.finished
  if (done) {
    s.contracts = s.contracts.filter((c) => c.id !== done.id)
    s.contractsDone++
    s.coins += done.reward
    s.earned += done.reward
    s.xp += done.xp
    out.coins += done.reward
    out.xp += done.xp
    fillContracts(s)
  }
  const after = levelOf(s.xp)
  if (after > before) out.levelUp = after
  return out
}

/** let the market forget: heat falls by a share every game day */
export function advance(s: GameState, clock: number) {
  if (clock <= s.clock) return
  const days = (clock - s.clock) / DAY_MS
  s.clock = clock
  const keep = Math.exp(-MARKET_RECOVERY_PER_DAY * recoveryBonus(upLevel(s, 'storage')) * days)
  for (const k of Object.keys(s.heat)) {
    const h = (s.heat[k] ?? 0) * keep
    if (h < 0.05) delete s.heat[k]
    else s.heat[k] = h
  }
  const cut = clock - 12 * DAY_MS
  if (s.recent.length && (s.recent[0] as [number, number])[0] < cut) s.recent = s.recent.filter((r) => r[0] >= cut)
}

/** coins per game day over the last few days */
export function incomePerDay(s: GameState): number {
  if (!s.recent.length) return 0
  const first = (s.recent[0] as [number, number])[0]
  const span = Math.max(3, Math.min(12, (s.clock - first) / DAY_MS))
  return s.recent.reduce((a, r) => a + r[1], 0) / span
}

export const nextUpgradeCost = (s: GameState, id: UpgradeId) => {
  const d = upgradeDef(id)
  const l = upLevel(s, id)
  return l >= d.maxLevel ? undefined : d.cost(l)
}

export function buyUpgrade(s: GameState, id: UpgradeId): string | undefined {
  const d = upgradeDef(id)
  if (levelOf(s.xp) < d.level) return `${d.name} unlocks at level ${d.level}`
  const cost = nextUpgradeCost(s, id)
  if (cost === undefined) return `${d.name} is at its top level`
  if (s.coins < cost) return `Need ${Math.ceil(cost - s.coins)} more coins`
  s.coins -= cost
  s.up[id] = upLevel(s, id) + 1
  return undefined
}

export const landPrice = (s: GameState) => landCost(s.land, landDiscount(upLevel(s, 'surveyor')))

export function plantName(id: string) {
  return getPlant(id)?.common ?? id
}
