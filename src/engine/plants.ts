/** Plant helpers for the crop model (ported from growflow's world.ts): kc by stage and a cached cycle length. */
import { cycleDays, getPlant, type Plant, stageAt } from '@/catalog'

export interface Curve extends Plant {
  cycleDays: number
  /** crop coefficient at this physiological age */
  kcAt: (devDays: number) => number
  stageName: (devDays: number) => string
}

const cache = new Map<string, Curve | null>()

export function getCurvePlant(id: string): Curve | undefined {
  let c = cache.get(id)
  if (c === undefined) {
    const p = getPlant(id)
    if (!p) c = null
    else {
      const cyc = cycleDays(p)
      c = {
        ...p,
        cycleDays: cyc,
        kcAt(dev) {
          const st = stageAt(p, dev)
          if (st?.kc !== undefined) return st.kc
          const f = Math.min(1, dev / cyc)
          if (f < 0.2) return p.kc.ini
          if (f < 0.4) return p.kc.ini + ((f - 0.2) / 0.2) * (p.kc.mid - p.kc.ini)
          if (f < 0.8) return p.kc.mid
          return p.kc.mid + ((f - 0.8) / 0.2) * (p.kc.end - p.kc.mid)
        },
        stageName(dev) {
          if (dev >= cyc) return 'harvest-ready'
          return stageAt(p, dev)?.name ?? 'harvest-ready'
        },
      }
    }
    cache.set(id, c)
  }
  return c ?? undefined
}
