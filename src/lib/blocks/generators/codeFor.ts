/**
 * One call for the UI and the emulator: "the program for this board, in its language".
 * Priority: the user's hand-edited source (`program.source[boardId]`), else the generated code.
 */
import type { Garden } from '@/model/garden'
import { type CodeOptions, generateArduino } from './arduino'
import { type BoardHw, familyOf, LANGS, resolveHardware } from './hw'
import { generateMicroPython } from './micropython'
import type { Issue } from '../types'
import { rulesForBoard } from './arduino'

export type Lang = 'arduino' | 'micropython'

export interface CodeResult {
  lang: Lang
  /** what is shown / run: the user's edit if they made one */
  code: string
  /** the code the blocks generate right now */
  generated: string
  /** the user changed the code by hand */
  custom: boolean
  hw: BoardHw
  issues: Issue[]
  ext: 'ino' | 'py'
  filename: string
}

/** where hand-edited code lives in `garden.program.source` (the board's own language uses the plain board id) */
export const sourceKey = (boardId: string, lang: Lang, family: keyof typeof LANGS) => (lang === LANGS[family][0] ? boardId : `${boardId}:${lang}`)

export function defaultLang(g: Garden, boardId: string): Lang {
  const stored = g.program.blocks[boardId] as { lang?: Lang } | undefined
  const hw = resolveHardware(g, boardId, [])
  const allowed = LANGS[familyOf(hw.catalogId) ?? 'esp32']
  if (stored?.lang && allowed.includes(stored.lang)) return stored.lang
  return allowed[0] as Lang
}

export function codeFor(g: Garden, boardId: string, o: { lang?: Lang } & CodeOptions = {}): CodeResult {
  const lang = o.lang ?? defaultLang(g, boardId)
  const rules = o.rules ?? rulesForBoard(g, boardId)
  const gen = lang === 'arduino' ? generateArduino(g, boardId, { ...o, rules }) : generateMicroPython(g, boardId, { ...o, rules })
  const mine = g.program.source[sourceKey(boardId, lang, gen.hw.family)]
  const custom = typeof mine === 'string' && mine.length > 0
  const ext = lang === 'arduino' ? 'ino' : 'py'
  return {
    lang,
    code: custom ? (mine as string) : gen.code,
    generated: gen.code,
    custom,
    hw: gen.hw,
    issues: gen.issues,
    ext,
    filename: lang === 'arduino' ? 'rootwire_garden.ino' : 'main.py',
  }
}
