import type { Garden } from '@/model/garden'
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
