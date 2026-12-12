/**
 * Soil and media buckets. Same maths as the watering plan in `src/lib/schedule.ts` (available water per cm of depth
 * by soil type), with the extra bits a live simulation needs: the dead water below the wilting point, standing
 * water above field capacity that drains away, and a moisture reading like a capacitive probe gives.
 */
import type { Garden, Item } from '@/model/garden'
import { getThing } from '@/catalog/things'
import { sizeOf } from '@/lib/layout'
import type { Container } from './types'

/** available water, litres per m2 per cm of depth (same table as schedule.ts) */
export const SOIL_AWC: Record<Garden['soil'], number> = { sandy: 0.8, loam: 1.6, clay: 1.9, 'potting-mix': 2.4 }
/** standing water above field capacity drains with this time constant, s */
export const DRAIN_TAU_S = 1800
/** water stress begins when less than this share of the available water is left */
export const STRESS_BELOW = 0.5
/** extra holding above field capacity, as a share of the available water (air-filled pores) */
const AIR_SHARE = 0.5
/** dead water under the plant's reach, as a multiple of the available water */
const WILT_SHARE = 0.9
/** a bed counts as a pot when it is round or a planter box */
export const isPotThing = (thing: string) => !!getThing(thing)?.round || thing === 'planter'

export interface SoilSpec {
  areaM2: number
  depthM: number
  awcL: number
}

export function soilSpec(g: Garden, it: Item): SoilSpec {
  const t = getThing(it.thing)
  const s = sizeOf(it)
  const areaM2 = t?.round ? Math.PI * (s.w / 2) ** 2 : s.w * s.d
  const depthM = t?.soilDepth ?? 0.3
  const soil = isPotThing(it.thing) ? 'potting-mix' : g.soil
  return { areaM2, depthM, awcL: SOIL_AWC[soil] * depthM * 100 * areaM2 }
}

/** set the buckets of a container from its spec; starts just below field capacity */
export function fillSoil(c: Container, awcL: number, startFrac = 0.8) {
  c.wiltL = awcL * WILT_SHARE
  c.fcL = c.wiltL + awcL
  c.satL = c.fcL + awcL * AIR_SHARE
  c.waterL = c.wiltL + awcL * startFrac
}

/** share of the available water left, 0 (wilting point) .. 1 (field capacity) */
export const availFrac = (c: Container) => Math.max(0, Math.min(1, (c.waterL - c.wiltL) / Math.max(1e-6, c.fcL - c.wiltL)))

/**
 * What a soil moisture probe reports, 0..100: about 10 at the wilting point, 70 at field capacity, 100 when saturated.
 * (Calibrated like a probe set up properly: 0 in air, 100 in water.)
 */
export function moisturePct(c: Container): number {
  if (c.kind === 'hydro') return 100
  const x = (c.waterL - c.wiltL) / Math.max(1e-6, c.satL - c.wiltL)
  return Math.max(0, Math.min(100, 10 + 90 * x))
}

/** water stress factor: 1 above half the available water, falling to 0 as the soil reaches the wilting point */
export const waterStress = (c: Container) => Math.max(0, Math.min(1, availFrac(c) / STRESS_BELOW))
