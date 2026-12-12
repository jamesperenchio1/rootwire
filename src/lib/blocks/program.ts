/**
 * Loading and saving a board's block program in `garden.program.blocks` (the engine's contract):
 *   blocks[boardId] = { workspace, rules }      (or blocks['@rules'] when the garden has no board)
 * First time the editor opens, kit default rules (`defaultRules`) are turned into blocks.
 */
import { collectRules, defaultRules, RULES_KEY, type Rule } from '@/engine/rules'
import type { Garden } from '@/model/garden'
import { assignBoards } from '@/lib/wiring/circuit'
import { fromRules } from './fromRules'
import type { WorkspaceJson } from './types'

export interface StoredProgram {
  workspace?: WorkspaceJson
  rules?: Rule[]
}

export const programKey = (boardId?: string) => boardId ?? RULES_KEY

export interface LoadedProgram {
  workspace: WorkspaceJson
  /** the workspace was made from existing rules (nothing was saved by the editor yet) */
  seeded: boolean
  /** default rules that belong to other boards: kept in `@rules` on first save so they do not vanish */
  remainder: Rule[]
}

/** which board looks after a rule (by the parts it touches) */
function boardOfRule(g: Garden, r: Rule, assigned: Map<string, string>): string | undefined {
  if (r.board) return r.board
  const ids: string[] = []
  if (r.when.type === 'sensor') ids.push(r.when.sensor.item)
  for (const a of r.do) if (a.do !== 'notify') ids.push(a.target.item)
  for (const id of ids) {
    const b = assigned.get(id)
    if (b) return b
  }
  return undefined
}

export function loadProgram(g: Garden, boardId?: string): LoadedProgram {
  const stored = g.program.blocks[programKey(boardId)] as StoredProgram | undefined
  if (stored?.workspace?.blocks) return { workspace: stored.workspace, seeded: false, remainder: [] }
  if (stored?.rules?.length) return { workspace: fromRules(stored.rules, { garden: g }), seeded: true, remainder: [] }
  const existing = collectRules(g)
  const all = existing ?? defaultRules(g)
  const boards = g.items.filter((i) => !!i.thing.startsWith('board-'))
  let mine = all
  if (boardId && boards.length > 1) {
    const asg = assignBoards(g)
    mine = all.filter((r) => (boardOfRule(g, r, asg) ?? boardId) === boardId)
  }
  // rules already stored under other keys stay where they are; only unstored defaults need a new home
  const remainder = existing ? [] : all.filter((r) => !mine.includes(r))
  return { workspace: fromRules(mine, { garden: g }), seeded: mine.length > 0, remainder }
}

/** write the program into a garden draft (call inside `useGarden.edit`) */
export function saveProgram(d: Garden, boardId: string | undefined, workspace: WorkspaceJson, rules: Rule[], remainder: Rule[] = []) {
  const key = programKey(boardId)
  const prev = (d.program.blocks[key] ?? {}) as Record<string, unknown>
  d.program.blocks[key] = { ...prev, workspace, rules: boardId ? rules.map((r) => ({ ...r, board: r.board ?? boardId })) : rules }
  if (remainder.length && key !== RULES_KEY && !d.program.blocks[RULES_KEY]) d.program.blocks[RULES_KEY] = { rules: remainder }
}

/** every rule in the garden as the engine will run them (what the "Try it" button loads) */
export const rulesNow = (g: Garden): Rule[] => collectRules(g) ?? defaultRules(g)

/** the board a "Brain" button should open for an item: the board itself, a box holding one, or the board of a kit */
export function brainBoardFor(g: Garden, itemId: string): string | undefined {
  const it = g.items.find((i) => i.id === itemId)
  if (!it) return undefined
  const isBoard = (i: { thing: string }) => i.thing.startsWith('board-')
  if (isBoard(it)) return it.id
  const inside = g.items.find((i) => i.parent === it.id && isBoard(i))
  if (inside) return inside.id
  const kit = (g.intents ?? []).find((k) => k.target === it.id || k.items.includes(it.id))
  const kb = kit?.items.map((id) => g.items.find((i) => i.id === id)).find((i) => i && isBoard(i))
  if (kb) return kb.id
  return assignBoards(g).get(itemId)
}

export const boardsOf = (g: Garden) => g.items.filter((i) => i.thing.startsWith('board-'))
