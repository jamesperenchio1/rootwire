import { boards as boardInputs } from './boards'
import { media, methods, sources } from './methods'
import { parts as partInputs } from './parts'
import { plants as plantInputs } from './plants'
import { Board, Medium, Method, Part, Plant, Source } from './types'

export * from './types'

/** Parsed (defaults applied) and validated catalogs. Throws at import time if any entry is invalid. */
export const boards: Board[] = boardInputs.map((b) => Board.parse(b))
export const parts: Part[] = partInputs.map((p) => Part.parse(p))
export const plants: Plant[] = plantInputs.map((p) => Plant.parse(p))
export const growingMethods: Method[] = methods.map((m) => Method.parse(m))
export const growingMedia: Medium[] = media.map((m) => Medium.parse(m))
export const catalogSources: Source[] = sources.map((s) => Source.parse(s))

function index<T extends { id: string }>(list: T[], kind: string): Map<string, T> {
  const m = new Map<string, T>()
  for (const item of list) {
    if (m.has(item.id)) throw new Error(`Duplicate ${kind} id: ${item.id}`)
    m.set(item.id, item)
  }
  return m
}

const boardMap = index(boards, 'board')
const partMap = index(parts, 'part')
const plantMap = index(plants, 'plant')
const methodMap = index(growingMethods, 'method')
const mediumMap = index(growingMedia, 'medium')

export const getBoard = (id: string) => boardMap.get(id)
export const getPart = (id: string) => partMap.get(id)
export const getPlant = (id: string) => plantMap.get(id)
export const getMethod = (id: string) => methodMap.get(id)
export const getMedium = (id: string) => mediumMap.get(id)

/** Pin list for a controller board or a part, by catalog id. */
export function pinsOf(catalogId: string): { name: string }[] | undefined {
  return boardMap.get(catalogId)?.pins ?? partMap.get(catalogId)?.pins
}

/** Plants that suit a growing method. */
export const plantsForMethod = (methodId: string) => plants.filter((p) => p.methods.includes(methodId))

/** Total days from germination to the end of the last stage. */
export const cycleDays = (p: Plant) => p.stages.reduce((s, st) => s + st.days, 0)

/** Stage a plant is in after `days` since planting. */
export function stageAt(p: Plant, days: number) {
  let acc = 0
  for (const st of p.stages) {
    acc += st.days
    if (days < acc) return st
  }
  return p.stages[p.stages.length - 1] as Plant['stages'][number]
}

export const catalogStats = () => ({
  boards: boards.length,
  parts: parts.length,
  plants: plants.length,
  methods: growingMethods.length,
  media: growingMedia.length,
  estimatedPlants: plants.filter((p) => p.estimate).length,
})

const HYDRO_BED: Record<string, string> = {
  dwc: 'dwc-bucket',
  rdwc: 'dwc-bucket',
  kratky: 'tray',
  wick: 'tray',
  nft: 'nft-channel',
  'ebb-flow': 'media-bed',
  drip: 'grow-bag',
  'dutch-bucket': 'dutch-bucket',
  'deep-flow-raft': 'raft',
  'vertical-tower': 'tower',
  'vertical-rack': 'rack-tier',
  fodder: 'rack-tier',
  'aeroponics-lpa': 'tray',
  'aeroponics-hpa': 'tray',
  fogponics: 'tray',
  'aquaponics-media': 'media-bed',
  'aquaponics-nft': 'nft-channel',
  'aquaponics-raft': 'raft',
  'greenhouse-bench': 'tray',
}

/** The bed or container a growing method normally uses (matches the IR BedKind enum). */
export function bedKindFor(methodId: string, field = false): string {
  if (HYDRO_BED[methodId]) return HYDRO_BED[methodId]
  if (methodId === 'soil-container') return 'pot'
  if (methodId === 'in-ground' || methodId === 'no-dig' || field) return 'row'
  return 'raised-bed'
}
