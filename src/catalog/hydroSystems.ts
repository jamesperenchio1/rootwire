/**
 * How each growing method is *physically built*.
 *
 * `methods.ts` says what a method is and what it needs (pump, air, reservoir...). This table says what
 * shape it takes on the ground and which numbers the builder should ask for. Every id in
 * `growingMethods` must appear here: a method you can read about but cannot build is a bug, and
 * `hydroSystems.test.ts` guards it.
 *
 * Ids are cross-referenced with `methods.ts`; nothing here is rendered as a method name — that comes
 * from the catalog — so the copy stays in one place.
 */

/** The physical family a build belongs to. `hydro.ts` turns one of these into a layout. */
export type HydroShape =
  | 'nft'
  | 'rack'
  | 'dwc'
  | 'rdwc'
  | 'tower'
  | 'ebb'
  | 'aeroponic'
  | 'fog'
  | 'kratky'
  | 'dutch'
  | 'drip'
  | 'wick'
  | 'raft'
  | 'aquaponic'
  | 'fodder'
  | 'bed'
  | 'pot'
  | 'row'
  | 'bench'
  | 'wicking-bed'

/** Config fields that actually change a build of this shape. Others are still accepted, just unused. */
export type HydroField = 'sites' | 'lengthM' | 'rows' | 'spacingM' | 'pipeMm' | 'tubeMm' | 'flowLph' | 'reservoirL' | 'medium'

export interface HydroSystem {
  /** id from `catalog/methods.ts` */
  method: string
  /** the build family */
  kind: HydroShape
  /** what one build is called, e.g. "NFT channel run" */
  name: string
  /** one plain line for the picker */
  build: string
  /** what one site is called: net pot, bucket, pocket, tray cell… */
  site: string
  /** bulk tank the shape needs */
  tank: 'reservoir' | 'fish-tank' | 'none'
  /** the numbers that matter for this shape, in the order the configurator shows them */
  fields: HydroField[]
}

const HYDRO_FIELDS: HydroField[] = ['sites', 'rows', 'lengthM', 'spacingM', 'pipeMm', 'tubeMm', 'flowLph', 'reservoirL', 'medium']
const PASSIVE_FIELDS: HydroField[] = ['sites', 'rows', 'lengthM', 'spacingM', 'reservoirL', 'medium']
const SOIL_FIELDS: HydroField[] = ['sites', 'rows', 'lengthM', 'spacingM', 'medium']
const BUCKET_FIELDS: HydroField[] = ['sites', 'rows', 'spacingM', 'medium']
const WICK_FIELDS: HydroField[] = ['sites', 'rows', 'spacingM', 'reservoirL', 'medium']
const DRIP_FIELDS: HydroField[] = ['sites', 'rows', 'lengthM', 'spacingM', 'pipeMm', 'flowLph', 'reservoirL', 'medium']

export const hydroSystems: HydroSystem[] = [
  // ----- soil & substrate (still buildable: rows, lengths and counts all apply) -----
  {
    method: 'soil-container',
    kind: 'pot',
    name: 'Pot run',
    build: 'A row of pots or grow bags, filled and planted.',
    site: 'pot',
    tank: 'none',
    fields: SOIL_FIELDS,
  },
  {
    method: 'raised-bed',
    kind: 'bed',
    name: 'Raised beds',
    build: 'Framed beds of soil, laid out side by side.',
    site: 'plant',
    tank: 'none',
    fields: SOIL_FIELDS,
  },
  {
    method: 'in-ground',
    kind: 'row',
    name: 'In-ground rows',
    build: 'Rows dug straight into the plot.',
    site: 'plant',
    tank: 'none',
    fields: SOIL_FIELDS,
  },
  {
    method: 'no-dig',
    kind: 'row',
    name: 'No-dig rows',
    build: 'Compost-topped rows on undisturbed ground.',
    site: 'plant',
    tank: 'none',
    fields: SOIL_FIELDS,
  },
  {
    method: 'wicking-bed',
    kind: 'wicking-bed',
    name: 'Wicking bed',
    build: 'One bed over a water reservoir; it wicks up from below.',
    site: 'plant',
    tank: 'reservoir',
    fields: PASSIVE_FIELDS,
  },
  {
    method: 'greenhouse-bench',
    kind: 'bench',
    name: 'Benches & trays',
    build: 'Benches with trays of pots on top.',
    site: 'pot',
    tank: 'none',
    fields: SOIL_FIELDS,
  },
  {
    method: 'drip',
    kind: 'drip',
    name: 'Drip run',
    build: 'A reservoir, a pump and a drip line along every row.',
    site: 'pot',
    tank: 'reservoir',
    fields: DRIP_FIELDS,
  },
  {
    method: 'dutch-bucket',
    kind: 'dutch',
    name: 'Dutch buckets',
    build: 'Buckets fed by drip, draining back to one reservoir.',
    site: 'bucket',
    tank: 'reservoir',
    fields: DRIP_FIELDS,
  },
  // ----- passive water culture -----
  {
    method: 'kratky',
    kind: 'kratky',
    name: 'Kratky jars',
    build: 'One sealed jar per plant. No pump, no power.',
    site: 'jar',
    tank: 'none',
    fields: BUCKET_FIELDS,
  },
  {
    method: 'wick',
    kind: 'wick',
    name: 'Wick pots',
    build: 'Pots over a shared reservoir, joined by wicks.',
    site: 'pot',
    tank: 'reservoir',
    fields: WICK_FIELDS,
  },
  {
    method: 'dwc',
    kind: 'dwc',
    name: 'DWC buckets',
    build: 'A bucket of aerated water per plant, with an air pump.',
    site: 'bucket',
    tank: 'none',
    fields: BUCKET_FIELDS,
  },
  {
    method: 'rdwc',
    kind: 'rdwc',
    name: 'RDWC loop',
    build: 'Buckets linked to a control reservoir with a circulation pump.',
    site: 'bucket',
    tank: 'reservoir',
    fields: HYDRO_FIELDS,
  },
  // ----- circulating film & flood -----
  {
    method: 'nft',
    kind: 'nft',
    name: 'NFT channel run',
    build: 'Channels over a reservoir, fed by one pump.',
    site: 'net pot',
    tank: 'reservoir',
    fields: HYDRO_FIELDS,
  },
  {
    method: 'ebb-flow',
    kind: 'ebb',
    name: 'Flood table',
    build: 'A table that floods on a timer and drains back.',
    site: 'net pot',
    tank: 'reservoir',
    fields: HYDRO_FIELDS,
  },
  {
    method: 'deep-flow-raft',
    kind: 'raft',
    name: 'Raft pond',
    build: 'A shallow aerated pond with floating rafts.',
    site: 'net pot',
    tank: 'reservoir',
    fields: HYDRO_FIELDS,
  },
  {
    method: 'vertical-tower',
    kind: 'tower',
    name: 'Grow towers',
    build: 'Tall columns fed from the top; water trickles down the pockets.',
    site: 'pocket',
    tank: 'reservoir',
    fields: HYDRO_FIELDS,
  },
  {
    method: 'vertical-rack',
    kind: 'rack',
    name: 'Tiered rack',
    build: 'Stacked channel tiers under lights, one feed per tier.',
    site: 'net pot',
    tank: 'reservoir',
    fields: HYDRO_FIELDS,
  },
  {
    method: 'fodder',
    kind: 'fodder',
    name: 'Fodder trays',
    build: 'Shallow trays on a bench, sprayed or flooded on a timer.',
    site: 'tray',
    tank: 'reservoir',
    fields: HYDRO_FIELDS,
  },
  // ----- aeroponic -----
  {
    method: 'aeroponics-lpa',
    kind: 'aeroponic',
    name: 'Low-pressure aero chamber',
    build: 'A misting chamber over a reservoir, with spray nozzles.',
    site: 'net pot',
    tank: 'reservoir',
    fields: HYDRO_FIELDS,
  },
  {
    method: 'aeroponics-hpa',
    kind: 'aeroponic',
    name: 'High-pressure aero chamber',
    build: 'The same chamber with a high-pressure pump, accumulator and solenoid.',
    site: 'net pot',
    tank: 'reservoir',
    fields: HYDRO_FIELDS,
  },
  {
    method: 'fogponics',
    kind: 'fog',
    name: 'Fog chamber',
    build: 'A chamber fogged by ultrasonic discs instead of nozzles.',
    site: 'net pot',
    tank: 'reservoir',
    fields: PASSIVE_FIELDS,
  },
  // ----- aquaponic -----
  {
    method: 'aquaponics-media',
    kind: 'aquaponic',
    name: 'Fish tank + media beds',
    build: 'A fish tank, a pump and gravel beds that flood and drain.',
    site: 'plant',
    tank: 'fish-tank',
    fields: HYDRO_FIELDS,
  },
  {
    method: 'aquaponics-nft',
    kind: 'nft',
    name: 'Fish tank + NFT channels',
    build: 'Filtered fish water running through channels.',
    site: 'net pot',
    tank: 'fish-tank',
    fields: HYDRO_FIELDS,
  },
  {
    method: 'aquaponics-raft',
    kind: 'raft',
    name: 'Fish tank + raft pond',
    build: 'Rafts floating on biofiltered fish water.',
    site: 'net pot',
    tank: 'fish-tank',
    fields: HYDRO_FIELDS,
  },
]

const byMethod = new Map(hydroSystems.map((s) => [s.method, s]))

export const getHydroSystem = (methodId: string) => byMethod.get(methodId)

/** methods with a build shape, in catalog order (the picker sorts by the catalog anyway) */
export const hydroMethodIds = hydroSystems.map((s) => s.method)
