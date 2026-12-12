/**
 * From a garden in code mode to programs the emulators can run: pick the code (the user's edit, else the generated one),
 * set its power-on clock to the world's start, compile Arduino C++ for the Uno, and say plainly which boards fall back to rules.
 */
import { codeFor } from '@/lib/blocks/generators/codeFor'
import { familyOf } from '@/lib/blocks/generators/hw'
import type { Garden } from '@/model/garden'
import { tzOffsetMin } from '../weather'
import { emulationSupport } from './bridge'
import type { EmuProgram } from './types'

export interface Prepared {
  programs: EmuProgram[]
  /** plain-English notes for the UI: which boards run real code and which use the rule runner, and why */
  notes: string[]
  /** every board that was looked at: true = runs as real code */
  boards: Record<string, boolean>
}

export type Compile = (source: string) => Promise<{ hex: string }>

/** "HH:MM:SS" and weekday (0 = Sunday) of local time at `ms` in the garden's time zone */
export function localClock(g: Garden, ms: number): { clock: string; weekday: number } {
  const off = tzOffsetMin(g.place?.timezone, ms)
  const d = new Date(ms + off * 60000)
  const p = (n: number) => String(n).padStart(2, '0')
  return { clock: `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`, weekday: d.getUTCDay() }
}

/** put the world's start time into code that starts its own clock at power-on */
export function withBootClock(code: string, clock: string, weekday: number): string {
  const secs = clock.split(':').reduce((a, v) => a * 60 + Number(v), 0)
  return code
    .replace(/(const uint32_t BOOT_CLOCK = )\d+UL;( \/\/ seconds after midnight when you power the board on \()\d\d:\d\d\)/, `$1${secs}UL;$2${clock.slice(0, 5)})`)
    .replace(/(const uint8_t BOOT_WEEKDAY = )\d;/, `$1${weekday};`)
    .replace(/^(BOOT_CLOCK = )\d+( # seconds after midnight when you power the board on \()\d\d:\d\d\)/m, `$1${secs}$2${clock.slice(0, 5)})`)
    .replace(/^(BOOT_WEEKDAY = )\d/m, `$1${weekday}`)
}

export async function prepareEmu(g: Garden, o: { startMs: number; compile: Compile }): Promise<Prepared> {
  const out: Prepared = { programs: [], notes: [], boards: {} }
  if (g.program.mode !== 'code') return out
  const { clock, weekday } = localClock(g, o.startMs)
  for (const b of g.items.filter((i) => i.thing.startsWith('board-'))) {
    const c = codeFor(g, b.id)
    const family = familyOf(c.hw.catalogId)
    const name = c.hw.boardName
    if (!family) {
      out.notes.push(`${name} runs Linux, so it uses the rule runner.`)
      out.boards[b.id] = false
      continue
    }
    const used = new Set<string>([...c.hw.sensors.map((s) => s.item)])
    const sup = emulationSupport(c.hw, used)
    if (!sup.ok) {
      out.notes.push(...sup.why)
      out.boards[b.id] = false
      continue
    }
    if (c.issues.some((i) => i.kind === 'blank')) out.notes.push(...c.issues.filter((i) => i.kind === 'blank').map((i) => i.text))
    const code = withBootClock(c.code, clock, weekday)
    try {
      if (family === 'uno') {
        const built = await o.compile(code)
        out.programs.push({ board: b.id, kind: 'avr', hex: built.hex, hw: c.hw, language: 'arduino' })
        out.notes.push(`${name} runs your sketch for real (avr8js).`)
      } else {
        out.programs.push({ board: b.id, kind: 'rp2040', main: code, hw: c.hw, language: 'micropython' })
        out.notes.push(`${name} runs your MicroPython for real (rp2040js).`)
      }
      out.boards[b.id] = true
    } catch (e) {
      out.notes.push(`${name}: the code did not compile, so the rule runner is used. ${e instanceof Error ? e.message.split('\n').slice(0, 4).join(' ') : ''}`)
      out.boards[b.id] = false
    }
  }
  return out
}
