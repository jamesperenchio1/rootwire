/**
 * Starter kits: one tap adds the right smart parts, each in the place it belongs, and records the
 * goal in `garden.intents`. Kits are small lists of steps so new ones are easy to add: write a
 * function that takes a draft garden and a target item id, use `put*` helpers, return a KitResult.
 * Each kit also wires its board with the auto-wirer (src/lib/wiring); the pump-to-bed pipe is laid by pipes.connectPipe.
 */
import { getSmart } from '@/catalog/smart'
import { getThing } from '@/catalog/things'
import { type Garden, type Item, uid } from '@/model/garden'
import { sizeOf, tankLitres, worldPos } from './layout'
import type { Day } from './climate'
import { areaM2, waterPlan } from './schedule'
import { freeGroundNear, itemsFor, validSpots } from './mount'
import { connectPipe } from './pipes'
import { autowireGarden } from './wiring/apply'

export type KitId = 'auto-water' | 'light' | 'watch-tank'

export interface KitResult {
  ok: boolean
  /** plain-words summary for the toast */
  say: string
  /** ids of everything the kit added */
  added: string[]
}

export interface KitInfo {
  id: KitId
  label: string
  hint: string
  /** which things the button appears on */
  applies: (thing: string) => boolean
}

const isSoil = (t: string) => !!getThing(t)?.holdsPlants && !['dwc-bucket', 'tower', 'nft-channel'].includes(t)
export const KITS: KitInfo[] = [
  { id: 'auto-water', label: 'Auto-water this bed', hint: 'A tank, a pump, a soil sensor and a brain in a box', applies: isSoil },
  { id: 'light', label: 'Light this', hint: 'A grow light, a relay and a brain in a box', applies: (t) => isSoil(t) || t === 'tent' },
  { id: 'watch-tank', label: 'Watch my tank', hint: 'A level sensor, a float switch and a brain in a box', applies: (t) => t === 'tank' || t === 'rain-barrel' },
]
export const kitsFor = (thing: string) => KITS.filter((k) => k.applies(thing))

const round3 = (n: number) => Math.round(n * 1000) / 1000
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z)

/** put a smart part in a specific host (a spot whose parent is that host), if one is free */
function putIn(g: Garden, smartId: string, host: Item, added: string[]): Item | undefined {
  const spot = validSpots(g, smartId).find((s) => s.parent === host.id)
  if (!spot) return undefined
  const items = itemsFor(smartId, spot)
  g.items.push(...items)
  added.push(...items.map((i) => i.id))
  return items[items.length - 1]
}

/** a weatherproof box near a point: reuse one within 3 m that has room, else add one */
function boxNear(g: Garden, x: number, z: number, added: string[]): Item | undefined {
  const near = g.items.filter((i) => !i.parent && i.thing === 'enclosure' && dist(i, { x, z }) < 3)
  for (const b of near.sort((a, c) => dist(a, { x, z }) - dist(c, { x, z })))
    if (validSpots(g, 'board-esp32').some((s) => s.parent === b.id) && validSpots(g, 'relay-1ch').some((s) => s.parent === b.id)) return b
  const size = getSmart('enclosure')?.size ?? { w: 0.32, d: 0.22 }
  const at = freeGroundNear(g, size, x, z)
  if (!at) return undefined
  const box: Item = { id: uid('s'), thing: 'enclosure', x: at.x, z: at.z, rot: 0 }
  g.items.push(box)
  added.push(box.id)
  return box
}

/** real tank sizes, litres */
export const TANK_SIZES = [60, 120, 200, 500, 1000]
/** a mild, ordinary growing day: how much water a bed loses */
const TYPICAL_ET0_MM = 4.5
/** the tank should last this many days with no refill */
const TANK_DAYS = 7
/** a new tank starts 70% full (the simulator default) */
const TANK_FILL = 0.7

/** litres a bed or pot uses on a typical day (FAO-56 plan when it has plants, else a guess for a half-planted bed) */
export function dailyNeedL(g: Garden, bed: Item): number {
  const day: Day = { date: new Date().toISOString().slice(0, 10), tMax: 24, tMin: 12, rainMm: 0, rainChance: 0, et0Mm: TYPICAL_ET0_MM, uvMax: 6, code: 0 }
  try {
    const plan = waterPlan(g, [day], new Date()).find((p) => p.itemId === bed.id)
    if (plan && plan.dailyL > 0) return plan.dailyL
  } catch {
    /* a plant the catalogue does not know: use the guess below */
  }
  const pot = !!getThing(bed.thing)?.round || bed.thing === 'planter'
  return TYPICAL_ET0_MM * 0.8 * areaM2(bed) * (pot ? 1.15 : 1)
}

/** the smallest real tank that lasts a week for this bed */
export function tankSizeFor(g: Garden, bed: Item): number {
  const need = (dailyNeedL(g, bed) * TANK_DAYS) / TANK_FILL
  return TANK_SIZES.find((s) => s >= need) ?? (TANK_SIZES[TANK_SIZES.length - 1] as number)
}

function tankNear(g: Garden, x: number, z: number, added: string[], bedHalfD: number, litres = 60): Item | undefined {
  const near = g.items.filter((i) => !i.parent && (i.thing === 'tank' || i.thing === 'rain-barrel') && dist(i, { x, z }) < 3)
  const existing = near.sort((a, b) => dist(a, { x, z }) - dist(b, { x, z }))[0]
  if (existing) return existing
  const t = getThing('tank')
  if (!t) return undefined
  // a bigger tank is the same shape, scaled up (volume grows with the cube)
  const k = Math.cbrt(litres / (t.capacityL ?? 60))
  const size = { w: t.size.w * k, d: t.size.d * k, h: t.size.h * k }
  const at = freeGroundNear(g, size, x, z + bedHalfD + 0.5 + size.d / 2)
  if (!at) return undefined
  const tank: Item = { id: uid('t'), thing: 'tank', x: at.x, z: at.z, rot: 0, look: 'clear', ...(k === 1 ? {} : { w: round3(size.w), d: round3(size.d), h: round3(size.h) }) }
  g.items.push(tank)
  added.push(tank.id)
  return tank
}

/** the board already in a box, or a new one */
function boardIn(g: Garden, box: Item, added: string[]): Item | undefined {
  return g.items.find((i) => i.parent === box.id && getSmart(i.thing)?.isBoard) ?? putIn(g, 'board-esp32', box, added)
}

/** wire the board with the auto-wirer; returns a short phrase for the toast */
function wireBoard(g: Garden, board: Item | undefined, added: string[]): string {
  if (!board) return ''
  const r = autowireGarden(g, board.id)
  added.push(...r.added)
  return r.problems.length ? ' (some wiring needs a look: open the wiring bench)' : ', all wired up'
}

const record = (g: Garden, kind: string, target: string, added: string[]) => {
  g.intents = [...(g.intents ?? []), { id: uid('k'), kind, target, items: added, at: new Date().toISOString() }]
}
const nameOf = (it: Item) => it.label ?? getThing(it.thing)?.name.toLowerCase() ?? 'it'

function autoWater(g: Garden, bed: Item): KitResult {
  const added: string[] = []
  const w = worldPos(g, bed)
  const tank = tankNear(g, w.x, w.z, added, sizeOf(bed).d / 2, tankSizeFor(g, bed))
  if (!tank) return { ok: false, say: 'There’s no room for a tank next to it. Make some space and try again.', added }
  const pump = g.items.find((i) => i.parent === tank.id && i.thing === 'pump-submersible') ?? putIn(g, 'pump-submersible', tank, added)
  if (!pump) return { ok: false, say: 'The tank is too small for a pump. Use a bigger tank.', added }
  putIn(g, 'sensor-soil', bed, added)
  const box = boxNear(g, w.x, w.z, added)
  let boxed = false
  let board: Item | undefined
  if (box) {
    board = boardIn(g, box, added)
    boxed = !!board && !!putIn(g, 'relay-1ch', box, added)
  }
  let piped = false
  if (!g.pipes.some((p) => p.from.item === pump.id && p.to.item === bed.id)) {
    try {
      connectPipe(g, { item: pump.id, port: 'out', x: 0, z: 0 }, { item: bed.id, x: 0, z: 0 })
      piped = true
    } catch {
      piped = false
    }
  }
  g.watering = 'auto'
  const wired = boxed ? wireBoard(g, board, added) : ''
  record(g, 'auto-water', bed.id, added)
  const litres = tankLitres(tank)
  const bits = [`a ${litres} litre tank with a pump at the bottom`, 'a soil sensor', boxed ? 'a box with a brain board and a relay' : undefined, piped ? 'a pipe to the bed' : undefined].filter(Boolean)
  return { ok: true, say: `Auto-watering ${nameOf(bed)}: added ${bits.join(', ')}${wired}.`, added }
}

function lightKit(g: Garden, target: Item): KitResult {
  const added: string[] = []
  const w = worldPos(g, target)
  const light = putIn(g, 'light-bar', target, added)
  if (!light) return { ok: false, say: 'There’s no room to hang a light there.', added }
  const box = boxNear(g, w.x, w.z, added)
  let boxed = false
  let board: Item | undefined
  if (box) {
    board = boardIn(g, box, added)
    boxed = !!board && !!putIn(g, 'relay-1ch', box, added)
  }
  const wired = boxed ? wireBoard(g, board, added) : ''
  record(g, 'light', target.id, added)
  return { ok: true, say: `Light for ${nameOf(target)}: added a grow light${boxed ? ', a relay and a brain board in a box' : ''}${wired}.`, added }
}

function watchTank(g: Garden, tank: Item): KitResult {
  const added: string[] = []
  const w = worldPos(g, tank)
  const level = tank.thing === 'tank' || tank.thing === 'rain-barrel' ? putIn(g, 'sensor-level', tank, added) : undefined
  const float = putIn(g, 'sensor-float', tank, added)
  if (!level && !float) return { ok: false, say: 'The sensors are already on this tank.', added }
  const box = boxNear(g, w.x, w.z, added)
  let board: Item | undefined
  if (box) board = boardIn(g, box, added)
  const wired = board ? wireBoard(g, board, added) : ''
  record(g, 'watch-tank', tank.id, added)
  return { ok: true, say: `Watching ${nameOf(tank)}: added a level sensor, a float switch${board ? ' and a brain board' : ''}${wired}.`, added }
}

/** run a kit on a draft garden (call inside `edit`) */
export function applyKit(g: Garden, kit: KitId, targetId: string): KitResult {
  const target = g.items.find((i) => i.id === targetId)
  if (!target) return { ok: false, say: 'I can’t find that anymore.', added: [] }
  switch (kit) {
    case 'auto-water':
      return autoWater(g, target)
    case 'light':
      return lightKit(g, target)
    case 'watch-tank':
      return watchTank(g, target)
  }
}
