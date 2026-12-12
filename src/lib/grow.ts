import { cycleDays, getPlant, type Plant, stageAt } from '@/catalog'

/** days from planting to first harvest (end of vegetative for leafy, start of maturation/fruiting otherwise) */
export function daysToHarvest(p: Plant): number {
  let acc = 0
  for (const st of p.stages) {
    if (st.name === 'fruiting' || st.name === 'maturation') return acc + Math.round(st.days * 0.3)
    acc += st.days
  }
  return acc
}

export const daysSince = (iso: string | undefined, now = new Date()) =>
  iso ? Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 86_400_000)) : 0

/** 0 (just planted) .. 1 (fully grown) */
export function growthOf(plantId: string | undefined, plantedAt: string | undefined, now = new Date()): number {
  const p = plantId ? getPlant(plantId) : undefined
  if (!p) return 1
  const full = Math.max(1, daysToHarvest(p))
  return Math.min(1, daysSince(plantedAt, now) / full)
}

export function stageNow(plantId: string, plantedAt: string | undefined, now = new Date()) {
  const p = getPlant(plantId)
  if (!p) return undefined
  const d = daysSince(plantedAt, now)
  const st = stageAt(p, d)
  return { stage: st.name, day: d, harvestIn: Math.max(0, daysToHarvest(p) - d), cycle: cycleDays(p) }
}

/** model scale for a growth fraction: seedlings are small but visible */
export const growthScale = (g: number) => 0.18 + 0.82 * Math.pow(g, 0.8)
