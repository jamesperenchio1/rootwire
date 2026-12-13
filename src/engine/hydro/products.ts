/**
 * The bottles and bags you can pour into a reservoir, and the water you fill it with.
 *
 * "Generic" on purpose (James: generic is fine): analyses follow how the common formulations are built, not any
 * one brand's label. Salts (calcium nitrate, MKP, Epsom...) are the textbook compositions.
 * `per` is what one unit (ml or g) adds to ONE LITRE of water, in mg of the element; `alk` is meq/L per unit
 * (negative = acid). Doses scale with 1/litres.
 */
import { type Chem, type El, emptyChem, type Ions, zeroIons } from './chem'

export type ProductKind = 'base' | 'single' | 'calmag' | 'micro' | 'iron' | 'ph-down' | 'ph-up' | 'additive'

export interface Product {
  id: string
  name: string
  kind: ProductKind
  /** what one unit is: 'ml' (liquid) or 'g' (powder) */
  unit: 'ml' | 'g'
  /** mg of each element that one unit adds to 1 L */
  per: Partial<Ions>
  /** meq/L per unit (negative = acid) */
  alk?: number
  /** mg/L of hydrogen peroxide per unit */
  h2o2?: number
  /** beneficial microbes added per unit (0..1 scale) */
  benefic?: number
  /** Fe chelate holds up to this pH before it precipitates (EDTA 6.5, DTPA 7.5, EDDHA 9) */
  feMaxPh?: number
  /** typical use, shown in the dosing UI */
  hint: string
  /** the common mistake with it, for tutorials */
  warn?: string
}

export const PRODUCTS: Product[] = [
  { id: 'part-a', name: 'Part A (nitrogen + calcium)', kind: 'base', unit: 'ml', per: { NO3: 55, NH4: 4, Ca: 60, Fe: 0.8 }, feMaxPh: 6.5, hint: '1.5-2.5 ml per litre, less for leafy crops and seedlings. Always pour A and B into water separately, never into each other.', warn: 'Mixed neat with Part B it clouds and locks up calcium and phosphate.' },
  { id: 'part-b-grow', name: 'Part B grow (P, K, Mg, S, micros)', kind: 'base', unit: 'ml', per: { P: 14, K: 80, Mg: 16, S: 21, Mn: 0.25, Zn: 0.08, B: 0.12, Cu: 0.025, Mo: 0.015 }, hint: 'Match the ml of Part A. High nitrogen to potassium for leafy growth.' },
  { id: 'part-b-bloom', name: 'Part B bloom (more P and K)', kind: 'base', unit: 'ml', per: { P: 24, K: 110, Mg: 16, S: 28, Mn: 0.25, Zn: 0.08, B: 0.12, Cu: 0.025, Mo: 0.015 }, hint: 'Swap in for Part B grow once fruit crops flower.' },
  { id: 'calmag', name: 'Cal-Mag supplement', kind: 'calmag', unit: 'ml', per: { NO3: 18, Ca: 32, Mg: 12 }, hint: '0.5-1 ml per litre. Needed with RO or soft water, and for fruit crops.' },
  { id: 'calcium-nitrate', name: 'Calcium nitrate (15.5-0-0 + Ca)', kind: 'single', unit: 'g', per: { NO3: 144, NH4: 11, Ca: 190 }, hint: 'The calcium source in DIY recipes.' },
  { id: 'potassium-nitrate', name: 'Potassium nitrate (13-0-46)', kind: 'single', unit: 'g', per: { NO3: 137, K: 369 }, hint: 'Nitrogen and potassium without ammonium.' },
  { id: 'mkp', name: 'Mono potassium phosphate (0-52-34)', kind: 'single', unit: 'g', per: { P: 227, K: 282 }, hint: 'The phosphorus source. Slightly acidic.' },
  { id: 'epsom', name: 'Epsom salt (magnesium sulfate)', kind: 'single', unit: 'g', per: { Mg: 98.6, S: 130 }, hint: '0.25-0.5 g per litre when magnesium runs short.' },
  { id: 'potassium-sulfate', name: 'Potassium sulfate (0-0-50)', kind: 'single', unit: 'g', per: { K: 449, S: 184 }, hint: 'Extra potassium and sulfur for fruiting.' },
  { id: 'micro-mix', name: 'Chelated micronutrient mix', kind: 'micro', unit: 'g', per: { Fe: 70, Mn: 20, Zn: 5, B: 13, Cu: 1.5, Mo: 0.6 }, feMaxPh: 6.5, hint: '0.03-0.06 g per litre. A little goes a long way: boron and copper are toxic only slightly above the need.' },
  { id: 'fe-eddha', name: 'Iron EDDHA (6% Fe)', kind: 'iron', unit: 'g', per: { Fe: 60 }, feMaxPh: 9, hint: 'Iron that survives a high pH. Reds the water.' },
  { id: 'fe-dtpa', name: 'Iron DTPA (11% Fe)', kind: 'iron', unit: 'g', per: { Fe: 110 }, feMaxPh: 7.5, hint: 'Good to pH 7.5.' },
  { id: 'ph-down-phos', name: 'pH Down (phosphoric acid 25%)', kind: 'ph-down', unit: 'ml', per: { P: 90 }, alk: -2.9, hint: 'Lowers pH, and adds phosphorus (a lot: watch your P).' },
  { id: 'ph-down-nitric', name: 'pH Down (nitric acid 30%)', kind: 'ph-down', unit: 'ml', per: { NO3: 78 }, alk: -5.6, hint: 'Lowers pH and adds nitrogen. Strong: add drops.' },
  { id: 'ph-down-citric', name: 'pH Down (citric acid, DIY)', kind: 'ph-down', unit: 'g', per: {}, alk: -9, hint: 'A food-grade DIY acid. Plants and microbes slowly use it up.' },
  { id: 'ph-up-koh', name: 'pH Up (potassium hydroxide, diluted)', kind: 'ph-up', unit: 'ml', per: { K: 78 }, alk: 2, hint: 'Raises pH. Adds potassium.' },
  { id: 'ph-up-bicarb', name: 'Baking soda (sodium bicarbonate)', kind: 'ph-up', unit: 'g', per: { Na: 273 }, alk: 11.9, hint: 'A cheap pH up. The sodium builds up, so flush more often.', warn: 'Sodium stays in a recirculating system.' },
  { id: 'h2o2', name: 'Hydrogen peroxide 3%', kind: 'additive', unit: 'ml', per: {}, h2o2: 30, hint: '1-3 ml per litre: oxygenates and kills Pythium. Does not harm roots at this dose.' },
  { id: 'microbes', name: 'Beneficial microbes (Bacillus, Trichoderma)', kind: 'additive', unit: 'ml', per: {}, benefic: 0.3, hint: 'Crowd out root rot. Do not combine with peroxide in the same week.' },
]

export const getProduct = (id: string): Product | undefined => PRODUCTS.find((p) => p.id === id)

/* ----------------------------------------------------------------------------------------------- waters */

export interface WaterProfile {
  id: string
  name: string
  /** ions (mg/L), alkalinity meq/L, and a starting pathogen/algae load */
  ions: Partial<Ions>
  alk: number
  note: string
}

export const WATERS: WaterProfile[] = [
  { id: 'ro', name: 'RO / distilled', ions: { Ca: 1, Na: 3, Cl: 4, K: 0.5 }, alk: 0.1, note: 'Blank slate: you build everything yourself and pH has no buffer.' },
  { id: 'soft-tap', name: 'Soft tap water', ions: { Ca: 15, Mg: 4, Na: 20, Cl: 25, S: 8, K: 2 }, alk: 0.8, note: 'Needs a little Cal-Mag.' },
  { id: 'tap', name: 'Typical tap water', ions: { Ca: 40, Mg: 10, Na: 15, Cl: 20, S: 15, K: 3 }, alk: 2.2, note: 'Calcium is already there; alkalinity pushes the pH up every refill.' },
  { id: 'hard-tap', name: 'Hard tap water', ions: { Ca: 90, Mg: 25, Na: 40, Cl: 60, S: 40, K: 5 }, alk: 4.5, note: 'Very buffered: lots of pH Down, and salt builds up fast.' },
  { id: 'well', name: 'Well water (iron-rich)', ions: { Ca: 60, Mg: 15, Na: 10, Cl: 10, S: 20, Fe: 1.5, K: 2 }, alk: 3, note: 'Iron stains, and the water can carry pathogens.' },
  { id: 'rain', name: 'Rain water', ions: { Ca: 0.5, Na: 1, Cl: 1.5, S: 1, NH4: 0.3 }, alk: 0.05, note: 'Soft and slightly acidic. Collect from a clean roof.' },
]

export const getWater = (id: string): WaterProfile => WATERS.find((w) => w.id === id) ?? (WATERS.find((w) => w.id === 'tap') as WaterProfile)

export function waterChem(id: string): Chem {
  const w = getWater(id)
  const c = emptyChem()
  c.ions = { ...zeroIons(), ...w.ions }
  c.alk = w.alk
  c.pathogen = id === 'well' ? 0.02 : 0
  return c
}

/** pour `amount` of a product into `volL` litres. Returns false when the product is unknown. */
export function addProduct(c: Chem, id: string, amount: number, volL: number): boolean {
  const p = getProduct(id)
  if (!p || !(amount > 0) || !(volL > 0)) return false
  const k = amount / volL
  for (const [el, mg] of Object.entries(p.per) as [El, number][]) {
    if (id === 'ph-down-citric') continue
    // keep the Fe chelate rating of the whole solution as an iron-weighted average
    if (el === 'Fe' && p.feMaxPh !== undefined) {
      const feNow = c.ions.Fe
      const feAdd = mg * k
      c.feMaxPh = (c.feMaxPh * feNow + p.feMaxPh * feAdd) / Math.max(1e-9, feNow + feAdd)
    }
    c.ions[el] += mg * k
  }
  if (p.alk) c.alk += p.alk * k
  if (p.h2o2) c.h2o2 += p.h2o2 * k
  if (p.benefic) c.benefic = Math.min(1, c.benefic + p.benefic * k)
  return true
}
