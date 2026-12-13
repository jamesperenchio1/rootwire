/**
 * The guided start: a short chain of goals that teaches the loop (sow, sell, grow, automate), each paying a bonus.
 * After the last one the game goes on with endless contracts and ever pricier upgrades and land.
 */
import { getSmart } from '@/catalog/smart'
import { getThing } from '@/catalog/things'
import type { Garden } from '@/model/garden'
import { levelOf } from './balance'
import type { GameState } from './state'

export interface Goal {
  id: string
  title: string
  hint: string
  reward: number
  done: (s: GameState, g: Garden) => boolean
  /** progress text while it is open */
  progress?: (s: GameState, g: Garden) => string
}

const count = (g: Garden, test: (thing: string) => boolean) => g.items.filter((i) => test(i.thing)).length
const plantsIn = (g: Garden) => count(g, (t) => t === 'plant')
const holders = (g: Garden) => count(g, (t) => !!getThing(t)?.holdsPlants)
const smart = (g: Garden, test: (id: string) => boolean) => g.items.filter((i) => !!getSmart(i.thing) && test(i.thing)).length
const lvl = (s: GameState) => levelOf(s.xp)

export const GOALS: Goal[] = [
  { id: 'sow', title: 'Sow your first seeds', hint: 'Open Plants, pick a crop and tap your bed. It fills the whole bed.', reward: 80, done: (_s, g) => plantsIn(g) >= 3, progress: (_s, g) => `${Math.min(3, plantsIn(g))} / 3 plants` },
  { id: 'sell', title: 'Pick and sell your first crop', hint: 'Time is running. When a plant says ripe, select it and Harvest, or press Pick all ripe.', reward: 120, done: (s) => s.picked >= 1 },
  { id: 'earn500', title: 'Earn 500 coins from crops', hint: 'Keep the beds full. Seeds are cheap and crops pay many times over.', reward: 200, done: (s) => s.earned >= 500, progress: (s) => `${Math.floor(Math.min(500, s.earned))} / 500` },
  { id: 'bed2', title: 'Have two beds or pots', hint: 'Open Beds & pots. More ground under crops means more coins every day.', reward: 200, done: (_s, g) => holders(g) >= 2, progress: (_s, g) => `${Math.min(2, holders(g))} / 2` },
  { id: 'lvl3', title: 'Reach level 3', hint: 'Every coin you earn is XP too. Level 3 opens the Harvest crew.', reward: 250, done: (s) => lvl(s) >= 3, progress: (s) => `level ${lvl(s)} / 3` },
  { id: 'crew', title: 'Hire a harvest crew', hint: 'Open Farm, Upgrades. A crew picks and sells ripe crops for you, even while you build.', reward: 350, done: (s) => (s.up.crew ?? 0) >= 1 },
  { id: 'land', title: 'Buy more land', hint: 'Open Farm, Land. Each purchase makes the plot two metres wider and deeper.', reward: 400, done: (s) => s.land >= 1 },
  { id: 'earn3k', title: 'Earn 3,000 coins from crops', hint: 'Diversify. Prices fall when you flood the market with one crop.', reward: 600, done: (s) => s.earned >= 3000, progress: (s) => `${Math.floor(Math.min(3000, s.earned))} / 3,000` },
  { id: 'brain', title: 'Make it water itself', hint: 'At level 3 and up: a board, a soil sensor and a pump from Smart parts. Wire them and it runs the beds without you.', reward: 900, done: (_s, g) => smart(g, (id) => !!getSmart(id)?.isBoard) >= 1 && smart(g, (id) => id.startsWith('pump-') || id === 'valve-solenoid') >= 1 },
  { id: 'lvl8', title: 'Reach level 8', hint: 'Tomatoes, berries and hydro are waiting up there.', reward: 1500, done: (s) => lvl(s) >= 8, progress: (s) => `level ${lvl(s)} / 8` },
  { id: 'hydro', title: 'Grow something without soil', hint: 'Hydro tab: a Dutch bucket or a DWC bucket. Plants in water grow fast but need a pump and a sensor.', reward: 2500, done: (_s, g) => count(g, (t) => ['bato-bucket', 'dwc-bucket', 'nft-channel', 'tower'].includes(t)) >= 1 },
  { id: 'earn50k', title: 'Earn 50,000 coins from crops', hint: 'Automate everything. A farm that runs itself is the point.', reward: 8000, done: (s) => s.earned >= 50000, progress: (s) => `${Math.floor(Math.min(50000, s.earned)).toLocaleString()} / 50,000` },
]
