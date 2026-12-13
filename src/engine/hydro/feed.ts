/** Feeding a plant from a body of solution: what it can take, what it takes, and what shows on it. */
import type { Plant } from '@/catalog'
import { type Chem, type Ions, NUTRIENTS, type Nutrient, ppmOf, takeUp, uptakeAlk } from './chem'
import { type Assessment, assess, availability, signsOf, type Sign, tissueMgPerG, wanted } from './crops'
import { syncMeters } from './solution'

/** how many days of reserves each nutrient has in the plant before a shortage shows (mobile nutrients last longer) */
const TAU_DAYS: Record<Nutrient, number> = { N: 2.5, P: 3, K: 2.5, Ca: 0.8, Mg: 2, S: 2.5, Fe: 0.8, Mn: 1, Zn: 1, B: 0.8, Cu: 1.5, Mo: 3 }

const ELS: Record<Nutrient, (keyof Ions)[]> = { N: ['NO3', 'NH4'], P: ['P'], K: ['K'], Ca: ['Ca'], Mg: ['Mg'], S: ['S'], Fe: ['Fe'], Mn: ['Mn'], Zn: ['Zn'], B: ['B'], Cu: ['Cu'], Mo: ['Mo'] }

export interface FeedBody {
  chem: Chem
  volumeL: number
  ec: number
  ph: number
}

export interface Feeding {
  a: Assessment
  /** growth multiplier from nutrition 0..1 (deficiency of the worst nutrient, toxicity, ammonium) */
  factor: number
  signs: Sign[]
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x))

/** tissue status follows the water with a lag; returns the effect on growth */
export function feedStatus(tissue: Record<string, number>, body: FeedBody, pl: Plant, stage: string, dtDays: number, hasFruit: boolean): Feeding {
  const a = assess(body.chem, body.ec, body.ph, pl, stage)
  let minT = 1
  for (const n of NUTRIENTS) {
    const prev = tissue[n] ?? 1
    const t = prev + (a.low[n] - prev) * (1 - Math.exp(-dtDays / TAU_DAYS[n]))
    tissue[n] = t
    if (t < minT) minT = t
  }
  const nh4Tox = clamp01((a.nh4Share - 0.35) / 0.45)
  const factor = (0.08 + 0.92 * minT) * (1 - 0.8 * a.maxHigh) * (1 - 0.6 * nh4Tox)
  // signs follow the tissue (what shows on the leaf lags the water), toxicity and salt follow the water
  const seen: Assessment = { ...a, low: { ...a.low } }
  for (const n of NUTRIENTS) seen.low[n] = tissue[n] ?? 1
  return { a, factor: Math.max(0.02, factor), signs: signsOf(seen, hasFruit) }
}

/** the plant grew by `dBiomassG` (per plant, dry): take what that growth needed out of the water */
export function takeFeed(body: FeedBody, pl: Plant, stage: string, dBiomassG: number, count: number, co2ppm: number): void {
  if (!(dBiomassG > 0)) return
  const c = body.chem
  const want = wanted(pl, stage)
  const av = availability(c, body.ph)
  const tissue = tissueMgPerG(pl.category, stage)
  const taken: Partial<Ions> = {}
  for (const n of NUTRIENTS) {
    const need = dBiomassG * count * tissue[n]
    const have = ppmOf(c, n)
    // plants take more than they need when it is plentiful (luxury uptake) and less when it is scarce
    const lux = Math.max(0.15, Math.min(1.8, ((have * av[n]) / Math.max(1e-6, want[n])) ** 0.7))
    let mg = Math.min(need * lux, have * body.volumeL * 0.5)
    if (n === 'N') {
      const share = have > 0 ? c.ions.NH4 / have : 0
      const nh4 = Math.min(mg * Math.min(0.5, share * 1.4), c.ions.NH4 * body.volumeL)
      const no3 = Math.min(mg - nh4, c.ions.NO3 * body.volumeL)
      taken.NH4 = takeUp(c, 'NH4', nh4, body.volumeL)
      taken.NO3 = takeUp(c, 'NO3', no3, body.volumeL)
      mg = (taken.NH4 ?? 0) + (taken.NO3 ?? 0)
    } else for (const el of ELS[n]) taken[el] = takeUp(c, el, mg, body.volumeL)
  }
  c.alk += uptakeAlk(taken, body.volumeL)
  syncMeters(body, co2ppm)
}

