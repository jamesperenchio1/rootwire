/**
 * What a crop needs from the water, and what it looks like when it does not get it.
 *
 * The solution a plant wants is built from the crop's catalogue EC window: a balanced recipe is scaled to that
 * strength, then tilted for the growth stage (more nitrogen while it makes leaf, more potassium and phosphorus
 * and calcium while it fruits). What the roots can really take up is cut by pH lock-out and by ion competition
 * (too much potassium blocks calcium, too much ammonium blocks everything), so a wrong pH shows up as a
 * deficiency of something that is actually in the water.
 */
import type { Plant } from '@/catalog'
import { type Chem, NUTRIENTS, type Nutrient, ppmOf } from './chem'

export type Rec = Record<Nutrient, number>

/** a balanced vegetative recipe at EC 1.85 mS/cm, mg/L (Hoagland-like, 150 mg/L nitrogen) */
const BASE: Rec = { N: 150, P: 35, K: 190, Ca: 130, Mg: 40, S: 50, Fe: 2.5, Mn: 0.5, Zn: 0.1, B: 0.3, Cu: 0.05, Mo: 0.05 }

/** deficiency and excess thresholds as a share of the target concentration */
const LOW_OK = 0.5
const LOW_ZERO = 0.12
const TOLERATE: Rec = { N: 2.3, P: 3, K: 3.2, Ca: 3.5, Mg: 3.5, S: 4, Fe: 5, Mn: 7, Zn: 9, B: 3.2, Cu: 8, Mo: 25 }

/** dry mass share of fresh weight, by crop type */
export function dryFraction(cat: Plant['category']): number {
  switch (cat) {
    case 'leafy':
    case 'brassica':
    case 'herb':
    case 'microgreen':
      return 0.055
    case 'fruiting-veg':
    case 'cucurbit':
    case 'berry':
    case 'vine-fruit':
      return 0.07
    case 'root':
    case 'allium':
      return 0.12
    case 'grain':
    case 'legume':
      return 0.22
    default:
      return 0.15
  }
}

/** how much of each nutrient goes into a gram of dry plant, mg/g */
export function tissueMgPerG(cat: Plant['category'], stage: string): Rec {
  const fruit = ['fruiting-veg', 'cucurbit', 'berry', 'vine-fruit'].includes(cat)
  const leaf = ['leafy', 'brassica', 'herb', 'microgreen'].includes(cat)
  const k = fruit && /flower|fruit|matur/.test(stage) ? 1.15 : 1
  return {
    N: (leaf ? 42 : 32) * (fruit && /flower|fruit/.test(stage) ? 0.85 : 1),
    P: leaf ? 5.5 : 4.5,
    K: (leaf ? 38 : 32) * k,
    Ca: leaf ? 14 : 10,
    Mg: leaf ? 4 : 3.2,
    S: leaf ? 4.5 : 3.5,
    Fe: 0.1,
    Mn: 0.05,
    Zn: 0.03,
    B: 0.03,
    Cu: 0.008,
    Mo: 0.0005,
  }
}

/** how strong the solution should be at this stage, relative to the grown plant's window (seedlings are tender) */
export function stageStrength(stage: string): number {
  if (/germin/.test(stage)) return 0.3
  if (/seedling/.test(stage)) return 0.55
  if (/matur/.test(stage)) return 0.85
  return 1
}

/** the concentration of each nutrient the plant is happiest with now, mg/L */
export function wanted(pl: Plant, stage: string): Rec {
  const mid = (pl.ec[0] + pl.ec[1]) / 2
  const s = Math.max(0.3, Math.min(2.4, mid / 1.85)) * stageStrength(stage)
  const out = { ...BASE }
  const fruiting = ['fruiting-veg', 'cucurbit', 'berry', 'vine-fruit'].includes(pl.category)
  const tilt: Partial<Rec> = /flower|fruit/.test(stage) && fruiting ? { N: 0.8, K: 1.25, P: 1.15, Ca: 1.1, Mg: 1.1 } : /veget|seedling/.test(stage) ? { N: 1.1, K: 0.92 } : /matur/.test(stage) ? { N: 0.6 } : {}
  for (const n of NUTRIENTS) {
    // micronutrients do not scale with salt strength as much as the macros
    const sc = ['Fe', 'Mn', 'Zn', 'B', 'Cu', 'Mo'].includes(n) ? Math.max(0.6, Math.min(1.4, s)) : s
    out[n] = BASE[n] * sc * (tilt[n] ?? 1)
  }
  return out
}

/** how much of a nutrient in the water the roots can really get, at this pH and in company of the other ions */
export function availability(c: Chem, ph: number): Rec {
  const a: Rec = { N: 1, P: 1, K: 1, Ca: 1, Mg: 1, S: 1, Fe: 1, Mn: 1, Zn: 1, B: 1, Cu: 1, Mo: 1 }
  // pH lock-out
  if (ph > c.feMaxPh) a.Fe = Math.max(0.08, 1 - (ph - c.feMaxPh) * 0.9)
  if (ph > 6.9) {
    const k = Math.max(0.15, 1 - (ph - 6.9) * 0.45)
    a.Mn = k
    a.Zn = k
    a.Cu = Math.max(0.3, k)
    a.B = Math.max(0.3, k)
    a.P = Math.max(0.3, 1 - (ph - 7.2) * 0.45)
  }
  if (ph < 5.5) {
    a.Ca = Math.max(0.3, 1 - (5.5 - ph) * 0.45)
    a.Mg = Math.max(0.3, 1 - (5.5 - ph) * 0.45)
    a.P = Math.min(a.P, Math.max(0.4, 1 - (5.5 - ph) * 0.3))
    a.Mo = Math.max(0.2, 1 - (5.5 - ph) * 0.6)
    a.K = Math.max(0.5, 1 - (5.5 - ph) * 0.25)
  }
  // competition
  const k = c.ions.K
  const ca = Math.max(1e-6, c.ions.Ca)
  const mg = Math.max(1e-6, c.ions.Mg)
  if (k / ca > 3.5) a.Ca *= Math.max(0.45, 1 - (k / ca - 3.5) * 0.12)
  if (k / mg > 9) a.Mg *= Math.max(0.4, 1 - (k / mg - 9) * 0.06)
  if (ca / mg > 7) a.Mg *= Math.max(0.45, 1 - (ca / mg - 7) * 0.1)
  const n = c.ions.NO3 + c.ions.NH4
  const nh4 = n > 0 ? c.ions.NH4 / n : 0
  if (nh4 > 0.25) {
    const t = Math.max(0.5, 1 - (nh4 - 0.25) * 1.2)
    a.Ca *= t
    a.Mg *= t
    a.K *= t
  }
  return a
}

export interface Assessment {
  /** 0 = starved, 1 = fine, per nutrient */
  low: Rec
  /** 0 = fine, 1 = toxic, per nutrient */
  high: Rec
  /** worst deficiency across nutrients (1 = none) */
  minLow: number
  /** worst toxicity (0 = none) */
  maxHigh: number
  /** salt stress from total strength, 1 = fine */
  osmotic: number
  /** ammonium share of nitrogen, a toxicity on its own */
  nh4Share: number
  /** pH comfort, 1 = in the crop's window */
  phFit: number
}

const ramp = (x: number, a: number, b: number) => Math.max(0, Math.min(1, (x - a) / (b - a)))

export function assess(c: Chem, ec: number, ph: number, pl: Plant, stage: string): Assessment {
  const want = wanted(pl, stage)
  const av = availability(c, ph)
  const low = {} as Rec
  const high = {} as Rec
  let minLow = 1
  let maxHigh = 0
  for (const n of NUTRIENTS) {
    const have = ppmOf(c, n) * av[n]
    low[n] = ramp(have / want[n], LOW_ZERO, LOW_OK)
    // toxicity looks at what is really in the water (acid solutions free more metals)
    const real = ppmOf(c, n) * (['Fe', 'Mn', 'Zn', 'Cu', 'B'].includes(n) && ph < 5.3 ? 1.4 : 1)
    high[n] = ramp(real / want[n], TOLERATE[n], TOLERATE[n] * 2)
    if (low[n] < minLow) minLow = low[n]
    if (high[n] > maxHigh) maxHigh = high[n]
  }
  const nTot = c.ions.NO3 + c.ions.NH4
  const nh4Share = nTot > 0 ? c.ions.NH4 / nTot : 0
  const lo = pl.ec[0] * stageStrength(stage) * 0.55
  const hi = pl.ec[1] * Math.max(0.8, stageStrength(stage)) * 1.25
  const osmotic = ec > hi ? Math.max(0, 1 - (ec - hi) / (hi * 0.9)) : ec < lo ? Math.max(0.2, 0.2 + 0.8 * (ec / Math.max(0.05, lo))) : 1
  const phFit = ph < pl.ph[0] ? Math.max(0, 1 - (pl.ph[0] - ph) / 1.3) : ph > pl.ph[1] ? Math.max(0, 1 - (ph - pl.ph[1]) / 1.3) : 1
  return { low, high, minLow, maxHigh, osmotic, nh4Share, phFit }
}

/* ------------------------------------------------------------------------------------------------ signs */

export type LeafPart = 'old leaves' | 'new leaves' | 'tips' | 'whole plant' | 'fruit' | 'roots' | 'stems'

export interface Sign {
  /** stable id, e.g. 'low-Ca' */
  id: string
  /** a few words for a log line or a tag: 'short of calcium' */
  label: string
  /** what a grower sees, in plain words */
  text: string
  part: LeafPart
  /** 0..1 how bad */
  sev: number
  /** a tint for the 3D leaves/roots (hex) */
  tint?: string
  /** what to blame: shown only in a "reveal the cause" view */
  cause: string
}

const SIGN_TEXT: Record<Nutrient, { low: [string, LeafPart, string]; high: [string, LeafPart, string] }> = {
  N: { low: ['Older leaves turn evenly pale yellow, growth is slow and thin', 'old leaves', '#d9d567'], high: ['Dark, soft, floppy growth with few flowers', 'whole plant', '#1f6b2f'] },
  P: { low: ['Dark green leaves going purple on the undersides, stunted', 'old leaves', '#6d4a78'], high: ['Small leaves with spots; iron and zinc become short', 'new leaves', '#a8b86a'] },
  K: { low: ['Older leaf edges turn yellow, then brown and scorched', 'old leaves', '#b6862d'], high: ['Little to see; calcium and magnesium go short behind it', 'whole plant', '#7fae56'] },
  Ca: { low: ['New leaves crinkle with brown, burnt tips; fruit gets a dark sunken bottom', 'new leaves', '#8a6234'], high: ['Little to see; magnesium and potassium go short behind it', 'whole plant', '#7fae56'] },
  Mg: { low: ['Older leaves go yellow between the veins, veins stay green', 'old leaves', '#d6cd5a'], high: ['Little to see; calcium slips behind it', 'whole plant', '#7fae56'] },
  S: { low: ['Whole plant pale, newer leaves turn yellow first', 'new leaves', '#d3d56e'], high: ['Little to see; salt stress shows up', 'whole plant', '#7fae56'] },
  Fe: { low: ['Young leaves go yellow or white with green veins', 'new leaves', '#e3e48a'], high: ['Bronze speckles on leaves; water looks rusty', 'old leaves', '#9a6a3a'] },
  Mn: { low: ['Young leaves mottled and pale with green veins', 'new leaves', '#cfd37c'], high: ['Dark brown spots on older leaves', 'old leaves', '#6e4a2a'] },
  Zn: { low: ['Small, narrow, twisted young leaves with short gaps between them', 'new leaves', '#c2c67f'], high: ['Pale new leaves, roots stunted', 'new leaves', '#c8c780'] },
  B: { low: ['Growing tips die back, stems are brittle and crack', 'tips', '#7d5a2f'], high: ['Leaf tips and edges yellow, then burn', 'tips', '#c9a23a'] },
  Cu: { low: ['Limp leaves that will not stand up, pale tips', 'new leaves', '#bdc47f'], high: ['Stunted roots go dark; leaves yellow', 'roots', '#6b4e2e'] },
  Mo: { low: ['Older leaves cup and pale, scorched margins', 'old leaves', '#c8c97a'], high: ['Hardly shows', 'whole plant', '#7fae56'] },
}

const NAME: Record<Nutrient, string> = { N: 'nitrogen', P: 'phosphorus', K: 'potassium', Ca: 'calcium', Mg: 'magnesium', S: 'sulfur', Fe: 'iron', Mn: 'manganese', Zn: 'zinc', B: 'boron', Cu: 'copper', Mo: 'molybdenum' }
export const nutrientName = (n: Nutrient) => NAME[n]

export function signsOf(a: Assessment, hasFruit: boolean): Sign[] {
  const out: Sign[] = []
  for (const n of NUTRIENTS) {
    const l = 1 - a.low[n]
    if (l > 0.12) {
      const [text, part, tint] = SIGN_TEXT[n].low
      const fruitNote = n === 'Ca' && hasFruit ? 'Fruit gets a dark, sunken bottom (blossom end rot). ' : ''
      out.push({ id: `low-${n}`, label: `short of ${NAME[n]}`, text: fruitNote + text, part: n === 'Ca' && hasFruit ? 'fruit' : part, sev: l, tint, cause: `${n} is short in the water or locked out by pH` })
    }
    const h = a.high[n]
    if (h > 0.12) {
      const [text, part, tint] = SIGN_TEXT[n].high
      out.push({ id: `high-${n}`, label: `too much ${NAME[n]}`, text, part, sev: h, tint, cause: `${n} is far too high in the water` })
    }
  }
  if (a.osmotic < 0.88) out.push({ id: 'salt', label: 'water too strong', text: 'Leaf tips and edges burn crisp and brown, plants droop in the heat', part: 'tips', sev: 1 - a.osmotic, tint: '#8a5a2a', cause: 'The water is too strong (EC too high)' })
  if (a.nh4Share > 0.35) out.push({ id: 'nh4', label: 'too much ammonium', text: 'Leaves curl downward and look glossy and cupped', part: 'new leaves', sev: Math.min(1, (a.nh4Share - 0.35) * 2.5), tint: '#2d7a3a', cause: 'Too much ammonium in the nitrogen' })
  if (a.phFit < 0.75) out.push({ id: 'ph', label: 'pH is off', text: 'Growth slows and leaf colour goes off, with no clear pattern', part: 'whole plant', sev: 1 - a.phFit, cause: 'The pH is outside what this crop likes: read it with a meter' })
  return out.sort((x, y) => y.sev - x.sev)
}
