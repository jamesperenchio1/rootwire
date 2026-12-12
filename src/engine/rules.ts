/**
 * Rules: what the garden's brain does. This is the JSON-serialisable IR that block coding (Blockly)
 * compiles to and that the engine runs. It is deliberately small:
 *
 *   WHEN <trigger>  [IF <conditions>]  DO <actions>   (with an optional cooldown)
 *
 * Examples (all plain JSON):
 *
 *   // water when the soil is dry: run the pump for 40 s, then wait 10 minutes
 *   { id:'r1', when:{type:'sensor', sensor:{item:'soil1'}, op:'<', value:35},
 *     do:[{do:'run', target:{item:'pump1'}, forS:40}], cooldownS:600 }
 *
 *   // light on from 06:00 to 22:00
 *   { id:'r2', when:{type:'window', from:'06:00', to:'22:00'}, do:[{do:'hold', target:{item:'light1'}}] }
 *
 *   // fan on above 28 deg, off again below 25 (hysteresis through `release`)
 *   { id:'r3', when:{type:'sensor', sensor:{item:'dht1', channel:'temperature'}, op:'>', value:28, release:25},
 *     do:[{do:'hold', target:{item:'fan1'}}] }
 *
 *   // every day at 07:00 tell me the tank level
 *   { id:'r4', when:{type:'time', at:'07:00'}, do:[{do:'notify', text:'Good morning, check the tank'}] }
 *
 * Semantics (the reference; firmware generators must match):
 * - Time is the garden's local wall clock. Sensor values are in the sensor's own unit (see `defaultChannel`).
 * - `sensor` triggers are level triggered: whenever the comparison is true and the rule is not cooling down, it fires.
 *   `time`, `every` and `start` fire once per slot. `window` and `always` fire on their rising edge.
 * - `run` starts a timer: the target is on for `forS` seconds (kept exact even at fast sim speeds). After the run ends the
 *   rule cools down for `cooldownS` seconds (default 60 s with a `run`, one hour for notify-only rules).
 * - `on` / `off` latch the target until another action changes it. `hold` keeps it on only while the trigger and the
 *   `if` conditions are true (a `sensor` trigger with `release` is a band: on at `value`, off when `release` is crossed).
 * - A `run` is cut short if an `if` condition turns false (safety first).
 * - Several rules on one target combine by taking the highest level.
 * - Safety: anything that moves water is cut off after 30 minutes of continuous running (`maxRunS` on the action
 *   raises or lowers that), and stays off until nothing asks for it.
 * - A sensor that cannot be read makes its triggers/conditions false, so a dead sensor never starts a pump.
 */
import type { Garden, Item } from '@/model/garden'
import { getSmart } from '@/catalog/smart'
import { solveNetwork } from '@/lib/hydraulics'
import { soilSpec } from './soil'
import type { Controller, RuleRun } from './types'

export type Cmp = '<' | '<=' | '>' | '>=' | '==' | '!='

/** A sensor or part in the garden, by item id. `channel` picks one reading of a multi-reading sensor. */
export interface Ref {
  item: string
  channel?: string
}

export type Trigger =
  | { type: 'sensor'; sensor: Ref; op: Cmp; value: number; /** for `hold`: stay on until the reading passes this value */ release?: number }
  | { type: 'time'; at: string; /** 0=Sunday..6; default every day */ days?: number[] }
  | { type: 'every'; everyS: number }
  | { type: 'window'; from: string; to: string }
  | { type: 'start' }
  | { type: 'always' }

export type Condition =
  | { kind: 'sensor'; sensor: Ref; op: Cmp; value: number }
  | { kind: 'time'; from: string; to: string }
  | { kind: 'not'; cond: Condition }
  | { kind: 'any'; conds: Condition[] }

export type Action =
  | { do: 'run'; target: Ref; forS: number; level?: number; maxRunS?: number }
  | { do: 'on'; target: Ref; level?: number; maxRunS?: number }
  | { do: 'off'; target: Ref }
  | { do: 'hold'; target: Ref; level?: number; maxRunS?: number }
  | { do: 'notify'; text: string; tone?: 'info' | 'good' | 'warn' | 'bad' }

export interface Rule {
  id: string
  /** shown in the event log and the editor */
  name?: string
  enabled?: boolean
  /** which board runs it. Left out: the board that drives the first target */
  board?: string
  when: Trigger
  if?: Condition[]
  do: Action[]
  cooldownS?: number
}

/** where compiled rules live in `garden.program.blocks` (no schema change needed) */
export const RULES_KEY = '@rules'

/** all rules in a garden: `blocks['@rules'] = { rules }` plus `blocks[boardId] = { rules }` for per-board programs */
export function collectRules(g: Garden): Rule[] | undefined {
  const out: Rule[] = []
  let found = false
  for (const [k, v] of Object.entries(g.program.blocks)) {
    const rules = (v as { rules?: unknown } | undefined)?.rules
    if (Array.isArray(rules)) {
      found = true
      for (const r of rules as Rule[]) out.push(k === RULES_KEY || r.board ? r : { ...r, board: k })
    }
  }
  return found ? out : undefined
}

/** write rules into a garden draft (call inside `edit`) */
export function setRules(g: Garden, rules: Rule[]) {
  const prev = (g.program.blocks[RULES_KEY] ?? {}) as Record<string, unknown>
  g.program.blocks[RULES_KEY] = { ...prev, rules }
}

/* ------------------------------------------------------------------ interpreter */

export interface RuleCtx {
  /** absolute sim seconds at the end of the step */
  tSec: number
  dt: number
  /** local wall clock, seconds since midnight, at the end of the step and at the start */
  localSec: number
  prevLocalSec: number
  /** local weekday 0..6 */
  weekday: number
  read: (ref: Ref) => number | undefined
  /** longest continuous run for an actuator, seconds */
  limit: (item: string) => number
  /** is the actuator able to be driven (rule target exists)? */
  nameOf: (item: string) => string
}

export interface RuleResult {
  /** target item -> level 0..1 */
  levels: Record<string, number>
  why: Record<string, string>
  notes: { text: string; tone: 'info' | 'good' | 'warn' | 'bad'; rule: string; item?: string }[]
  /** safety trips: item ids that were cut off */
  trips: string[]
}

export const parseHHMM = (s: string) => {
  const [h, m] = s.split(':').map(Number)
  return (((h ?? 0) * 60 + (m ?? 0)) * 60) | 0
}

export function inWindow(sec: number, from: string, to: string): boolean {
  const a = parseHHMM(from)
  const b = parseHHMM(to)
  if (a === b) return false
  return a < b ? sec >= a && sec < b : sec >= a || sec < b
}

export function compare(v: number | undefined, op: Cmp, x: number): boolean {
  if (v === undefined || Number.isNaN(v)) return false
  switch (op) {
    case '<':
      return v < x
    case '<=':
      return v <= x
    case '>':
      return v > x
    case '>=':
      return v >= x
    case '==':
      return Math.abs(v - x) < 1e-9
    case '!=':
      return Math.abs(v - x) >= 1e-9
  }
}

function evalCond(c: Condition, ctx: RuleCtx): boolean {
  switch (c.kind) {
    case 'sensor':
      return compare(ctx.read(c.sensor), c.op, c.value)
    case 'time':
      return inWindow(ctx.localSec, c.from, c.to)
    case 'not':
      return !evalCond(c.cond, ctx)
    case 'any':
      return c.conds.some((x) => evalCond(x, ctx))
  }
}

export const newController = (): Controller => ({ rules: {}, latched: {}, onFor: {}, tripped: {} })

const runOf = (ctrl: Controller, id: string): RuleRun => (ctrl.rules[id] ??= { left: {}, readyAt: 0, holding: false, done: false, lastSlot: Number.NaN })

/** Advance every rule by one step. Mutates the controller state. */
export function tickRules(rules: Rule[], ctrl: Controller, ctx: RuleCtx): RuleResult {
  const res: RuleResult = { levels: {}, why: {}, notes: [], trips: [] }
  const propose = (item: string, level: number, why: string) => {
    const lv = Math.max(0, Math.min(1, level))
    if (!(item in res.levels)) res.levels[item] = 0
    if (lv > (res.levels[item] ?? 0)) {
      res.levels[item] = lv
      res.why[item] = why
    }
  }
  const maxRun = new Map<string, number>()
  const noteLimit = (item: string, s: number | undefined) => {
    if (s !== undefined) maxRun.set(item, Math.max(maxRun.get(item) ?? 0, s))
  }

  for (const rule of rules) {
    if (rule.enabled === false) continue
    const run = runOf(ctrl, rule.id)
    const label = rule.name ?? rule.id
    const condsOk = (rule.if ?? []).every((c) => evalCond(c, ctx))
    const hasRun = rule.do.some((a) => a.do === 'run')
    const hasHold = rule.do.some((a) => a.do === 'hold')
    const cooldown = rule.cooldownS ?? (hasRun ? 60 : rule.do.every((a) => a.do === 'notify') ? 3600 : 0)
    const tr = rule.when

    // ---- is the trigger "true", and does it fire?
    let level = false
    let fire = false
    switch (tr.type) {
      case 'sensor': {
        const v = ctx.read(tr.sensor)
        const hit = compare(v, tr.op, tr.value)
        if (hasHold && tr.release !== undefined) {
          if (hit) run.holding = true
          else if (run.holding && v !== undefined) {
            // leave the band once the release value is passed in the opposite direction
            const rising = tr.op === '<' || tr.op === '<='
            if (rising ? v >= tr.release : v <= tr.release) run.holding = false
          }
          if (v === undefined) run.holding = false
          level = run.holding
        } else level = hit
        fire = level && ctx.tSec >= run.readyAt && !Object.values(run.left).some((x) => x > 0)
        break
      }
      case 'time': {
        const a = parseHHMM(tr.at)
        const crossed = ctx.prevLocalSec <= ctx.localSec ? a > ctx.prevLocalSec && a <= ctx.localSec : a > ctx.prevLocalSec || a <= ctx.localSec
        const dayOk = !tr.days || tr.days.includes(ctx.weekday)
        // large steps can skip a day: make sure a slot is fired only once
        const slot = Math.floor(ctx.tSec / 86400)
        if (crossed && dayOk && slot !== run.lastSlot) {
          fire = true
          run.lastSlot = slot
        }
        level = fire
        break
      }
      case 'every': {
        const slot = Math.floor(ctx.tSec / Math.max(1, tr.everyS))
        if (Number.isNaN(run.lastSlot)) run.lastSlot = slot
        else if (slot !== run.lastSlot) {
          run.lastSlot = slot
          fire = true
        }
        level = fire
        break
      }
      case 'start':
        if (!run.done) {
          run.done = true
          fire = true
        }
        level = fire
        break
      case 'window':
      case 'always': {
        level = tr.type === 'always' ? true : inWindow(ctx.localSec, tr.from, tr.to)
        fire = level && !run.holding
        run.holding = level
        break
      }
    }

    // ---- fire
    if (fire && condsOk) {
      rule.do.forEach((a, i) => {
        if (a.do === 'run') {
          run.left[i] = a.forS
          noteLimit(a.target.item, a.maxRunS)
        } else if (a.do === 'on') {
          ctrl.latched[a.target.item] = a.level ?? 1
          noteLimit(a.target.item, a.maxRunS)
        } else if (a.do === 'off') delete ctrl.latched[a.target.item]
        else if (a.do === 'notify') res.notes.push({ text: a.text, tone: a.tone ?? 'info', rule: label })
      })
      if (!hasRun) run.readyAt = ctx.tSec + cooldown
    }

    // ---- timers
    let anyRunning = false
    rule.do.forEach((a, i) => {
      const left = run.left[i] ?? 0
      if (a.do !== 'run' || left <= 0) return
      if (!condsOk) {
        run.left[i] = 0
        run.readyAt = ctx.tSec + cooldown
        return
      }
      const used = Math.min(left, ctx.dt)
      run.left[i] = left - used
      if (used > 0) propose(a.target.item, (used / ctx.dt) * (a.level ?? 1), label)
      if (run.left[i] <= 0) run.readyAt = ctx.tSec + cooldown - Math.max(0, ctx.dt - used)
      else anyRunning = true
    })
    void anyRunning

    // ---- hold
    if (level && condsOk && tr.type !== 'time' && tr.type !== 'every' && tr.type !== 'start')
      for (const a of rule.do)
        if (a.do === 'hold') {
          propose(a.target.item, a.level ?? 1, label)
          noteLimit(a.target.item, a.maxRunS)
        }
  }

  // ---- latched levels
  for (const [item, lv] of Object.entries(ctrl.latched)) propose(item, lv, 'latched')

  // ---- safety: max continuous run (an actuator nobody asks for any more starts counting again from zero)
  for (const item of Object.keys(ctrl.onFor)) if (!(item in res.levels)) {
    ctrl.onFor[item] = 0
    ctrl.tripped[item] = false
  }
  for (const item of Object.keys(res.levels)) {
    const lv = res.levels[item] ?? 0
    if (lv <= 0) {
      ctrl.onFor[item] = 0
      ctrl.tripped[item] = false
      continue
    }
    if (ctrl.tripped[item]) {
      res.levels[item] = 0
      continue
    }
    const limit = maxRun.get(item) ?? ctx.limit(item)
    if (lv >= 0.999) {
      const after = (ctrl.onFor[item] ?? 0) + ctx.dt
      if (after > limit) {
        const allowed = Math.max(0, limit - (ctrl.onFor[item] ?? 0))
        res.levels[item] = ctx.dt > 0 ? Math.min(lv, allowed / ctx.dt) : 0
        ctrl.tripped[item] = true
        ctrl.onFor[item] = 0
        res.trips.push(item)
      } else ctrl.onFor[item] = after
    } else ctrl.onFor[item] = 0
  }
  return res
}

/* ------------------------------------------------------------------ helpers kits can use */

/** the channel a rule reads when none is named */
export function defaultChannel(smartId: string): string | undefined {
  switch (smartId) {
    case 'sensor-soil':
      return 'moisture'
    case 'sensor-dht22':
    case 'sensor-sht45':
      return 'temperature'
    case 'sensor-light':
      return 'lux'
    case 'sensor-float':
      return 'level'
    case 'sensor-level':
      return 'percent'
    case 'sensor-ph':
      return 'ph'
    case 'sensor-ec':
      return 'ec'
    case 'sensor-watertemp':
      return 'temperature'
    case 'sensor-rain':
      return 'raining'
    default:
      return undefined
  }
}

const isPump = (it: Item) => (getSmart(it.thing)?.catalogId ?? it.thing).includes('pump') && !(getSmart(it.thing)?.id === 'pump-air')

/** Auto-water: when the soil is dry, run the pump for a while, then wait. `litres` sizes the run from the pump's flow. */
export function autoWaterRules(o: { id?: string; sensor: string; pump: string; below?: number; runS?: number; cooldownS?: number; name?: string; board?: string }): Rule[] {
  const id = o.id ?? `auto-water:${o.pump}`
  return [
    {
      id,
      name: o.name ?? 'Water when dry',
      board: o.board,
      when: { type: 'sensor', sensor: { item: o.sensor, channel: 'moisture' }, op: '<', value: o.below ?? 35 },
      do: [{ do: 'run', target: { item: o.pump }, forS: o.runS ?? 40 }],
      cooldownS: o.cooldownS ?? 600,
    },
  ]
}

/** Light schedule: on between two clock times */
export function lightRules(o: { id?: string; light: string; from?: string; to?: string; name?: string; board?: string }): Rule[] {
  return [
    {
      id: o.id ?? `light:${o.light}`,
      name: o.name ?? 'Grow light schedule',
      board: o.board,
      when: { type: 'window', from: o.from ?? '06:00', to: o.to ?? '22:00' },
      do: [{ do: 'hold', target: { item: o.light } }],
    },
  ]
}

/** Tell me when the tank is getting low (needs a level sensor) */
export function watchTankRules(o: { id?: string; level?: string; float?: string; below?: number; name?: string; board?: string }): Rule[] {
  const out: Rule[] = []
  if (o.level)
    out.push({
      id: o.id ?? `watch-tank:${o.level}`,
      name: o.name ?? 'Tank getting low',
      board: o.board,
      when: { type: 'sensor', sensor: { item: o.level, channel: 'percent' }, op: '<', value: o.below ?? 20 },
      do: [{ do: 'notify', text: 'The tank is getting low. Time to refill it.', tone: 'warn' }],
      cooldownS: 6 * 3600,
    })
  if (o.float)
    out.push({
      id: `watch-float:${o.float}`,
      name: 'Float switch says low',
      board: o.board,
      when: { type: 'sensor', sensor: { item: o.float, channel: 'level' }, op: '<', value: 0.5 },
      do: [{ do: 'notify', text: 'The float switch says the tank is nearly empty.', tone: 'bad' }],
      cooldownS: 6 * 3600,
    })
  return out
}

/**
 * Rules for a garden that has kits but no program yet, read from `garden.intents`:
 * auto-water, light and watch-tank kits turn into the rules above, so pressing play just works.
 */
/** litres per minute the pump puts into the target, from the real pipe network (falls back to the pump's rating) */
export function pumpDeliveryLpm(g: Garden, pump: Item, target: Item): number {
  try {
    const d = solveNetwork(g, { on: { [pump.id]: true } }).deliveries[target.id]
    if (d !== undefined && d > 0) return d
  } catch {
    /* fall through */
  }
  return ((getSmart(pump.thing)?.pump?.maxFlowLph ?? 300) / 60) * 0.6
}

/** one watering lifts the moisture reading by about this many points */
export const LIFT_POINTS = 12
/** a run never lasts longer than this (the pump safety cut-off is 30 min) */
export const MAX_RUN_S = 25 * 60
/** after a run, wait this long before checking again so the water can soak in */
export const SOAK_S = 30 * 60

/**
 * How long to run the pump so one watering lifts the bed by ~12 moisture points.
 * One point is 1/60 of the available water (the probe reads 10 at the wilting point and 100 when saturated:
 * 90 points span 1.5 x the available water), so litres = awc x 1.5 x 12 / 90 = awc x 0.2.
 */
export function wateringRunS(g: Garden, target: Item, lpm: number): { runS: number; litres: number } {
  const awc = soilSpec(g, target).awcL
  const litres = Math.max(0.5, (awc * 1.5 * LIFT_POINTS) / 90)
  const raw = Math.max(10, Math.min(MAX_RUN_S, (litres / Math.max(0.05, lpm)) * 60))
  // whole minutes read better in the blocks ("23 minutes", not "1378 seconds")
  return { litres, runS: raw >= 120 ? Math.round(raw / 60) * 60 : Math.round(raw) }
}

export function defaultRules(g: Garden, deliverLpm: (pump: Item, target: Item) => number = (pump, target) => pumpDeliveryLpm(g, pump, target)): Rule[] {
  const out: Rule[] = []
  const byId = new Map(g.items.map((i) => [i.id, i]))
  for (const k of g.intents ?? []) {
    const its = k.items.map((id) => byId.get(id)).filter((x): x is Item => !!x)
    const target = k.target ? byId.get(k.target) : undefined
    if (k.kind === 'auto-water' && target) {
      const pump = its.find(isPump) ?? g.items.find((i) => isPump(i) && g.pipes.some((p) => p.from.item === i.id && p.to.item === target.id))
      const sensor = its.find((i) => getSmart(i.thing)?.id === 'sensor-soil') ?? g.items.find((i) => i.parent === target.id && getSmart(i.thing)?.id === 'sensor-soil')
      if (pump) {
        // size the run from the bed's soil volume so one watering lifts the moisture reading ~12 points
        const { runS } = wateringRunS(g, target, deliverLpm(pump, target))
        if (sensor) out.push(...autoWaterRules({ sensor: sensor.id, pump: pump.id, runS, name: 'Water when dry', cooldownS: SOAK_S }))
        else
          // no soil sensor could be placed: water on a timer instead
          out.push({ id: `auto-water:${pump.id}`, name: 'Water every morning', when: { type: 'time', at: '07:00' }, do: [{ do: 'run', target: { item: pump.id }, forS: runS }] })
      }
    } else if (k.kind === 'light') {
      const light = its.find((i) => getSmart(i.thing)?.id === 'light-bar')
      if (light) out.push(...lightRules({ light: light.id }))
    } else if (k.kind === 'watch-tank') {
      const level = its.find((i) => getSmart(i.thing)?.id === 'sensor-level')
      const float = its.find((i) => getSmart(i.thing)?.id === 'sensor-float')
      out.push(...watchTankRules({ level: level?.id, float: float?.id }))
    }
  }
  return out
}
