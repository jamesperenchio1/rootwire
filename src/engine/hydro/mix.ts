/** Starting solutions: what a freshly filled reservoir holds. */
import { alkForPh, type Chem, cloneChem, ecOf } from './chem'
import { addProduct, waterChem } from './products'

const taps = new Map<string, Chem>()

/** fresh water from the tap (or rain barrel...) of the chosen kind. Shared and read-only: clone it before changing. */
export function tapChem(tapWater: string): Chem {
  let c = taps.get(tapWater)
  if (!c) {
    c = waterChem(tapWater)
    taps.set(tapWater, c)
  }
  return c
}

/**
 * A reservoir someone has already mixed properly: tap water, Part A and Part B grown to about `targetEc`,
 * with the pH brought to `targetPh` (the way a grower would on day one). Used so the first run starts healthy.
 */
export function starterChem(tapWater: string, targetEc = 1.3, targetPh = 5.9, co2ppm = 420): Chem {
  const c = cloneChem(tapChem(tapWater))
  let ml = 0
  for (let i = 0; i < 40 && ecOf(c) < targetEc; i++) {
    addProduct(c, 'part-a', 0.1, 1)
    addProduct(c, 'part-b-grow', 0.1, 1)
    ml += 0.1
  }
  void ml
  c.alk = alkForPh(targetPh, c.ions.P, co2ppm)
  return c
}
