/**
 * Things you can place in the garden (not plants and not electronics).
 * Sizes in metres. `looks` are material choices the renderer knows.
 */

export type ThingGroup = 'beds' | 'hydro' | 'water' | 'structures'

export type Look = { id: string; name: string; swatch: string }

export interface Thing {
  id: string
  name: string
  group: ThingGroup
  /** default footprint and height */
  size: { w: number; d: number; h: number }
  /** round footprint (pots, buckets, barrels) */
  round?: boolean
  /** the user can change width/depth */
  resizable?: boolean
  /** plants can go in it */
  holdsPlants?: boolean
  /** soil depth for watering maths, metres */
  soilDepth?: number
  /** water capacity, litres (tanks) */
  capacityL?: number
  looks: Look[]
  /** short help line */
  hint: string
}

const POT_LOOKS: Look[] = [
  { id: 'terracotta', name: 'Terracotta', swatch: '#C2683A' },
  { id: 'black', name: 'Black plastic', swatch: '#222222' },
  { id: 'ceramic', name: 'White ceramic', swatch: '#EDEBE6' },
  { id: 'concrete', name: 'Concrete', swatch: '#9A9A96' },
]
const TIMBER_LOOKS: Look[] = [
  { id: 'pine', name: 'Pine', swatch: '#C9A06B' },
  { id: 'cedar', name: 'Cedar', swatch: '#8E5A3B' },
  { id: 'steel', name: 'Galvanised steel', swatch: '#A9B0B5' },
  { id: 'stone', name: 'Stone', swatch: '#8C8478' },
]

export const things: Thing[] = [
  // ---- beds & pots ----
  { id: 'pot-s', name: 'Small pot', group: 'beds', size: { w: 0.25, d: 0.25, h: 0.22 }, round: true, holdsPlants: true, soilDepth: 0.2, looks: POT_LOOKS, hint: '25 cm · herbs' },
  { id: 'pot-m', name: 'Medium pot', group: 'beds', size: { w: 0.35, d: 0.35, h: 0.32 }, round: true, holdsPlants: true, soilDepth: 0.3, looks: POT_LOOKS, hint: '35 cm · peppers' },
  { id: 'pot-l', name: 'Large pot', group: 'beds', size: { w: 0.5, d: 0.5, h: 0.45 }, round: true, holdsPlants: true, soilDepth: 0.42, looks: POT_LOOKS, hint: '50 cm · tomatoes' },
  { id: 'grow-bag', name: 'Grow bag', group: 'beds', size: { w: 0.4, d: 0.4, h: 0.3 }, round: true, holdsPlants: true, soilDepth: 0.28, looks: [ { id: 'felt', name: 'Black felt', swatch: '#2E2E2E' }, { id: 'tan', name: 'Tan felt', swatch: '#B59C77' } ], hint: '40 cm fabric' },
  { id: 'seed-tray', name: 'Seed tray with dome', group: 'beds', size: { w: 0.54, d: 0.28, h: 0.08 }, resizable: false, holdsPlants: true, soilDepth: 0.04, looks: [ { id: 'black', name: 'Black tray, clear dome', swatch: '#222222' } ], hint: 'Seeds and cuttings, under a humid dome' },
  { id: 'planter', name: 'Planter box', group: 'beds', size: { w: 0.9, d: 0.3, h: 0.3 }, resizable: true, holdsPlants: true, soilDepth: 0.26, looks: TIMBER_LOOKS, hint: 'Balcony rail' },
  { id: 'raised-bed', name: 'Raised bed', group: 'beds', size: { w: 1.2, d: 0.6, h: 0.3 }, resizable: true, holdsPlants: true, soilDepth: 0.3, looks: TIMBER_LOOKS, hint: 'Resizable' },
  { id: 'raised-bed-xl', name: 'Big raised bed', group: 'beds', size: { w: 2.4, d: 1.2, h: 0.4 }, resizable: true, holdsPlants: true, soilDepth: 0.4, looks: TIMBER_LOOKS, hint: '2.4 × 1.2 m' },
  { id: 'row', name: 'In-ground row', group: 'beds', size: { w: 3, d: 0.6, h: 0.05 }, resizable: true, holdsPlants: true, soilDepth: 0.4, looks: [ { id: 'soil', name: 'Bare soil', swatch: '#5A3E2B' }, { id: 'mulch', name: 'Mulched', swatch: '#6E4B33' } ], hint: 'Dig straight in' },
  // ---- hydro ----
  { id: 'bato-bucket', name: 'Bato (Dutch) bucket', group: 'hydro', size: { w: 0.3, d: 0.3, h: 0.3 }, round: true, holdsPlants: true, soilDepth: 0.26, capacityL: 19, looks: [ { id: 'black', name: 'Black', swatch: '#222222' }, { id: 'white', name: 'White', swatch: '#EDEBE6' } ], hint: 'Media + drip, drains out' },
  { id: 'dwc-bucket', name: 'DWC bucket', group: 'hydro', size: { w: 0.3, d: 0.3, h: 0.38 }, round: true, holdsPlants: true, capacityL: 19, looks: [ { id: 'black', name: 'Black', swatch: '#222222' }, { id: 'white', name: 'White', swatch: '#EDEBE6' } ], hint: 'Roots in water' },
  { id: 'nft-channel', name: 'NFT channel', group: 'hydro', size: { w: 2, d: 0.1, h: 0.9 }, resizable: true, holdsPlants: true, looks: [ { id: 'white', name: 'White', swatch: '#F2F0EA' } ], hint: 'Film of water' },
  { id: 'tower', name: 'Grow tower', group: 'hydro', size: { w: 0.45, d: 0.45, h: 1.6 }, round: true, holdsPlants: true, capacityL: 70, looks: [ { id: 'white', name: 'White', swatch: '#F2F0EA' } ], hint: '20+ plants upright' },
  // ---- water ----
  { id: 'tank', name: 'Water tank', group: 'water', size: { w: 0.5, d: 0.35, h: 0.4 }, capacityL: 60, looks: [ { id: 'black', name: 'Black', swatch: '#202020' }, { id: 'clear', name: 'See-through', swatch: '#B9DCF2' } ], hint: '60 L' },
  { id: 'rain-barrel', name: 'Rain barrel', group: 'water', size: { w: 0.6, d: 0.6, h: 0.9 }, round: true, capacityL: 200, looks: [ { id: 'green', name: 'Green', swatch: '#3F6B3A' }, { id: 'oak', name: 'Oak barrel', swatch: '#7A5232' } ], hint: '200 L · catches rain' },
  // ---- room air: appliances with their own thermostat or hygrostat (the sim lives in engine/hydro/room.ts) ----
  { id: 'dehumidifier', name: 'Dehumidifier', group: 'structures', size: { w: 0.3, d: 0.22, h: 0.5 }, looks: [ { id: 'white', name: 'White', swatch: '#ECEBE6' } ], hint: 'Pulls water out of humid air' },
  { id: 'humidifier', name: 'Humidifier', group: 'structures', size: { w: 0.2, d: 0.2, h: 0.28 }, round: true, looks: [ { id: 'white', name: 'White', swatch: '#ECEBE6' } ], hint: 'Adds moisture when the air is dry' },
  { id: 'ac-unit', name: 'Air conditioner', group: 'structures', size: { w: 0.7, d: 0.3, h: 0.28 }, looks: [ { id: 'white', name: 'White', swatch: '#ECEBE6' } ], hint: 'Cools and dries the room' },
  { id: 'heater', name: 'Heater', group: 'structures', size: { w: 0.3, d: 0.15, h: 0.3 }, looks: [ { id: 'black', name: 'Black', swatch: '#2A2A2A' } ], hint: 'Keeps cold nights off the plants' },
  { id: 'circ-fan', name: 'Circulation fan', group: 'structures', size: { w: 0.22, d: 0.22, h: 0.3 }, round: true, looks: [ { id: 'black', name: 'Black', swatch: '#2A2A2A' } ], hint: 'Moves air over the leaves' },
  { id: 'tap', name: 'Garden tap', group: 'water', size: { w: 0.15, d: 0.15, h: 0.7 }, looks: [ { id: 'brass', name: 'Brass', swatch: '#B8913A' } ], hint: 'Mains water' },
  { id: 'watering-can', name: 'Watering can', group: 'water', size: { w: 0.45, d: 0.2, h: 0.3 }, looks: [ { id: 'green', name: 'Green', swatch: '#3C8F4A' }, { id: 'zinc', name: 'Zinc', swatch: '#A9B0B5' } ], hint: 'Water by hand' },
  // ---- structures ----
  { id: 'greenhouse', name: 'Greenhouse', group: 'structures', size: { w: 3, d: 2, h: 2.3 }, resizable: true, looks: [ { id: 'alu', name: 'Aluminium', swatch: '#C8CDD1' }, { id: 'green', name: 'Green frame', swatch: '#2F5B3A' } ], hint: 'Glass house' },
  { id: 'tent', name: 'Grow tent', group: 'structures', size: { w: 1.2, d: 1.2, h: 2 }, resizable: true, looks: [ { id: 'black', name: 'Black', swatch: '#1C1C1C' } ], hint: 'Indoor, light-tight' },
  { id: 'trellis', name: 'Trellis', group: 'structures', size: { w: 1.2, d: 0.05, h: 1.8 }, resizable: true, looks: [ { id: 'pine', name: 'Timber', swatch: '#C9A06B' }, { id: 'steel', name: 'Steel', swatch: '#A9B0B5' } ], hint: 'Climbers tie to it' },
  { id: 'net-trellis', name: 'Net trellis', group: 'structures', size: { w: 1.2, d: 0.05, h: 1.5 }, resizable: true, looks: [ { id: 'steel', name: 'Poles + net', swatch: '#A9B0B5' } ], hint: 'SCROG / peas' },
  { id: 'ladder', name: 'Ladder', group: 'structures', size: { w: 0.5, d: 0.1, h: 2.4 }, looks: [ { id: 'alu', name: 'Aluminium', swatch: '#C8CDD1' }, { id: 'pine', name: 'Timber', swatch: '#C9A06B' } ], hint: 'Walk into it to climb, for high shelves and lights' },
  { id: 'path', name: 'Path', group: 'structures', size: { w: 2, d: 0.6, h: 0.02 }, resizable: true, looks: [ { id: 'paving', name: 'Paving', swatch: '#B9B2A6' }, { id: 'gravel', name: 'Gravel', swatch: '#9C968C' }, { id: 'bark', name: 'Bark chips', swatch: '#6B4A30' } ], hint: 'Resizable' },
  { id: 'fence', name: 'Fence', group: 'structures', size: { w: 2, d: 0.05, h: 1.2 }, resizable: true, looks: [ { id: 'pine', name: 'Pine', swatch: '#C9A06B' }, { id: 'dark', name: 'Dark timber', swatch: '#4B3324' } ], hint: '2 m panel' },
  { id: 'bench', name: 'Potting bench', group: 'structures', size: { w: 1.2, d: 0.5, h: 0.85 }, resizable: true, looks: TIMBER_LOOKS.slice(0, 2), hint: 'Work table' },
]

const byId = new Map(things.map((t) => [t.id, t]))
export const getThing = (id: string) => byId.get(id)

export const GROUPS: { id: ThingGroup; name: string }[] = [
  { id: 'beds', name: 'Beds & pots' },
  { id: 'hydro', name: 'Hydroponics' },
  { id: 'water', name: 'Water' },
  { id: 'structures', name: 'Structures' },
]
