/** The Connect water tool: pick a source, then a destination. Talks to the store. */
import { getPipeType } from '@/catalog/pipes'
import { getSmart } from '@/catalog/smart'
import { getThing } from '@/catalog/things'
import type { Garden } from '@/model/garden'
import { addFitting, connectPipe, endName, isSource, isTarget, itemOf, nearestT, pipeLength, teeEnd } from './pipes'
import { useGarden } from './store'

const WORD: Record<string, string> = { pipe: 'Pipe', drip: 'Drip line', soaker: 'Soaker hose', hose: 'Hose', sprinkler: 'Sprinkler' }

export function nameOfItem(g: Garden, id: string, article = true): string {
  const it = itemOf(g, id)
  if (!it) return 'something'
  const n = it.label ?? (it.thing === 'plant' ? 'plant' : (getThing(it.thing)?.name ?? getSmart(it.thing)?.name ?? it.thing).toLowerCase())
  if (it.label || !article) return n
  return it.thing === 'tap' ? 'the tap' : `the ${n}`
}

/** "Hose from the tap to the raised bed (6.2 m)" */
export function describePipe(g: Garden, pipeId: string): string {
  const p = g.pipes.find((x) => x.id === pipeId)
  const t = p && getPipeType(p.kind)
  if (!p || !t) return 'Pipe added'
  const n = (e: typeof p.from) => (e.item && itemOf(g, e.item) ? nameOfItem(g, e.item) : endName(g, e))
  return `${WORD[t.kind] ?? 'Pipe'} from ${n(p.from)} to ${n(p.to)} (${(Math.round(pipeLength(p) * 10) / 10).toFixed(1)} m)`
}

/** an item was tapped while the tool is on */
export function pickItem(id: string) {
  const s = useGarden.getState()
  const g = s.garden
  const c = s.connecting
  if (!g || !c) return
  const it = itemOf(g, id)
  if (!it) return
  if (!c.from) {
    if (!isSource(g, it)) return s.say('Water starts at a tap, tank or pump. Tap one of those first.', true)
    s.connect({ from: { item: id } })
    return
  }
  if (!isTarget(g, it) || (c.from.item === id && it.thing !== 'tank')) return s.say('Water can go to a bed, pot, plant or tank. Tap one of those.', true)
  let newId = ''
  const from = c.from
  s.edit((d) => {
    const fromEnd = from.pipe ? teeEnd(d, from.pipe, from.fitting ?? '') : { item: from.item, x: 0, z: 0 }
    newId = connectPipe(d, fromEnd, { item: id, x: 0, z: 0 }).id
  })
  const g2 = useGarden.getState().garden
  useGarden.setState({ connecting: undefined, selectedPipe: newId, selected: undefined })
  if (g2) s.say(describePipe(g2, newId))
}

/** a pipe was tapped while the tool is on (only as a starting point: branch off it) */
export function pickPipe(pipeId: string, x: number, z: number) {
  const s = useGarden.getState()
  const g = s.garden
  const c = s.connecting
  if (!g || !c) return
  if (c.from) return s.say('Water goes into a bed, pot, plant or tank. Tap one of those.', true)
  const p = g.pipes.find((q) => q.id === pipeId)
  if (!p) return
  let fid = ''
  s.edit((d) => {
    const dp = d.pipes.find((q) => q.id === pipeId)
    if (dp) fid = addFitting(d, pipeId, 'tee', nearestT(dp, x, z))?.id ?? ''
  })
  if (fid) {
    s.connect({ from: { pipe: pipeId, fitting: fid } })
    s.say('Branching off here. Now tap where the water should go.')
  }
}
