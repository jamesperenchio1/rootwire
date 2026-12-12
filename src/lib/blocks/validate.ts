/** Friendly live checks on a block program: wiring, missing parts, numbers that cannot happen. */
import type { Condition, Rule } from '@/engine/rules'
import type { Garden } from '@/model/garden'
import { channelOf, type GardenParts, partsOf } from './parts'
import { dur } from './say'
import type { Issue } from './types'

export type WarnLevel = 'bad' | 'warn' | 'info'
export interface Warning {
  level: WarnLevel
  text: string
  /** what the "fix" button does */
  fix?: { label: string; kind: 'wire'; item: string } | { label: string; kind: 'recipes' }
  /** the block to flash, when known */
  blockId?: string
}

const NO_TRAVERSE = new Set(['psu-12v', 'buck-5v'])

/** boards a part reaches over wires (through relays and drivers, not through power supplies) */
export function boardsReached(g: Garden, itemId: string): string[] {
  const boardIds = new Set(g.items.filter((i) => i.thing.startsWith('board-')).map((i) => i.id))
  const adj = new Map<string, Set<string>>()
  for (const w of g.wires)
    for (const [a, b] of [
      [w.from.item, w.to.item],
      [w.to.item, w.from.item],
    ] as const) {
      const s = adj.get(a) ?? new Set()
      s.add(b)
      adj.set(a, s)
    }
  const byId = new Map(g.items.map((i) => [i.id, i]))
  const seen = new Set([itemId])
  const found = new Set<string>()
  let frontier = [itemId]
  while (frontier.length) {
    const next: string[] = []
    for (const cur of frontier)
      for (const o of adj.get(cur) ?? []) {
        if (seen.has(o)) continue
        seen.add(o)
        if (boardIds.has(o)) {
          found.add(o)
          continue
        }
        if (NO_TRAVERSE.has(byId.get(o)?.thing ?? '')) continue
        next.push(o)
      }
    frontier = next
  }
  return [...found]
}

function condRefs(c: Condition, out: { item: string; channel?: string; value?: number }[]) {
  if (c.kind === 'sensor') out.push({ ...c.sensor, value: c.value })
  else if (c.kind === 'not') condRefs(c.cond, out)
  else if (c.kind === 'any') for (const x of c.conds) condRefs(x, out)
}

export function validate(g: Garden, rules: Rule[], issues: Issue[], boardId?: string, parts: GardenParts = partsOf(g)): Warning[] {
  const out: Warning[] = []
  const add = (w: Warning) => {
    if (!out.some((o) => o.text === w.text)) out.push(w)
  }
  const byId = new Map(g.items.map((i) => [i.id, i]))
  const kitItems = new Set((g.intents ?? []).flatMap((k) => k.items))

  for (const i of issues)
    add({
      level: i.kind === 'advanced' ? 'info' : i.kind === 'unknown' ? 'warn' : 'warn',
      text: i.kind === 'advanced' ? `Advanced (needs real code mode): ${i.text}` : i.text,
      blockId: i.blockId,
    })

  const checkPart = (id: string, role: string) => {
    const it = byId.get(id)
    if (!it) {
      add({ level: 'bad', text: `A part used in your blocks was removed from the garden. Pick another one in the ${role} block.` })
      return
    }
    if (kitItems.has(id) && !g.wires.some((w) => w.from.item === id || w.to.item === id)) return
    const reached = boardsReached(g, id)
    const nm = parts.nameOf(id)
    if (!reached.length)
      add({ level: 'warn', text: `${nm} isn't wired to the board yet. Open Wire it to connect it.`, fix: { label: 'Open Wire it', kind: 'wire', item: id } })
    else if (boardId && !reached.includes(boardId))
      add({ level: 'warn', text: `${nm} is wired to ${parts.nameOf(reached[0] as string)}, not to this board. Wire it here, or write this rule on that board.`, fix: { label: 'Open Wire it', kind: 'wire', item: id } })
  }

  for (const r of rules) {
    const refs: { item: string; channel?: string; value?: number }[] = []
    if (r.when.type === 'sensor') refs.push({ ...r.when.sensor, value: r.when.value })
    for (const c of r.if ?? []) condRefs(c, refs)
    for (const ref of refs) {
      checkPart(ref.item, 'sensor')
      const ch = channelOf(g, ref)
      if (ch && ref.value !== undefined && ((ch.max !== undefined && ref.value > ch.max) || (ch.min !== undefined && ref.value < ch.min)))
        add({ level: 'warn', text: `${ch.noun[0]?.toUpperCase()}${ch.noun.slice(1)} only goes from ${ch.min} to ${ch.max}${ch.unit.startsWith('(') ? '' : ` ${ch.unit}`.replace(' %', '%')}, so ${ref.value} can never happen.` })
    }
    for (const a of r.do) {
      if (a.do === 'notify') continue
      checkPart(a.target.item, a.do === 'run' ? 'Run' : a.do === 'hold' ? 'Keep on' : 'Turn')
      if (a.do === 'run' && a.forS > 1800) add({ level: 'info', text: `Running for ${dur(a.forS)} is long. Pumps and valves are always switched off after 30 minutes to stay safe.` })
    }
    if (r.when.type === 'window' && r.when.from === r.when.to) add({ level: 'warn', text: '"Between" has the same start and end time, so it never happens.' })
    if (r.when.type === 'sensor' && r.do.some((a) => a.do === 'run') && r.cooldownS === undefined)
      add({ level: 'info', text: 'Tip: add "Wait before doing this again" so the pump rests between waterings. Until then it waits 1 minute.' })
    if (r.when.type === 'every' && r.when.everyS < 5) add({ level: 'warn', text: '"Every" is very fast. Did you mean minutes?' })
    if (r.when.type === 'start' && r.do.some((a) => a.do === 'run' || a.do === 'hold')) add({ level: 'info', text: '"When the garden starts" happens once, so a "Keep on" would end straight away. Use "Between" for lights.' })
  }
  if (!rules.length && !issues.length) add({ level: 'info', text: 'Nothing here yet. Drag a "When" block into the space, or open Recipes for a ready-made one.', fix: { label: 'Recipes', kind: 'recipes' } })
  return out
}
