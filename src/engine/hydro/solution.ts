/**
 * A body of nutrient solution (a reservoir, a bucket) over time: oxygen, peroxide, root pathogens, algae,
 * nitrification, precipitation, and the EC and pH a meter would read.
 */
import { type Chem, doSat, ecOf, phOf } from './chem'

export interface Body {
  volumeL: number
  capacityL: number
  tempC: number
  doMgL: number
  ec: number
  ph: number
  /** absent on soil and on channels fed from a reservoir */
  chem?: Chem
}

export interface BodyEnv {
  dt: number
  /** air stone / cascade / passive gas exchange, 1/h (see REAERATION) */
  reaerate: number
  /** CO2 in the air above, ppm */
  co2ppm: number
  /** fresh grams of plant roots in this water (root respiration) */
  rootG: number
  /** share of the day light reaches the water (0 opaque) and whether it is lit right now */
  lightFrac: number
  lit: boolean
  /** a clean-up like a UV unit or ozone (0..1): kills pathogens and algae */
  sterilise?: number
}

/** gas exchange rates, 1/h of the oxygen deficit closed per hour */
export const REAERATION = { airstone: 9, cascade: 1.6, spray: 12, passive: 0.12 } as const

export interface BodyNotes {
  /** edge-triggered facts the caller turns into log lines */
  rotStarted?: boolean
  algaeBloom?: boolean
  oxygenCrash?: boolean
}

const phKey = new WeakMap<Chem, number>()
const tempFactor = (t: number, q10 = 2) => q10 ** ((t - 20) / 10)
const ramp = (x: number, a: number, b: number) => Math.max(0, Math.min(1, (x - a) / (b - a)))

/** keep ec/ph (what sensors read) in line with what is dissolved */
export function syncMeters(b: Pick<Body, 'chem' | 'ec' | 'ph'>, co2ppm: number): void {
  const c = b.chem
  if (!c) return
  b.ec = ecOf(c)
  // the pH solve is the costliest line in a tick and the water barely changes between ticks: redo it only when it did
  const key = c.alk * 1000 + c.ions.P * 7 + co2ppm
  const last = phKey.get(c)
  if (last === undefined || Math.abs(key - last) > 1e-4) {
    phKey.set(c, key)
    b.ph = phOf(c, co2ppm)
  }
}

/** the chemistry moves slowly: it runs in chunks of this many sim seconds (shorter steps just collect time) */
const CHUNK_S = 300
const pending = new WeakMap<Chem, number>()

/** 0 until a chunk of time has collected, then the seconds to simulate now. Callers build the (costly) env only when it is due. */
export function chunkDue(c: Chem | undefined, dt: number): number {
  if (!c) return 0
  const acc = (pending.get(c) ?? 0) + dt
  if (acc < CHUNK_S) {
    pending.set(c, acc)
    return 0
  }
  pending.set(c, 0)
  return acc
}

export function stepBody(b: Body, e: BodyEnv): BodyNotes {
  const c = b.chem
  const notes: BodyNotes = {}
  if (!c) return notes
  const h = e.dt / 3600
  const vol = Math.max(0.5, b.volumeL)

  /* ---- dissolved oxygen: gas exchange against respiration of roots, pathogens and (at night) algae */
  const sat = doSat(b.tempC)
  const resp = (e.rootG * 0.2 * tempFactor(b.tempC)) / vol + c.pathogen * 1.4 + (e.lit ? 0 : c.algae * 0.8)
  const ka = Math.max(1e-4, e.reaerate)
  const eq = Math.max(0, sat - resp / ka)
  const was = b.doMgL
  b.doMgL = eq + (b.doMgL - eq) * Math.exp(-ka * h)
  if (c.algae > 0.02 && e.lit) b.doMgL = Math.min(sat * 1.2, b.doMgL + c.algae * 0.6 * h)
  if (was >= 3 && b.doMgL < 3 && e.rootG > 5) notes.oxygenCrash = true

  /* ---- hydrogen peroxide: breaks down (faster in warm water full of roots), leaving oxygen behind */
  if (c.h2o2 > 0) {
    const d = c.h2o2 * (1 - Math.exp(-(0.06 + 0.002 * e.rootG ** 0.5) * tempFactor(b.tempC) * h))
    c.h2o2 -= d
    b.doMgL = Math.min(sat * 1.3, b.doMgL + d * 0.47)
    if (c.h2o2 < 0.01) c.h2o2 = 0
  }

  /* ---- root pathogen (Pythium): blooms warm and starved of oxygen, held back by peroxide, microbes, cold and UV */
  const warm = ramp(b.tempC, 20, 28)
  const starved = ramp(7 - b.doMgL, 0, 3.5)
  const grow = 0.07 * warm * (0.45 + 0.55 * starved) * (0.4 + 0.6 * Math.min(1, e.rootG / 20))
  const kill = 0.012 + 0.006 * c.h2o2 + 0.11 * c.benefic + 0.5 * (e.sterilise ?? 0) + (b.tempC < 19 ? 0.02 : 0) + (b.doMgL > 8 ? 0.01 : 0)
  const before = c.pathogen
  c.pathogen = Math.max(0, Math.min(1, c.pathogen + (grow * c.pathogen * (1 - c.pathogen) + 1e-4 * warm - kill * c.pathogen) * h))
  if (before < 0.25 && c.pathogen >= 0.25) notes.rotStarted = true

  /* ---- algae: light, warmth and nutrients; dies in the dark */
  const rich = ramp(c.ions.NO3 + c.ions.NH4, 20, 80) * ramp(c.ions.P, 3, 12)
  const lightIn = e.lit ? e.lightFrac : 0
  const algaeBefore = c.algae
  c.algae = Math.max(0, Math.min(1, c.algae + ((0.06 * lightIn * rich * ramp(b.tempC, 12, 26) + (lightIn > 0 ? 2e-5 : 0)) * (1 - c.algae) - (0.004 + 0.4 * (e.sterilise ?? 0) + 0.003 * c.h2o2) * c.algae) * h))
  if (algaeBefore < 0.3 && c.algae >= 0.3) notes.algaeBloom = true

  /* ---- microbes slowly fade without food; they nitrify ammonium to nitrate (which eats alkalinity) */
  c.benefic = Math.max(0, c.benefic - c.benefic * 0.006 * h - c.h2o2 * 0.01 * c.benefic * h)
  if (c.ions.NH4 > 0.05) {
    const k = (0.0004 + 0.012 * c.benefic) * tempFactor(b.tempC) * Math.min(1, b.doMgL / 4)
    const moved = c.ions.NH4 * (1 - Math.exp(-k * h))
    c.ions.NH4 -= moved
    c.ions.NO3 += moved
    c.alk -= (2 * moved) / 14.007
  }

  /* ---- chemistry that precipitates out: calcium phosphate when pH is high and both are rich, iron above its chelate's range */
  const ph0 = b.ph
  if (ph0 > 6.3 && c.ions.Ca > 5 && c.ions.P > 3) {
    const prod = (c.ions.Ca / 40.08) * (c.ions.P / 30.97) * 10 ** (2 * (ph0 - 6.3))
    const limit = 6e-6
    if (prod > limit) {
      const f = Math.min(0.5, (1 - limit / prod) * (1 - Math.exp(-h * 0.8)))
      const molCa = (c.ions.Ca / 40.08) * f
      const molP = (c.ions.P / 30.97) * f
      c.ions.Ca = Math.max(0, c.ions.Ca - molCa * 40.08)
      c.ions.P = Math.max(0, c.ions.P - molP * 30.97)
    }
  }
  if (ph0 > c.feMaxPh + 0.3 && c.ions.Fe > 0.01) c.ions.Fe *= Math.exp(-0.05 * (ph0 - c.feMaxPh) * h)

  syncMeters(b, e.co2ppm)
  return notes
}

/** how much a reservoir's reading may drift away from the true value between samples: none; this is for UI hints */
export function stateOfWater(b: Body): 'good' | 'check' | 'bad' {
  if (b.ph < 4.5 || b.ph > 8.2 || b.ec > 3.5 || b.doMgL < 2) return 'bad'
  if (b.ph < 5.4 || b.ph > 7 || b.doMgL < 5 || (b.chem?.pathogen ?? 0) > 0.3 || (b.chem?.algae ?? 0) > 0.3) return 'check'
  return 'good'
}
