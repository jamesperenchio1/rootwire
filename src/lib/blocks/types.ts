/**
 * Block program types shared by the generator, the recipes and the editor.
 * Nothing here imports Blockly, so everything in `src/lib/blocks` runs (and is tested) without a DOM.
 */

/** Our block type ids. Anything else in a workspace is a stock Blockly block, which is "Advanced". */
export const B = {
  // When (hats: they start a stack)
  whenSensor: 'rw_when_sensor',
  whenTime: 'rw_when_time',
  whenEvery: 'rw_when_every',
  whenWindow: 'rw_when_window',
  whenStart: 'rw_when_start',
  whenAlways: 'rw_when_always',
  // Check (statements right under the When)
  andSensor: 'rw_and_sensor',
  andTime: 'rw_and_time',
  andIf: 'rw_and_if',
  // Check pieces that plug into "and only if"
  condSensor: 'rw_cond_sensor',
  condTime: 'rw_cond_time',
  not: 'rw_not',
  any: 'rw_any',
  // Do
  run: 'rw_run',
  turn: 'rw_turn',
  hold: 'rw_hold',
  notify: 'rw_notify',
  cooldown: 'rw_cooldown',
} as const

export const WHEN_TYPES: string[] = [B.whenSensor, B.whenTime, B.whenEvery, B.whenWindow, B.whenStart, B.whenAlways]
export const CHECK_TYPES: string[] = [B.andSensor, B.andTime, B.andIf]
export const COND_TYPES: string[] = [B.condSensor, B.condTime, B.not, B.any]
export const DO_TYPES: string[] = [B.run, B.turn, B.hold, B.notify, B.cooldown]

/** Blockly's serialised block (the subset we read and write) */
export interface BlockJson {
  type: string
  id?: string
  x?: number
  y?: number
  enabled?: boolean
  fields?: Record<string, unknown>
  inputs?: Record<string, { block?: BlockJson; shadow?: BlockJson }>
  next?: { block?: BlockJson; shadow?: BlockJson }
  /** free text Blockly keeps with the block; we keep the rule id, name and extras here */
  data?: string
  [k: string]: unknown
}

/** Blockly's serialised workspace (`Blockly.serialization.workspaces.save`) */
export interface WorkspaceJson {
  blocks?: { languageVersion?: number; blocks: BlockJson[] }
  variables?: unknown[]
  [k: string]: unknown
}

export type IssueKind = 'loose' | 'advanced' | 'order' | 'empty' | 'blank' | 'unknown'
/** something the generator noticed while compiling (shown as a friendly note) */
export interface Issue {
  kind: IssueKind
  text: string
  blockId?: string
}

/** what a block's `data` string holds (rule identity and details no block shows) */
export interface HatData {
  id?: string
  name?: string
  board?: string
  /** weekdays that do not fit the "every day / weekdays / weekends / one day" choices */
  days?: number[]
  /** hysteresis kept from the rule (otherwise it is worked out) */
  release?: number
}
export interface ActionData {
  level?: number
  maxRunS?: number
  /** hold: leave the band at this value (null = no band, set by rules that had none) */
  release?: number | null
}

export const readData = <T,>(b: BlockJson): T => {
  if (!b.data) return {} as T
  try {
    const v = JSON.parse(b.data)
    return v && typeof v === 'object' ? (v as T) : ({} as T)
  } catch {
    return {} as T
  }
}
export const writeData = (o: object): string | undefined => {
  const keys = Object.keys(o).filter((k) => (o as Record<string, unknown>)[k] !== undefined)
  if (!keys.length) return undefined
  return JSON.stringify(Object.fromEntries(keys.map((k) => [k, (o as Record<string, unknown>)[k]])))
}
