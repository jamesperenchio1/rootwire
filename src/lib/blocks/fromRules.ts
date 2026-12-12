/**
 * Rule IR -> Blockly workspace JSON (the reverse of toRules). Kit default rules, recipes and rules saved by
 * other tools all become blocks this way. Everything a rule can say that no block shows (ids, names,
 * `level`, `maxRunS`, odd weekday sets) rides along in the blocks' `data` so toRules gives the same rule back.
 */
import type { Action, Condition, Rule } from '@/engine/rules'
import type { Garden } from '@/model/garden'
import { channelOf, joinSensor } from './parts'
import { DAY_CHOICES, splitHHMM, type UnitKey } from './toRules'
import { type ActionData, B, type BlockJson, type HatData, type WorkspaceJson, writeData } from './types'

const withUnit = (s: number, allowed: UnitKey[]): { n: number; unit: UnitKey } => {
  if (allowed.includes('h') && s >= 3600 && s % 3600 === 0) return { n: s / 3600, unit: 'h' }
  if (allowed.includes('m') && s >= 60 && s % 60 === 0) return { n: s / 60, unit: 'm' }
  return { n: s, unit: 's' }
}

export interface FromRulesOptions {
  /** used to fill in the channel a sensor reads when the rule does not name one */
  garden?: Garden
  /** top-left of the first stack */
  x?: number
  y?: number
  /** vertical gap between stacks */
  gap?: number
}

const sensorValue = (g: Garden | undefined, ref: { item: string; channel?: string }) => {
  const ch = g ? channelOf(g, ref)?.id : undefined
  return joinSensor(ref.item, ref.channel ?? ch)
}

function condBlock(c: Condition, g: Garden | undefined, asValue: boolean): BlockJson {
  switch (c.kind) {
    case 'sensor':
      return { type: asValue ? B.condSensor : B.andSensor, fields: { SENSOR: sensorValue(g, c.sensor), OP: c.op, VALUE: c.value } }
    case 'time': {
      const a = splitHHMM(c.from)
      const b = splitHHMM(c.to)
      return { type: asValue ? B.condTime : B.andTime, fields: { FH: String(a.h), FM: String(a.m), TH: String(b.h), TM: String(b.m) } }
    }
    case 'not':
      return { type: B.not, inputs: { A: { block: condBlock(c.cond, g, true) } } }
    case 'any': {
      const inputs: Record<string, { block: BlockJson }> = {}
      c.conds.slice(0, 3).forEach((x, i) => {
        inputs['ABC'.charAt(i)] = { block: condBlock(x, g, true) }
      })
      return { type: B.any, inputs }
    }
  }
}

function checkBlock(c: Condition, g: Garden | undefined): BlockJson {
  if (c.kind === 'sensor' || c.kind === 'time') return condBlock(c, g, false)
  return { type: B.andIf, inputs: { COND: { block: condBlock(c, g, true) } } }
}

function actionBlock(a: Action, trigRelease?: number | null): BlockJson {
  const data: ActionData = { level: 'level' in a ? a.level : undefined, maxRunS: 'maxRunS' in a ? a.maxRunS : undefined }
  switch (a.do) {
    case 'run': {
      const u = withUnit(a.forS, ['s', 'm'])
      return { type: B.run, fields: { TARGET: a.target.item, N: u.n, UNIT: u.unit }, data: writeData(data) }
    }
    case 'on':
      return { type: B.turn, fields: { TARGET: a.target.item, STATE: 'on' }, data: writeData(data) }
    case 'off':
      return { type: B.turn, fields: { TARGET: a.target.item, STATE: 'off' } }
    case 'hold':
      return { type: B.hold, fields: { TARGET: a.target.item }, data: writeData({ ...data, release: trigRelease }) }
    case 'notify':
      return { type: B.notify, fields: { TONE: a.tone ?? 'info', TEXT: a.text } }
  }
}

export function ruleToBlocks(r: Rule, g?: Garden): BlockJson {
  const w = r.when
  let hat: BlockJson
  const hd: HatData = { id: r.id, name: r.name, board: r.board }
  switch (w.type) {
    case 'sensor':
      hat = { type: B.whenSensor, fields: { SENSOR: sensorValue(g, w.sensor), OP: w.op, VALUE: w.value } }
      break
    case 'time': {
      const t = splitHHMM(w.at)
      const choice = DAY_CHOICES.find((d) => (d.days ? w.days && d.days.length === w.days.length && d.days.every((x) => w.days?.includes(x)) : !w.days))
      if (w.days && !choice) hd.days = w.days
      hat = { type: B.whenTime, fields: { DAYS: choice?.id ?? 'all', H: String(t.h), M: String(t.m) } }
      break
    }
    case 'every': {
      const u = withUnit(w.everyS, ['s', 'm', 'h'])
      hat = { type: B.whenEvery, fields: { N: u.n, UNIT: u.unit } }
      break
    }
    case 'window': {
      const a = splitHHMM(w.from)
      const b = splitHHMM(w.to)
      hat = { type: B.whenWindow, fields: { FH: String(a.h), FM: String(a.m), TH: String(b.h), TM: String(b.m) } }
      break
    }
    case 'start':
      hat = { type: B.whenStart }
      break
    default:
      hat = { type: B.whenAlways }
  }
  const release = w.type === 'sensor' ? (w.release ?? null) : undefined
  hat.data = writeData(hd)
  if (r.enabled === false) hat.enabled = false
  const chain: BlockJson[] = [
    hat,
    ...(r.if ?? []).map((c) => checkBlock(c, g)),
    ...r.do.map((a) => actionBlock(a, release)),
  ]
  if (r.cooldownS !== undefined) {
    const u = withUnit(r.cooldownS, ['s', 'm', 'h'])
    chain.push({ type: B.cooldown, fields: { N: u.n, UNIT: u.unit } })
  }
  // link the chain: each block's `next`
  for (let i = chain.length - 2; i >= 0; i--) (chain[i] as BlockJson).next = { block: chain[i + 1] as BlockJson }
  return chain[0] as BlockJson
}

export function fromRules(rules: Rule[], o: FromRulesOptions = {}): WorkspaceJson {
  const x = o.x ?? 30
  let y = o.y ?? 30
  const gap = o.gap ?? 150
  const blocks = rules.map((r) => {
    const b = ruleToBlocks(r, o.garden)
    b.x = x
    b.y = y
    // stacks grow downward, leave room for each block in the chain
    let len = 1
    for (let n: BlockJson | undefined = b.next?.block; n; n = n.next?.block) len++
    y += Math.max(gap, len * 62 + 30)
    return b
  })
  return { blocks: { languageVersion: 0, blocks }, variables: [] }
}
