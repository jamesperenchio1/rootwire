/**
 * Dosing maths, shared by the engine (a dosing pump running) and the hands (pouring from a bottle).
 *
 * Plain numbers, no DOM: how far a measured amount of concentrate moves the pH or EC of a body of solution.
 * The coefficients are round, real-world-ish figures for hobby products, not a buffer-titration model:
 *  - pH Down (phosphoric/nitric acid): about 2 pH units per mL per litre
 *  - pH Up (potassium hydroxide/carbonate): the same, the other way
 *  - Nutrient A+B (2-part): about 0.7 mS/cm of EC per mL per litre of each part
 */
export type DoseKind = 'ph-down' | 'ph-up' | 'nutrient'

export const DOSE_INFO: Record<DoseKind, { name: string; short: string; /** pH units per (mL/L) */ phPerMlL: number; /** mS/cm per (mL/L) */ ecPerMlL: number }> = {
  'ph-down': { name: 'pH Down', short: 'pH−', phPerMlL: -2, ecPerMlL: 0.02 },
  'ph-up': { name: 'pH Up', short: 'pH+', phPerMlL: 2, ecPerMlL: 0.02 },
  nutrient: { name: 'Nutrients A+B', short: 'A+B', phPerMlL: -0.1, ecPerMlL: 0.7 },
}

export const PH_MIN = 3
export const PH_MAX = 10
export const EC_MAX = 6

/** the solution's state after `ml` of a concentrate goes into `volumeL` litres */
export function doseResult(sol: { volumeL: number; ph: number; ec: number }, kind: DoseKind, ml: number): { ph: number; ec: number } {
  if (!(ml > 0) || !(sol.volumeL > 0.05)) return { ph: sol.ph, ec: sol.ec }
  const perL = ml / sol.volumeL
  const info = DOSE_INFO[kind]
  return {
    ph: Math.max(PH_MIN, Math.min(PH_MAX, sol.ph + info.phPerMlL * perL)),
    ec: Math.max(0, Math.min(EC_MAX, sol.ec + info.ecPerMlL * perL)),
  }
}
