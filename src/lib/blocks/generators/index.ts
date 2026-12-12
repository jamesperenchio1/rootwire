import type { Garden } from '@/model/garden'
import { toRules } from '../toRules'
import type { Issue, WorkspaceJson } from '../types'

/** Something that turns a block program into runnable output for one board. See README.md. */
export interface BlockGenerator<Out = string> {
  id: string
  /** what the user sees ("Arduino C++") */
  label: string
  /** file extension for export */
  ext?: string
  generate(ws: WorkspaceJson, garden: Garden, boardId: string): { output: Out; issues: Issue[] }
}

/** the rule generator is the reference; M4 registers `arduino` and `micropython` here */
export const ruleGenerator: BlockGenerator<ReturnType<typeof toRules>['rules']> = {
  id: 'rules',
  label: 'Simulator rules',
  generate(ws, _garden, boardId) {
    const r = toRules(ws, { boardId })
    return { output: r.rules, issues: r.issues }
  },
}

export const GENERATORS: BlockGenerator<unknown>[] = [ruleGenerator as BlockGenerator<unknown>]
