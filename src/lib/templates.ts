/**
 * Example gardens to start from. They never carry a location: the garden keeps yours.
 */
import { getThing } from '@/catalog/things'
import { type Garden, type GardenKind, type Item, KIND_INFO, newGarden, type Place, uid } from '@/model/garden'
import { fillContainer } from './layout'

type T = { thing: string; x: number; z: number; rot?: number; w?: number; d?: number; look?: string; fill?: string; plant?: string }

const LAYOUTS: Record<GardenKind, T[]> = {
  balcony: [
    { thing: 'planter', x: -0.6, z: 0.55, w: 1.5, fill: 'basil-sweet' },
    { thing: 'planter', x: 1.0, z: 0.55, w: 0.9, fill: 'strawberry-day-neutral', look: 'cedar' },
    { thing: 'pot-l', x: -1.1, z: -0.3, fill: 'tomato-cherry' },
    { thing: 'pot-l', x: -0.45, z: -0.35, fill: 'pepper-sweet', look: 'ceramic' },
    { thing: 'pot-m', x: 0.3, z: -0.3, fill: 'rosemary', look: 'concrete' },
    { thing: 'pot-s', x: 0.75, z: -0.4, fill: 'mint' },
    { thing: 'pot-s', x: 1.05, z: -0.35, fill: 'chive', look: 'black' },
    { thing: 'watering-can', x: 1.2, z: 0.05, rot: 0.6 },
  ],
  backyard: [
    { thing: 'fence', x: -2, z: -2.95, w: 4 },
    { thing: 'fence', x: 2, z: -2.95, w: 4 },
    { thing: 'raised-bed-xl', x: -2.2, z: -1.2, fill: 'tomato-indeterminate' },
    { thing: 'raised-bed-xl', x: 0.6, z: -1.2, fill: 'lettuce-butterhead', look: 'cedar' },
    { thing: 'raised-bed', x: -2.6, z: 1.0, fill: 'carrot' },
    { thing: 'raised-bed', x: -1.1, z: 1.0, fill: 'kale' },
    { thing: 'path', x: -0.5, z: 0.15, w: 6, d: 0.7, look: 'gravel' },
    { thing: 'rain-barrel', x: 3.4, z: -2.3 },
    { thing: 'pot-l', x: 2.6, z: -1.0, fill: 'blueberry' },
    { thing: 'row', x: 1.4, z: 1.6, w: 2.5, d: 0.6, fill: 'bean-bush' },
    { thing: 'plant', x: 2.8, z: 1.5, plant: 'apple-dwarf' },
    { thing: 'bench', x: -3.2, z: 2.4, look: 'cedar' },
  ],
  indoor: [
    { thing: 'tent', x: -0.4, z: -0.4, w: 1.2, d: 1.2 },
    { thing: 'grow-bag', x: -0.7, z: -0.7, fill: 'chili-pepper' },
    { thing: 'grow-bag', x: -0.1, z: -0.7, fill: 'tomato-cherry' },
    { thing: 'grow-bag', x: -0.7, z: -0.1, fill: 'basil-sweet' },
    { thing: 'grow-bag', x: -0.1, z: -0.1, fill: 'pepper-sweet', look: 'tan' },
    { thing: 'pot-l', x: 0.75, z: -0.75, fill: 'monstera', look: 'ceramic' },
    { thing: 'bench', x: 0.6, z: 0.75, w: 1.0, d: 0.45 },
    { thing: 'pot-m', x: 0.9, z: 0.0, fill: 'pothos', look: 'ceramic' },
  ],
  greenhouse: [
    { thing: 'raised-bed', x: -1.0, z: -1.05, w: 1.9, d: 0.7, fill: 'tomato-indeterminate' },
    { thing: 'raised-bed', x: 1.0, z: -1.05, w: 1.9, d: 0.7, fill: 'cucumber', look: 'cedar' },
    { thing: 'nft-channel', x: 0, z: 0.25, w: 3.4, fill: 'lettuce-romaine' },
    { thing: 'nft-channel', x: 0, z: 0.55, w: 3.4, fill: 'basil-sweet' },
    { thing: 'tank', x: 1.6, z: 1.15 },
    { thing: 'dwc-bucket', x: -1.6, z: 1.15, fill: 'pepper-sweet' },
    { thing: 'dwc-bucket', x: -1.15, z: 1.15, fill: 'eggplant' },
  ],
  farm: [
    ...Array.from({ length: 8 }, (_, i): T => ({ thing: 'row', x: -10, z: -10 + i * 1.4, w: 16, d: 0.6, fill: ['corn-sweet', 'potato', 'lettuce-romaine', 'cabbage', 'onion', 'carrot', 'bean-bush', 'pumpkin'][i] })),
    { thing: 'greenhouse', x: 10, z: -4, w: 12, d: 7 },
    { thing: 'nft-channel', x: 10, z: -6, w: 10, fill: 'lettuce-butterhead' },
    { thing: 'nft-channel', x: 10, z: -5.2, w: 10, fill: 'lettuce-romaine' },
    { thing: 'nft-channel', x: 10, z: -4.4, w: 10, fill: 'basil-sweet' },
    { thing: 'nft-channel', x: 10, z: -3.6, w: 10, fill: 'bok-choy' },
    { thing: 'nft-channel', x: 10, z: -2.8, w: 10, fill: 'spinach' },
    { thing: 'tank', x: 15, z: -1.2, w: 1.2, d: 0.8, h: 1 } as T,
    { thing: 'rain-barrel', x: 4.5, z: 2 },
    { thing: 'rain-barrel', x: 5.3, z: 2 },
    { thing: 'path', x: 0, z: 1.5, w: 38, d: 1.2, look: 'gravel' },
    ...Array.from({ length: 6 }, (_, i): T => ({ thing: 'plant', x: -15 + i * 4.5, z: 9, plant: ['apple-dwarf', 'peach', 'cherry', 'plum', 'apple-dwarf', 'peach'][i] })),
    ...Array.from({ length: 4 }, (_, i): T => ({ thing: 'row', x: 6 + (i % 2) * 8.5, z: 4 + Math.floor(i / 2) * 1.5, w: 7, d: 0.6, fill: ['strawberry-day-neutral', 'garlic', 'leek', 'beet'][i] })),
  ],
  // the house, zones and landscape of a property come from lib/property/starter.ts
  property: [],
}

export function templateGarden(kind: GardenKind, place?: Place): Garden {
  const g = newGarden(kind, KIND_INFO[kind].size, place)
  g.name = `My ${KIND_INFO[kind].label.toLowerCase()}`
  const planted = new Date(Date.now() - 50 * 86_400_000).toISOString()
  for (const t of LAYOUTS[kind]) {
    if (t.thing === 'plant') {
      g.items.push({ id: uid('p'), thing: 'plant', plantId: t.plant, plantedAt: planted, x: t.x, z: t.z, rot: Math.random() * 6.28 })
      continue
    }
    const th = getThing(t.thing)
    if (!th) continue
    const it: Item = { id: uid('t'), thing: t.thing, x: t.x, z: t.z, rot: t.rot ?? 0, look: t.look ?? th.looks[0]?.id }
    if (t.w) it.w = t.w
    if (t.d) it.d = t.d
    if ((t as { h?: number }).h) it.h = (t as { h?: number }).h
    g.items.push(it)
    if (t.fill) fillContainer(g, it, t.fill, planted)
  }
  return g
}
