/**
 * Blockly workspace JSON -> Rule IR (`src/engine/rules.ts`). Pure: it reads the serialised workspace
 * (`Blockly.serialization.workspaces.save`), never the DOM, so it is unit tested without a browser.
 *
 * A stack is one rule:   [When ...]  [and ...]*  [Do ...]*
 *   - the first block (a "hat") is the trigger;
 *   - "and" blocks (Check) become `if` conditions;
 *   - Do blocks become actions; "Wait ... before again" sets `cooldownS`.
 * Stock Blockly blocks (Logic, Numbers, Memory) are kept in the workspace but cannot run in the simple rule
 * engine: they are reported as `advanced` issues and skipped, so the rest of the rule still works.
 */
import type { Action, Cmp, Condition, Rule, Trigger } from '@/engine/rules'
import { splitSensor } from './parts'
import { type ActionData, B, type BlockJson, type HatData, type Issue, readData, type WorkspaceJson, WHEN_TYPES } from './types'

export const UNIT_S = { s: 1, m: 60, h: 3600 } as const
export type UnitKey = keyof typeof UNIT_S

export const DAY_CHOICES = [
  { id: 'all', label: 'day', days: undefined, words: 'day' },
  { id: 'weekdays', label: 'weekday', days: [1, 2, 3, 4, 5], words: 'weekday' },
  { id: 'weekends', label: 'weekend day', days: [0, 6], words: 'weekend day' },
  { id: 'd1', label: 'Monday', days: [1], words: 'Monday' },
  { id: 'd2', label: 'Tuesday', days: [2], words: 'Tuesday' },
  { id: 'd3', label: 'Wednesday', days: [3], words: 'Wednesday' },
  { id: 'd4', label: 'Thursday', days: [4], words: 'Thursday' },
  { id: 'd5', label: 'Friday', days: [5], words: 'Friday' },
  { id: 'd6', label: 'Saturday', days: [6], words: 'Saturday' },
  { id: 'd0', label: 'Sunday', days: [0], words: 'Sunday' },
] as const

export const pad2 = (n: number) => String(Math.max(0, Math.min(99, Math.round(n)))).padStart(2, '0')
export const hhmm = (h: unknown, m: unknown) => `${pad2(Number(h) || 0)}:${pad2(Number(m) || 0)}`
export const splitHHMM = (s: string) => {
  const [h, m] = s.split(':').map(Number)
  return { h: h ?? 0, m: m ?? 0 }
}
const num = (v: unknown, fallback = 0) => {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : fallback
}
const OPS = new Set(['<', '<=', '>', '>=', '==', '!='])
const asOp = (v: unknown): Cmp => (typeof v === 'string' && OPS.has(v) ? (v as Cmp) : '<')

export interface ToRulesOptions {
  /** the board the rules belong to */
  boardId?: string
  /** gives a rule without a name a plain-English one */
  name?: (r: Rule) => string
}
export interface ToRulesResult {
  rules: Rule[]
  issues: Issue[]
  /** block id (or index) of each rule's first block, same order as `rules` */
  hats: (string | undefined)[]
}

/** how much room a hysteresis band gets: the fan does not flicker at the edge of the number */
export function releaseFor(op: Cmp, value: number): number | undefined {
  const gap = Math.max(1, Math.round(Math.abs(value) * 0.1))
  if (op === '<' || op === '<=') return value + gap
  if (op === '>' || op === '>=') return value - gap
  return undefined
}

function stackOf(top: BlockJson): BlockJson[] {
  const out: BlockJson[] = []
  let cur: BlockJson | undefined = top
  const guard = new Set<BlockJson>()
  while (cur && !guard.has(cur)) {
    guard.add(cur)
    out.push(cur)
    cur = cur.next?.block
  }
  return out
}

function sensorRef(f: Record<string, unknown>) {
  const s = splitSensor(f.SENSOR)
  return s.channel ? { item: s.item, channel: s.channel } : { item: s.item }
}

function condition(b: BlockJson | undefined, issues: Issue[]): Condition | undefined {
  if (!b) return undefined
  const f = b.fields ?? {}
  switch (b.type) {
    case B.condSensor:
    case B.andSensor:
      if (!splitSensor(f.SENSOR).item) issues.push({ kind: 'blank', text: 'Pick a sensor in this check.', blockId: b.id })
      return { kind: 'sensor', sensor: sensorRef(f), op: asOp(f.OP), value: num(f.VALUE) }
    case B.condTime:
    case B.andTime:
      return { kind: 'time', from: hhmm(f.FH, f.FM), to: hhmm(f.TH, f.TM) }
    case B.not: {
      const inner = condition(b.inputs?.A?.block, issues)
      if (!inner) {
        issues.push({ kind: 'blank', text: '"not" needs a check inside it.', blockId: b.id })
        return undefined
      }
      return { kind: 'not', cond: inner }
    }
    case B.any: {
      const conds = ['A', 'B', 'C'].map((k) => condition(b.inputs?.[k]?.block, issues)).filter((c): c is Condition => !!c)
      if (!conds.length) {
        issues.push({ kind: 'blank', text: '"any of" needs at least one check inside it.', blockId: b.id })
        return undefined
      }
      return conds.length === 1 ? conds[0] : { kind: 'any', conds }
    }
    default:
      issues.push({ kind: 'advanced', text: `An advanced block (${b.type}) is used as a check. It needs real code mode, so it is skipped.`, blockId: b.id })
      return undefined
  }
}

function trigger(b: BlockJson, data: HatData): Trigger {
  const f = b.fields ?? {}
  switch (b.type) {
    case B.whenSensor:
      return { type: 'sensor', sensor: sensorRef(f), op: asOp(f.OP), value: num(f.VALUE) }
    case B.whenTime: {
      const choice = DAY_CHOICES.find((d) => d.id === f.DAYS)
      const days = data.days ?? choice?.days
      return days ? { type: 'time', at: hhmm(f.H, f.M), days: [...days] } : { type: 'time', at: hhmm(f.H, f.M) }
    }
    case B.whenEvery:
      return { type: 'every', everyS: Math.max(1, Math.round(num(f.N, 10) * UNIT_S[(f.UNIT as UnitKey) in UNIT_S ? (f.UNIT as UnitKey) : 'm'])) }
    case B.whenWindow:
      return { type: 'window', from: hhmm(f.FH, f.FM), to: hhmm(f.TH, f.TM) }
    case B.whenStart:
      return { type: 'start' }
    default:
      return { type: 'always' }
  }
}

const TONES = new Set(['info', 'good', 'warn', 'bad'])

export function toRules(ws: WorkspaceJson | undefined, opts: ToRulesOptions = {}): ToRulesResult {
  const rules: Rule[] = []
  const hats: (string | undefined)[] = []
  const issues: Issue[] = []
  const tops = (ws?.blocks?.blocks ?? []).slice().sort((a, b) => (a.y ?? 0) - (b.y ?? 0) || (a.x ?? 0) - (b.x ?? 0))
  const usedIds = new Set<string>()
  let n = 0

  for (const top of tops) {
    if (!WHEN_TYPES.includes(top.type)) {
      if (top.type.startsWith('rw_')) {
        issues.push({ kind: 'loose', text: 'Some blocks are not under a "When" block, so they will not run. Snap them under one.', blockId: top.id })
      } else issues.push({ kind: 'advanced', text: 'Advanced blocks are saved, but only run in real code mode (not in the simple simulator).', blockId: top.id })
      continue
    }
    n++
    const stack = stackOf(top)
    const hat = stack[0] as BlockJson
    const hatData = readData<HatData>(hat)
    const rule: Rule = { id: '', when: trigger(hat, hatData), do: [] }
    if (hat.type === B.whenSensor && !splitSensor(hat.fields?.SENSOR).item) issues.push({ kind: 'blank', text: 'Pick a sensor in the "When" block.', blockId: hat.id })
    if (hat.enabled === false) rule.enabled = false
    if (opts.boardId) rule.board = opts.boardId
    else if (hatData.board) rule.board = hatData.board
    if (hatData.name) rule.name = hatData.name
    let seenDo = false
    let holdRelease: number | null | undefined
    let hasHold = false
    for (const b of stack.slice(1)) {
      if (b.enabled === false) continue
      const f = b.fields ?? {}
      const ad = readData<ActionData>(b)
      switch (b.type) {
        case B.andSensor:
        case B.andTime:
        case B.andIf: {
          if (seenDo) issues.push({ kind: 'order', text: 'A check sits below an action. Checks apply to the whole rule, so move it up under the "When".', blockId: b.id })
          const c = b.type === B.andIf ? condition(b.inputs?.COND?.block, issues) : condition(b, issues)
          if (b.type === B.andIf && !b.inputs?.COND?.block) issues.push({ kind: 'blank', text: '"and only if" is empty. Plug a check into it.', blockId: b.id })
          if (c) (rule.if ??= []).push(c)
          break
        }
        case B.run: {
          seenDo = true
          const t = String(f.TARGET ?? '')
          if (!t) issues.push({ kind: 'blank', text: 'Pick a part to run.', blockId: b.id })
          const unit = (f.UNIT as UnitKey) in UNIT_S ? (f.UNIT as UnitKey) : 's'
          const a: Action = { do: 'run', target: { item: t }, forS: Math.max(1, Math.round(num(f.N, 10) * UNIT_S[unit])) }
          if (ad.level !== undefined) a.level = ad.level
          if (ad.maxRunS !== undefined) a.maxRunS = ad.maxRunS
          rule.do.push(a)
          break
        }
        case B.turn: {
          seenDo = true
          const t = String(f.TARGET ?? '')
          if (!t) issues.push({ kind: 'blank', text: 'Pick a part to switch.', blockId: b.id })
          if (f.STATE === 'off') rule.do.push({ do: 'off', target: { item: t } })
          else {
            const a: Action = { do: 'on', target: { item: t } }
            if (ad.level !== undefined) a.level = ad.level
            if (ad.maxRunS !== undefined) a.maxRunS = ad.maxRunS
            rule.do.push(a)
          }
          break
        }
        case B.hold: {
          seenDo = true
          const t = String(f.TARGET ?? '')
          if (!t) issues.push({ kind: 'blank', text: 'Pick a part to keep on.', blockId: b.id })
          const a: Action = { do: 'hold', target: { item: t } }
          if (ad.level !== undefined) a.level = ad.level
          if (ad.maxRunS !== undefined) a.maxRunS = ad.maxRunS
          rule.do.push(a)
          hasHold = true
          holdRelease = ad.release
          break
        }
        case B.notify: {
          seenDo = true
          const tone = String(f.TONE ?? 'info')
          const text = String(f.TEXT ?? '').trim()
          if (!text) issues.push({ kind: 'blank', text: 'The "Tell me" message is empty.', blockId: b.id })
          rule.do.push({ do: 'notify', text: text || 'Hello from your garden', tone: (TONES.has(tone) ? tone : 'info') as 'info' })
          break
        }
        case B.cooldown: {
          const unit = (f.UNIT as UnitKey) in UNIT_S ? (f.UNIT as UnitKey) : 'm'
          rule.cooldownS = Math.max(0, Math.round(num(f.N, 10) * UNIT_S[unit]))
          break
        }
        default:
          issues.push({
            kind: b.type.startsWith('rw_') ? 'loose' : 'advanced',
            text: b.type.startsWith('rw_') ? 'A "When" block is stacked under another block. Each rule needs its own "When" at the top.' : 'An advanced block is in this stack. It is saved but skipped: it needs real code mode.',
            blockId: b.id,
          })
      }
    }
    if (hasHold && rule.when.type === 'sensor') {
      const r = holdRelease === null ? undefined : (holdRelease ?? hatData.release ?? releaseFor(rule.when.op, rule.when.value))
      if (r !== undefined) rule.when.release = r
    }
    if (!rule.do.length) {
      issues.push({ kind: 'empty', text: 'A "When" block has nothing to do yet. Snap a "Do" block under it.', blockId: hat.id })
      continue
    }
    let id = hatData.id ?? `rule:${hat.id ?? n}`
    while (usedIds.has(id)) id += '+'
    usedIds.add(id)
    rule.id = id
    if (!rule.name && opts.name) rule.name = opts.name(rule)
    rules.push(rule)
    hats.push(hat.id)
  }
  return { rules, issues, hats }
}
