/**
 * "Download sketch": the current program as the file each board actually runs — an Arduino `.ino`
 * for the Uno and the ESP32, `main.py` (MicroPython) for the Pico. Uses the same generators the
 * code panel and the emulator use, so what you download is what you saw.
 *
 * Pure: the sheet writes the Blob and the browser saves it.
 */
import { getSmart } from '@/catalog/smart'
import { codeFor, type Lang, rulesForBoard } from './blocks/generators'
import { slug } from './wiringDoc'
import type { Garden } from '@/model/garden'

export interface SketchFile {
  boardId: string
  /** the board's name, e.g. "Arduino Uno R3" */
  board: string
  /** e.g. "my-garden-uno.ino" */
  filename: string
  code: string
  lang: Lang
  ext: 'ino' | 'py'
  /** the user edited the code by hand, so this is their version */
  custom: boolean
  /** plain-English notices from the generator */
  issues: string[]
}

export interface SketchBundle {
  files: SketchFile[]
  /** true when there is nothing worth downloading */
  empty: boolean
  /** why, in plain English, when `empty` */
  reason?: string
  /** boards that had no program, so were left out */
  skipped: string[]
}

export function sketchesFor(g: Garden): SketchBundle {
  const boards = g.items.filter((it) => !!getSmart(it.thing)?.isBoard)
  if (!boards.length)
    return {
      files: [],
      empty: true,
      skipped: [],
      reason: 'There is no board in this garden yet, so there is no sketch to download. Add an Arduino, ESP32 or Pico from the parts list first.',
    }
  const files: SketchFile[] = []
  const skipped: string[] = []
  for (const b of boards) {
    const name = b.label ?? getSmart(b.thing)?.name ?? 'Board'
    const res = codeFor(g, b.id)
    const rules = rulesForBoard(g, b.id)
    // nothing saved for it and no blocks that concern it: downloading would hand over a blank sketch
    if (!res.custom && rules.length === 0) {
      skipped.push(name)
      continue
    }
    files.push({
      boardId: b.id,
      board: name,
      filename: `${slug(g.name)}-${slug(name)}.${res.ext}`,
      code: res.code,
      lang: res.lang,
      ext: res.ext,
      custom: res.custom,
      issues: res.issues.filter((i) => i.kind !== 'empty').map((i) => i.text),
    })
  }
  if (!files.length)
    return {
      files,
      empty: true,
      skipped,
      reason: `The program is empty: nothing is in the blocks editor for ${listWords(skipped)} yet. Open the blocks editor, add a few blocks, then download the sketch.`,
    }
  return { files, empty: false, skipped }
}

/** "a and b", "a, b and c" */
function listWords(items: string[]): string {
  const list = items.filter(Boolean)
  if (list.length <= 1) return list[0] ?? 'your board'
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`
}

/** one line per file, for the toast after a download */
export const sketchSummary = (b: SketchBundle): string =>
  b.files.length === 1 ? `Downloaded ${b.files[0]?.filename ?? 'the sketch'}` : `Downloaded ${b.files.length} sketches`
