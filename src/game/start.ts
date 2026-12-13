import { getThing } from '@/catalog/things'
import { type Garden, newGarden, uid } from '@/model/garden'
import { START_PLOT } from './balance'

/** a new game: a small plot, one raised bed, and the coins to get going */
export function newGameGarden(): Garden {
  const g = newGarden('backyard', { ...START_PLOT })
  g.name = 'My farm'
  g.game = { v: 1 }
  g.soil = 'loam'
  g.items.push({ id: uid('t'), thing: 'raised-bed', x: 0, z: 0, rot: 0, look: getThing('raised-bed')?.looks[0]?.id })
  return g
}
