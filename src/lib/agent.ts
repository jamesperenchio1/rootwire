/**
 * The garden agent's hands: structured actions that edit the real garden, and a small parser that turns
 * plain requests ("put a pump here", "two lights in this tent") into those actions.
 *
 * The actions are the whole contract. A language model can emit them as JSON and `runActions` will apply them
 * just the same; the parser here is the offline path so the assistant works with no account or network.
 * Every call runs against one draft inside a single `edit()`, so one request is one undo step, and every
 * request finishes with `validateGarden` so the answer says what is still wrong, in plain words.
 */
import { plants } from '@/catalog'
import { getSmart, smartParts } from '@/catalog/smart'
import { getThing, things } from '@/catalog/things'
import type { Garden, Item } from '@/model/garden'
import { uid } from '@/model/garden'
import { kindOf, nounOf } from './domain'
import { applyKit } from './kits'
import { clampToPlot, fillContainer, removeItem, sizeOf, worldPos } from './layout'
import { freeGroundNear, itemsFor, validSpots } from './mount'
import { connectPipe } from './pipes'
import { getQuickStart, QUICKSTARTS } from './quickstart'
import { type Training, tiePlants } from './support'
import { hydroMethodIds } from '@/catalog/hydroSystems'
import { type HydroConfig, hydroDefaults, hydroFit, hydroGardenItems, hydroPlan, hydroSpot } from './hydro'
import { buildTent, TENT_METHODS, type TentConfig, tentDefaults, tentFit, tentSpot } from './tent'
import { validateGarden } from './validate'
import { autowireGarden } from './wiring/apply'
import { isBoardItem } from './wiring/circuit'

export type Action =
  | { type: 'ADD_OBJECT'; thing: string; target?: string; count?: number; x?: number; z?: number }
  | { type: 'REMOVE_OBJECT'; id: string }
  | { type: 'MOVE_OBJECT'; id: string; x: number; z: number }
  | { type: 'ROTATE_OBJECT'; id: string; rot: number }
  | { type: 'CONNECT_OBJECTS'; from: string; to: string }
  | { type: 'ADD_PUMP'; target?: string }
  | { type: 'ADD_LIGHT'; target?: string; count?: number }
  | { type: 'ADD_PLANT'; plantId: string; target?: string }
  | { type: 'ADD_TRELLIS'; target?: string; net?: boolean; training?: Training }
  | { type: 'AUTOMATE_WATERING'; target: string }
  | { type: 'BUILD_TENT'; config: Partial<TentConfig> }
  | { type: 'BUILD_HYDRO'; method: string; config: Partial<HydroConfig> }
  | { type: 'QUICK_START'; id: string }
  | { type: 'RESIZE_OBJECT'; id: string; w?: number; d?: number; h?: number; scale?: number }
  | { type: 'VALIDATE_SYSTEM' }

export interface ActionResult {
  ok: boolean
  say: string
  added: string[]
}

const fail = (say: string): ActionResult => ({ ok: false, say, added: [] })
const label = (it: Item) => it.label ?? getSmart(it.thing)?.name ?? getThing(it.thing)?.name ?? 'item'
const find = (g: Garden, id?: string) => (id ? g.items.find((i) => i.id === id) : undefined)

/** put `count` smart parts where they belong, preferring the target as their host */
export function putSmart(g: Garden, smartId: string, count: number, target?: Item): { added: string[]; short: string } {
  const added: string[] = []
  for (let n = 0; n < count; n++) {
    const spots = validSpots(g, smartId)
    const spot = (target && spots.find((s) => s.parent === target.id)) || spots[0]
    if (!spot) return { added, short: added.length < count ? `There was no room for ${count - added.length} more ${getSmart(smartId)?.name.toLowerCase()}.` : '' }
    const items = itemsFor(smartId, spot)
    g.items.push(...items)
    added.push(...items.map((i) => i.id))
  }
  return { added, short: '' }
}

/** wire everything the nearest board looks after (no board: say so rather than invent one) */
export function wireUp(g: Garden): string {
  const boards = g.items.filter(isBoardItem)
  if (!boards.length) return 'There is no controller board yet, so nothing is wired.'
  const notes: string[] = []
  for (const b of boards) {
    const r = autowireGarden(g, b.id)
    notes.push(...r.problems)
  }
  return notes.join(' ')
}

export function runAction(g: Garden, a: Action): ActionResult {
  switch (a.type) {
    case 'ADD_OBJECT': {
      const count = Math.max(1, Math.min(50, a.count ?? 1))
      const target = find(g, a.target)
      if (getSmart(a.thing)) {
        const r = putSmart(g, a.thing, count, target)
        if (!r.added.length) return fail(r.short || 'There is nowhere that part can go yet.')
        return { ok: true, say: `Added ${count} ${getSmart(a.thing)?.name.toLowerCase()}${count > 1 ? 's' : ''}. ${r.short}`.trim(), added: r.added }
      }
      const t = getThing(a.thing)
      if (!t) return fail(`I don’t know what “${a.thing}” is.`)
      const added: string[] = []
      for (let n = 0; n < count; n++) {
        const at = target ? worldPos(g, target) : { x: a.x ?? 0, z: a.z ?? 0 }
        const free = freeGroundNear(g, t.size, at.x + (target ? sizeOf(target).w / 2 + t.size.w : 0), at.z)
        if (!free) return fail('There is no free ground left for that.')
        const it: Item = { id: uid('t'), thing: a.thing, x: free.x, z: free.z, rot: 0 }
        clampToPlot(g, it)
        g.items.push(it)
        added.push(it.id)
      }
      return { ok: true, say: `Added ${count} ${t.name.toLowerCase()}${count > 1 ? 's' : ''}.`, added }
    }
    case 'REMOVE_OBJECT': {
      const it = find(g, a.id)
      if (!it) return fail('I can’t find that anymore.')
      removeItem(g, a.id)
      g.pipes = g.pipes.filter((p) => p.from.item !== a.id && p.to.item !== a.id)
      return { ok: true, say: `Removed ${label(it).toLowerCase()}.`, added: [] }
    }
    case 'MOVE_OBJECT': {
      const it = find(g, a.id)
      if (!it) return fail('I can’t find that anymore.')
      if (it.parent) return fail(`${label(it)} lives inside something else, so drag it from there.`)
      it.x = a.x
      it.z = a.z
      clampToPlot(g, it)
      return { ok: true, say: `Moved ${label(it).toLowerCase()}.`, added: [] }
    }
    case 'ROTATE_OBJECT': {
      const it = find(g, a.id)
      if (!it) return fail('I can’t find that anymore.')
      it.rot = a.rot
      return { ok: true, say: `Turned ${label(it).toLowerCase()}.`, added: [] }
    }
    case 'CONNECT_OBJECTS': {
      const from = find(g, a.from)
      const to = find(g, a.to)
      if (!from || !to) return fail('I can’t find one of those anymore.')
      const fk = kindOf(from.thing)
      const tk = kindOf(to.thing)
      const source = ['pump', 'reservoir', 'water-source', 'valve'].includes(fk)
      const sink = ['pump', 'reservoir', 'bed', 'container', 'hydro-channel', 'valve'].includes(tk)
      if (!source || !sink) return fail(`Water can’t run from a ${nounOf(from.thing)} to a ${nounOf(to.thing)}.`)
      const pipe = connectPipe(g, { item: from.id, x: 0, z: 0 }, { item: to.id, x: 0, z: 0 })
      g.pipes.push(pipe)
      return { ok: true, say: `Piped ${label(from).toLowerCase()} to ${label(to).toLowerCase()}.`, added: [pipe.id] }
    }
    case 'ADD_PUMP': {
      const t = find(g, a.target)
      if (t && ['bed', 'container'].includes(kindOf(t.thing))) return runAction(g, { type: 'AUTOMATE_WATERING', target: t.id })
      const tank = t && kindOf(t.thing) === 'reservoir' ? t : g.items.find((i) => kindOf(i.thing) === 'reservoir')
      if (!tank) return fail('A pump needs water to pump. Add a water tank first, or tell me which bed to water.')
      const r = putSmart(g, 'pump-submersible', 1, tank)
      if (!r.added.length) return fail(r.short || 'There is no room for a pump in that tank.')
      const wiring = wireUp(g)
      return { ok: true, say: `Put a pump in ${label(tank).toLowerCase()}. ${wiring}`.trim(), added: r.added }
    }
    case 'ADD_LIGHT': {
      const t = find(g, a.target)
      const count = Math.max(1, Math.min(12, a.count ?? 1))
      const hadBoard = g.items.some(isBoardItem)
      if (!hadBoard && t) {
        const k = applyKit(g, 'light', t.id)
        if (!k.ok) return fail(k.say)
        const more = count > 1 ? putSmart(g, 'light-bar', count - 1, t) : { added: [], short: '' }
        const wiring = wireUp(g)
        return { ok: true, say: `${k.say} ${count > 1 ? `Added ${more.added.length} more light${more.added.length === 1 ? '' : 's'}. ` : ''}${wiring}`.trim(), added: [...k.added, ...more.added] }
      }
      const r = putSmart(g, 'light-bar', count, t)
      if (!r.added.length) return fail(r.short || 'A grow light hangs over plants or in a tent. Add one of those first.')
      return { ok: true, say: `Added ${r.added.length} light${r.added.length === 1 ? '' : 's'}. ${r.short} ${wireUp(g)}`.replace(/\s+/g, ' ').trim(), added: r.added }
    }
    case 'ADD_PLANT': {
      const t = find(g, a.target)
      if (!t) return fail('Tell me which bed, pot or bucket to plant in (select one first).')
      if (!getThing(t.thing)?.holdsPlants) return fail(`You can’t plant in a ${nounOf(t.thing)}.`)
      const n = fillContainer(g, t, a.plantId, new Date().toISOString())
      return n > 0 ? { ok: true, say: `Planted ${n} in ${label(t).toLowerCase()}.`, added: [] } : fail(`There’s no room for more in ${label(t).toLowerCase()}.`)
    }
    case 'ADD_TRELLIS': {
      const t = find(g, a.target)
      if (!t || !getThing(t.thing)?.holdsPlants) return fail('Which bed or pot should the trellis go beside? Select it first.')
      const w = worldPos(g, t)
      const sz = sizeOf(t)
      const thing = a.net ? 'net-trellis' : 'trellis'
      const long = sz.w >= sz.d
      // along the back (-z) edge of the bed, as wide as the bed, turned with it
      const off = (long ? sz.d : sz.w) / 2 + 0.06
      const c = Math.cos(w.rot)
      const sn = Math.sin(w.rot)
      const lx = long ? 0 : -off
      const lz = long ? -off : 0
      const it: Item = { id: uid('t'), thing, x: Math.round((w.x + lx * c + lz * sn) * 100) / 100, z: Math.round((w.z - lx * sn + lz * c) * 100) / 100, rot: w.rot + (long ? 0 : Math.PI / 2), w: Math.max(0.6, long ? sz.w : sz.d) }
      g.items.push(it)
      const n = tiePlants(g, it.id, a.training ?? (a.net ? 'scrog' : 'vertical'))
      return { ok: true, say: `Put a ${a.net ? 'net trellis' : 'trellis'} behind ${label(t).toLowerCase()}${n ? ` and tied ${n} plant${n === 1 ? '' : 's'} to it` : ''}.`, added: [it.id] }
    }
    case 'AUTOMATE_WATERING': {
      const t = find(g, a.target)
      if (!t) return fail('Select the bed you want watered first.')
      const k = applyKit(g, 'auto-water', t.id)
      return { ok: k.ok, say: k.say, added: k.added }
    }
    case 'BUILD_TENT': {
      const c = { ...tentDefaults(), ...a.config }
      const at = tentSpot(g, c)
      if (!at) return fail(tentFit(c)[0] ?? 'There is no room for that tent in this garden.')
      const r = buildTent(g, c, at)
      if (!r.ok) return fail(r.reason ?? 'That tent does not fit.')
      const bits = [`${c.plants} plant${c.plants === 1 ? '' : 's'}`, `${c.lights} light${c.lights === 1 ? '' : 's'}`, `${c.fans} fan${c.fans === 1 ? '' : 's'}`, TENT_METHODS.find((m) => m.id === c.method)?.label ?? c.method]
      if (c.trellis) bits.push('a trellis net')
      if (c.airSensor) bits.push('a climate sensor')
      return { ok: true, say: `Built a ${c.size} m grow tent with ${bits.join(', ')}, and wired it. ${r.notes.join(' ')}`.trim(), added: r.ids }
    }
    case 'BUILD_HYDRO': {
      const c = { ...hydroDefaults(a.method), ...a.config, method: a.method }
      const at = hydroSpot(g, c)
      if (!at) return fail(hydroFit(c).warnings[0] ?? 'There is no free spot that size in this space. Try fewer sites or a bigger space.')
      const placed = hydroGardenItems(g, c, at)
      if (!placed.ok) return fail(placed.reason ?? 'That build does not fit here.')
      g.items.push(...placed.items)
      g.pipes.push(...placed.pipes)
      return { ok: true, say: `Built ${c.sites} sites of ${hydroPlan(c).name.toLowerCase()}: ${placed.items.length} parts and ${placed.pipes.length} pipe runs.`, added: placed.items.map((i) => i.id) }
    }
    case 'QUICK_START': {
      const q = getQuickStart(a.id)
      if (!q) return fail('I don’t know that setup.')
      const r = q.build(g)
      return { ok: r.ok, say: r.say, added: [] }
    }
    case 'RESIZE_OBJECT': {
      const it = find(g, a.id)
      if (!it) return fail('I can’t find that anymore.')
      const t = getThing(it.thing)
      if (!t?.resizable) return fail(`${label(it)} cannot be resized.`)
      const sz = sizeOf(it)
      const k = a.scale ?? 1
      const max = t.group === 'structures' ? 20 : 5
      it.w = Math.min(max, Math.max(0.1, a.w ?? sz.w * k))
      it.d = Math.min(max, Math.max(0.1, a.d ?? sz.d * k))
      if (a.h || a.scale) it.h = Math.min(max, Math.max(0.1, a.h ?? sz.h * (it.thing === 'tent' ? 1 : k)))
      clampToPlot(g, it)
      return { ok: true, say: `${label(it)} is now ${it.w.toFixed(1)} × ${it.d.toFixed(1)} m.`, added: [] }
    }
    case 'VALIDATE_SYSTEM':
      return { ok: true, say: '', added: [] }
  }
}

export interface AgentReport {
  ok: boolean
  /** what was done, then what is still wrong, in plain words */
  say: string
  added: string[]
}

/** run the actions on a draft garden, then check the whole garden and say what is still off */
export function runActions(g: Garden, actions: Action[]): AgentReport {
  const lines: string[] = []
  const added: string[] = []
  let ok = actions.length > 0
  for (const a of actions) {
    const r = runAction(g, a)
    if (r.say) lines.push(r.say)
    added.push(...r.added)
    if (!r.ok) ok = false
  }
  const found = validateGarden(g)
  const bad = found.filter((f) => f.level !== 'ok')
  if (bad.length) lines.push(`Heads up: ${bad.slice(0, 4).map((f) => f.title).join(' ')}${bad.length > 4 ? ` (and ${bad.length - 4} more)` : ''}`)
  else if (actions.some((a) => a.type !== 'VALIDATE_SYSTEM') || found.length) lines.push('I checked the garden and nothing looks wrong.')
  return { ok, say: lines.join(' '), added }
}

/* ------------------------------------------------------------------ plain-words parser */

const NUM: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }
const countIn = (s: string): number => {
  const m = s.match(/\b(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten)\b/)
  return m ? (m[1] && /^\d+$/.test(m[1]) ? Number(m[1]) : (NUM[m[1] ?? ''] ?? 1)) : 1
}

export interface ParseContext {
  garden: Garden
  selected?: string
}

/** the thing "here / this / it" means: the selection, else the only likely candidate */
function referent(ctx: ParseContext, want: string[]): Item | undefined {
  const sel = ctx.selected ? find(ctx.garden, ctx.selected) : undefined
  if (sel && (!want.length || want.includes(kindOf(sel.thing)) || sel.thing === 'tent')) return sel
  const c = ctx.garden.items.filter((i) => !i.parent && (want.includes(kindOf(i.thing)) || i.thing === 'tent'))
  return c.length === 1 ? c[0] : sel
}

/** turn a request into actions; an empty list plus `reply` when it was not understood */
export function parseRequest(text: string, ctx: ParseContext): { actions: Action[]; reply?: string } {
  const t = text.toLowerCase().trim()
  if (!t) return { actions: [] }
  const sel = ctx.selected ? find(ctx.garden, ctx.selected) : undefined
  // a whole tent in one sentence: "a 4x4 grow tent with 4 plants, two lights, DWC, a trellis, a fan and sensors"
  if (/\btent\b/.test(t) && /\b(want|build|make|create|set ?up|add|need|give me|get)\b/.test(t) && !/\b(this|selected)\b.*\btent\b/.test(t)) return { actions: [{ type: 'BUILD_TENT', config: parseTent(t) }] }
  const quick = QUICKSTARTS.find((q) => t.includes(q.name.toLowerCase()) || (/quick ?start|starter|template/.test(t) && q.id.split('-').every((w) => t.includes(w))))
  if (quick) return { actions: [{ type: 'QUICK_START', id: quick.id }] }
  if (/\b(bigger|larger|huge|enormous|smaller|tiny|shrink|grow|enlarge|resize)\b/.test(t) && sel && getThing(sel.thing)?.resizable) {
    const k = /\b(huge|enormous)\b/.test(t) ? 2 : /\b(smaller|tiny|shrink)\b/.test(t) ? 0.6 : 1.5
    return { actions: [{ type: 'RESIZE_OBJECT', id: sel.id, scale: k }] }
  }
  if (/\b(check|validate|verify|is (it|this|my garden) (ok|okay|working|right|valid)|what'?s wrong|any problems)\b/.test(t)) return { actions: [{ type: 'VALIDATE_SYSTEM' }] }

  if (/\b(delete|remove|get rid of)\b/.test(t) && /\b(this|it|selected)\b/.test(t)) return sel ? { actions: [{ type: 'REMOVE_OBJECT', id: sel.id }] } : { actions: [], reply: 'Select what you want removed first.' }

  if (/\b(trellis|net|scrog|climb)/.test(t)) {
    const bed = referent(ctx, ['bed', 'container'])
    return bed ? { actions: [{ type: 'ADD_TRELLIS', target: bed.id, net: /\b(net|scrog)/.test(t) }] } : { actions: [], reply: 'Which bed or pot is it for? Select it first.' }
  }
  if (/\b(automat|auto[- ]?water|water(ing)? system|irrigat)/.test(t)) {
    const bed = referent(ctx, ['bed', 'container'])
    return bed ? { actions: [{ type: 'AUTOMATE_WATERING', target: bed.id }] } : { actions: [], reply: 'Which bed or pot should I water? Select it and ask again.' }
  }
  if (/\bpumps?\b/.test(t)) {
    const target = referent(ctx, ['reservoir', 'bed', 'container'])
    return { actions: Array.from({ length: Math.min(countIn(t), 4) }, () => ({ type: 'ADD_PUMP', target: target?.id }) as Action) }
  }
  if (/\b(lights?|lamps?)\b/.test(t)) {
    const target = referent(ctx, ['bed', 'container'])
    return target ? { actions: [{ type: 'ADD_LIGHT', target: target.id, count: countIn(t) }] } : { actions: [], reply: 'Where should the light go? Select a grow tent, bed or pot first.' }
  }
  // "add a tank", "add 2 raised beds", "add a relay"...
  const add = t.match(/\b(?:add|put|place|build|create)\b(.*)/)
  if (add) {
    const rest = add[1] ?? ''
    const part = smartParts.find((p) => !p.helper && rest.includes(p.name.toLowerCase()))
    const thing = things.find((th) => rest.includes(th.name.toLowerCase()) || rest.includes(th.id.replace(/-/g, ' ')))
    const plant = plants.find((p) => rest.includes(p.common.toLowerCase()))
    if (plant) {
      const bed = referent(ctx, ['bed', 'container'])
      return bed ? { actions: [{ type: 'ADD_PLANT', plantId: plant.id, target: bed.id }] } : { actions: [], reply: `Which bed or pot should the ${plant.common.toLowerCase()} go in? Select it first.` }
    }
    const pick = part?.id ?? thing?.id
    if (pick) return { actions: [{ type: 'ADD_OBJECT', thing: pick, count: countIn(rest), target: sel?.id }] }
  }
  return { actions: [], reply: 'I didn’t catch that. Try “add a pump here”, “two lights in this tent”, “automate watering for this bed”, “add a water tank” or “check my garden”.' }
}

/** pull a tent setup out of a sentence; anything not mentioned keeps its default */
export function parseTent(t: string): Partial<TentConfig> {
  const c: Partial<TentConfig> = {}
  const dim = t.match(/(\d+(?:\.\d+)?)\s*(?:x|×|by)\s*\d+(?:\.\d+)?\s*(ft|feet|foot|m|metres?|meters?)?/)
  if (dim) {
    const n = Number(dim[1])
    const feet = /ft|feet|foot/.test(dim[2] ?? '') || (!dim[2] && n >= 2.5)
    c.size = Math.round((feet ? n * 0.3048 : n) * 10) / 10
  }
  const num = (re: RegExp) => {
    const m = t.match(re)
    return m ? countIn(m[1] ?? '') : undefined
  }
  const plants = num(/\b(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:\w+\s+)?(?:plants?|buckets?|pots?)\b/)
  if (plants) c.plants = plants
  const lights = num(/\b(\d+|a|an|one|two|three|four|five|six)\s+(?:\w+\s+)?(?:lights?|lamps?)\b/)
  if (lights !== undefined) c.lights = lights
  const fans = num(/\b(\d+|a|an|one|two|three|four)\s+(?:\w+\s+)?fans?\b/)
  if (fans !== undefined) c.fans = fans
  if (/\bno fans?\b/.test(t)) c.fans = 0
  if (/\bdwc|deep water|water culture\b/.test(t)) c.method = 'dwc'
  if (/\bbato|dutch\b/.test(t)) c.method = 'dutch-bucket'
  if (/\bsoil|pots? of soil\b/.test(t)) c.method = 'soil-container'
  if (/\bkratky\b/.test(t)) c.method = 'kratky'
  if (/\btrellis|net\b|scrog/.test(t)) c.trellis = true
  if (/\b(temperature|humidity|climate|sensors?)\b/.test(t)) c.airSensor = true
  if (/\b(water level|level sensor)\b/.test(t)) c.waterSensor = true
  return c
}

// ---- language-model helper -------------------------------------------------------------------
// The model only proposes actions. Nothing it says runs until every field is checked against the real
// garden and catalog here, and the whole request still lands as one undo step.

const num = (v: unknown, lo: number, hi: number): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined)

export function sanitizeActions(raw: unknown, g: Garden): Action[] {
  if (!Array.isArray(raw)) return []
  const has = (id: unknown): id is string => typeof id === 'string' && g.items.some((i) => i.id === id)
  const opt = (id: unknown) => (has(id) ? id : undefined)
  const out: Action[] = []
  for (const a of raw.slice(0, 12) as Record<string, unknown>[]) {
    if (!a || typeof a !== 'object') continue
    const count = num(a.count, 1, 12)
    switch (a.type) {
      case 'ADD_OBJECT':
        if (typeof a.thing === 'string' && (getThing(a.thing) || getSmart(a.thing))) out.push({ type: 'ADD_OBJECT', thing: a.thing, target: opt(a.target), count })
        break
      case 'REMOVE_OBJECT':
        if (has(a.id)) out.push({ type: 'REMOVE_OBJECT', id: a.id })
        break
      case 'MOVE_OBJECT': {
        const x = num(a.x, -200, 200)
        const z = num(a.z, -200, 200)
        if (has(a.id) && x !== undefined && z !== undefined) out.push({ type: 'MOVE_OBJECT', id: a.id, x, z })
        break
      }
      case 'ROTATE_OBJECT': {
        const rot = num(a.rot, -720, 720)
        if (has(a.id) && rot !== undefined) out.push({ type: 'ROTATE_OBJECT', id: a.id, rot })
        break
      }
      case 'CONNECT_OBJECTS':
        if (has(a.from) && has(a.to)) out.push({ type: 'CONNECT_OBJECTS', from: a.from, to: a.to })
        break
      case 'ADD_PUMP':
        out.push({ type: 'ADD_PUMP', target: opt(a.target) })
        break
      case 'ADD_LIGHT':
        out.push({ type: 'ADD_LIGHT', target: opt(a.target), count })
        break
      case 'ADD_PLANT':
        if (typeof a.plantId === 'string' && plants.some((p) => p.id === a.plantId)) out.push({ type: 'ADD_PLANT', plantId: a.plantId, target: opt(a.target) })
        break
      case 'ADD_TRELLIS':
        out.push({ type: 'ADD_TRELLIS', target: opt(a.target), net: a.net === true })
        break
      case 'AUTOMATE_WATERING':
        if (has(a.target)) out.push({ type: 'AUTOMATE_WATERING', target: a.target })
        break
      case 'BUILD_TENT': {
        const c = (a.config ?? {}) as Record<string, unknown>
        const config: Partial<TentConfig> = {}
        const size = num(c.size, 0.6, 6)
        if (size !== undefined) config.size = size
        const heightM = num(c.heightM, 1, 3)
        if (heightM !== undefined) config.heightM = heightM
        if (TENT_METHODS.some((m) => m.id === c.method)) config.method = c.method as TentConfig['method']
        for (const k of ['plants', 'lights', 'fans'] as const) {
          const v = num(c[k], k === 'plants' ? 1 : 0, k === 'plants' ? 16 : 6)
          if (v !== undefined) config[k] = Math.round(v)
        }
        for (const k of ['airSensor', 'waterSensor', 'trellis'] as const) if (typeof c[k] === 'boolean') config[k] = c[k] as boolean
        out.push({ type: 'BUILD_TENT', config })
        break
      }
      case 'BUILD_HYDRO': {
        if (typeof a.method !== 'string' || !hydroMethodIds.includes(a.method)) break
        const c = (a.config ?? {}) as Record<string, unknown>
        const config: Partial<HydroConfig> = {}
        const lim: Record<string, [number, number]> = { sites: [1, 120], rows: [1, 12], lengthM: [0.5, 12], spacingM: [0.1, 1.5], flowLph: [50, 5000], reservoirL: [10, 2000] }
        for (const k of Object.keys(lim)) {
          const v = num(c[k], lim[k][0], lim[k][1])
          if (v !== undefined) (config as Record<string, number>)[k] = k === 'sites' || k === 'rows' ? Math.round(v) : v
        }
        out.push({ type: 'BUILD_HYDRO', method: a.method, config })
        break
      }
      case 'QUICK_START':
        if (typeof a.id === 'string' && getQuickStart(a.id)) out.push({ type: 'QUICK_START', id: a.id })
        break
      case 'RESIZE_OBJECT': {
        const scale = num(a.scale, 0.3, 4)
        if (has(a.id) && scale !== undefined) out.push({ type: 'RESIZE_OBJECT', id: a.id, scale })
        break
      }
      case 'VALIDATE_SYSTEM':
        out.push({ type: 'VALIDATE_SYSTEM' })
        break
    }
  }
  return out
}

/** Ask the server's language model. Null means "not available": the caller falls back to the built-in parser. */
export async function askModel(text: string, g: Garden, selected?: string): Promise<{ actions: Action[]; reply?: string } | null> {
  try {
    const context = {
      selected,
      items: g.items.slice(0, 80).map((i) => ({ id: i.id, thing: i.thing, name: label(i), x: Math.round(i.x * 10) / 10, z: Math.round(i.z * 10) / 10 })),
      catalog: [...things.map((t) => t.id), ...smartParts.filter((p) => !p.helper).map((p) => p.id)],
      quickStarts: QUICKSTARTS.map((q) => q.id),
      hydroMethods: hydroMethodIds,
      space: { w: g.size.w, d: g.size.d, kind: g.kind },
      plants: plants.slice(0, 60).map((p) => p.id),
    }
    const r = await fetch('/api/assistant', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, context }), signal: AbortSignal.timeout(55000) })
    if (!r.ok) return null
    const d = await r.json()
    const actions = sanitizeActions(d.actions, g)
    if (!actions.length && !d.reply) return null
    return { actions, reply: typeof d.reply === 'string' ? d.reply.slice(0, 400) : undefined }
  } catch {
    return null
  }
}
