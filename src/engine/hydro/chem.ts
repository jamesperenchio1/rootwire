/**
 * Nutrient solution chemistry: what is dissolved in a reservoir or bucket, and what a meter would read.
 *
 * Concentrations are mg/L of the element (nitrogen as N, phosphorus as P, ...), the way a lab report gives them.
 * pH comes from alkalinity through the carbonate equilibrium (so tap water with hard, buffered alkalinity
 * resists pH Down, and RO water swings wildly), EC from the real equivalent conductivity of each ion.
 */

export const ELEMENTS = ['NO3', 'NH4', 'P', 'K', 'Ca', 'Mg', 'S', 'Fe', 'Mn', 'Zn', 'B', 'Cu', 'Mo', 'Na', 'Cl'] as const
export type El = (typeof ELEMENTS)[number]
export type Ions = Record<El, number>

/** the nutrients a plant can be short of (Na and Cl are only ever too much; NO3 and NH4 count together as N) */
export const NUTRIENTS = ['N', 'P', 'K', 'Ca', 'Mg', 'S', 'Fe', 'Mn', 'Zn', 'B', 'Cu', 'Mo'] as const
export type Nutrient = (typeof NUTRIENTS)[number]

export interface Chem {
  ions: Ions
  /** alkalinity, meq/L (about 2 for hard tap water, ~0 for RO). Negative once strong acid is in excess. */
  alk: number
  /** hydrogen peroxide, mg/L (kills pathogens, decays in a day or so) */
  h2o2: number
  /** root pathogen load in the water (Pythium and friends), 0..1 */
  pathogen: number
  /** algae in the water, 0..1 */
  algae: number
  /** beneficial microbes in the water, 0..1 (they hold pathogens down) */
  benefic: number
  /** the iron chelate in the water holds up to this pH (EDTA 6.5, DTPA 7.5, EDDHA 9); above it iron locks out */
  feMaxPh: number
  /** water lost to evaporation not yet reflected in the concentrations (applied once it is 0.4 % of the volume) */
  pendL: number
  pendV: number
}

export const zeroIons = (): Ions => Object.fromEntries(ELEMENTS.map((e) => [e, 0])) as Ions
export const emptyChem = (): Chem => ({ ions: zeroIons(), alk: 0, h2o2: 0, pathogen: 0, algae: 0, benefic: 0, feMaxPh: 6.5, pendL: 0, pendV: 0 })
export const cloneChem = (c: Chem): Chem => ({ ...c, ions: { ...c.ions } })

const clamp = (lo: number, hi: number, x: number) => Math.max(lo, Math.min(hi, x))

/** mg/L of an element -> meq/L (for conductivity) */
const EQ_WT: Record<El, number> = { NO3: 14.007, NH4: 14.007, P: 30.974, K: 39.098, Ca: 20.039, Mg: 12.153, S: 16.03, Fe: 18.6, Mn: 27.5, Zn: 32.7, B: 1e9, Cu: 31.8, Mo: 1e9, Na: 22.99, Cl: 35.45 }
/** equivalent ionic conductance at 25 C, S cm2/eq. Phosphate is H2PO4- at hydroponic pH. */
const LAMBDA: Record<El, number> = { NO3: 71.4, NH4: 73.5, P: 33, K: 73.5, Ca: 59.5, Mg: 53.1, S: 80, Fe: 40, Mn: 53, Zn: 53, B: 0, Cu: 53, Mo: 0, Na: 50.1, Cl: 76.3 }
const LAMBDA_HCO3 = 44.5

/** electrical conductivity at 25 C, mS/cm, from what is dissolved (what an EC meter with temperature compensation shows) */
export function ecOf(c: Chem): number {
  let uS = 0
  for (const e of ELEMENTS) uS += (c.ions[e] / EQ_WT[e]) * LAMBDA[e]
  if (c.alk > 0) uS += c.alk * LAMBDA_HCO3
  // ions drag on each other at higher strength: calibrated so a full-strength Hoagland solution is ~2.3 mS/cm
  const ms = uS / 1000
  return Math.max(0, ms * (1 - 0.045 * ms))
}

/** dissolved CO2 in equilibrium with the air above it: K1 * [CO2] at 25 C for 420 ppm, scaled by air CO2 */
const K1_CO2_420 = 10 ** -6.35 * 1.43e-5
const KW = 1e-14
const K2_PHOS = 10 ** -7.2
/** weak organic acids from roots and microbes that buffer a used solution, mol/L and their pKa */
const ORG_BUF = 0.0004
const K_ORG = 10 ** -6.2

/** alkalinity (eq/L) that a solution of this phosphorus content has at a given pH: carbonate, phosphate, organics, water */
function alkAt(h: number, k: number, pMolL: number): number {
  return k / h + KW / h - h + pMolL * (K2_PHOS / h / (1 + K2_PHOS / h)) + ORG_BUF * (K_ORG / (K_ORG + h))
}

/**
 * pH from alkalinity (meq/L) with the real buffers that are in the water: carbonate (open to the air, so
 * `co2ppm` matters; a closed tent can sit at 600+), phosphate (pKa 7.2) and a little organic acid.
 */
export function phFromAlk(alk: number, pMgL = 0, co2ppm = 420): number {
  const a = alk / 1000
  const k = (K1_CO2_420 * co2ppm) / 420
  const p = pMgL / 30974
  let lo = 2.5
  let hi = 11
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2
    if (alkAt(10 ** -mid, k, p) < a) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

export const phOf = (c: Chem, co2ppm = 420) => phFromAlk(c.alk, c.ions.P, co2ppm)

/** the alkalinity (meq/L) that sits at a given pH: used to build waters and to set a starting pH */
export function alkForPh(ph: number, pMgL = 0, co2ppm = 420): number {
  const k = (K1_CO2_420 * co2ppm) / 420
  return 1000 * alkAt(10 ** -ph, k, pMgL / 30974)
}

/** milli-equivalents/L of N, P... all together: a quick size of how much fertiliser is in the water */
export const totalN = (c: Chem) => c.ions.NO3 + c.ions.NH4

export function ppmOf(c: Chem, n: Nutrient): number {
  return n === 'N' ? totalN(c) : c.ions[n]
}

/** sensible dissolved oxygen saturation at a temperature, mg/L */
export const doSat = (tempC: number) => Math.max(4, 14.6 - 0.41 * tempC + 0.008 * tempC * tempC)

/** mix two volumes of solution (litres) into one: every concentration is a volume-weighted mean */
export function mixInto(a: Chem, volA: number, b: Chem, volB: number): void {
  const t = volA + volB
  if (volB <= 0 || t <= 0) return
  const fa = volA / t
  const fb = volB / t
  const feA = a.ions.Fe * volA
  const feB = b.ions.Fe * volB
  if (feA + feB > 1e-9) a.feMaxPh = (a.feMaxPh * feA + b.feMaxPh * feB) / (feA + feB)
  for (const e of ELEMENTS) a.ions[e] = a.ions[e] * fa + b.ions[e] * fb
  a.alk = a.alk * fa + b.alk * fb
  a.h2o2 = a.h2o2 * fa + b.h2o2 * fb
  a.pathogen = a.pathogen * fa + b.pathogen * fb
  a.algae = a.algae * fa + b.algae * fb
  a.benefic = a.benefic * fa + b.benefic * fb
}

/**
 * Water leaves (transpiration, evaporation) and the salts stay behind: concentrations rise. Called every step, so
 * the small losses are collected and applied together once they matter.
 */
export function concentrate(c: Chem, volL: number, lostL: number): void {
  if (lostL <= 0 || volL <= lostL) return
  if (c.pendL === 0) c.pendV = volL
  c.pendL += lostL
  if (c.pendL < 0.004 * c.pendV && c.pendL < c.pendV * 0.5) return
  const f = c.pendV / Math.max(1e-6, c.pendV - c.pendL)
  c.pendL = 0
  for (const e of ELEMENTS) c.ions[e] *= f
  c.alk *= f
}

/** take mg of an element out of `volL` litres */
export function takeUp(c: Chem, el: El, mg: number, volL: number): number {
  const have = c.ions[el] * volL
  const got = Math.min(have, Math.max(0, mg))
  c.ions[el] = Math.max(0, (have - got) / Math.max(0.01, volL))
  return got
}

const ANIONS: El[] = ['NO3', 'P', 'S', 'Cl']
const CATIONS: El[] = ['NH4', 'K', 'Ca', 'Mg', 'Na', 'Fe', 'Mn', 'Zn', 'Cu']

/**
 * What taking these ions up does to the water's alkalinity, meq/L: roots that absorb more anion charge than cation
 * charge (nitrate-fed plants) release base and the pH climbs; ammonium- and potassium-heavy feeding acidifies.
 */
export function uptakeAlk(mg: Partial<Ions>, volL: number): number {
  let eq = 0
  for (const e of ANIONS) eq += (mg[e] ?? 0) / EQ_WT[e]
  for (const e of CATIONS) eq -= (mg[e] ?? 0) / EQ_WT[e]
  return eq / Math.max(0.01, volL)
}
