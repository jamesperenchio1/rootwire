/**
 * The design review: runs every rule over the property and scores each category. Pure and synchronous; cheap
 * enough to rerun after each edit for a few hundred objects (call it from a memo keyed on the garden).
 */
import { getObject } from '@/catalog/design'
import { landscapeOf } from '@/catalog/design/landscape'
import type { Garden } from '@/model/garden'
import { area } from '@/lib/property/geom'
import { roomPolygons } from '@/lib/property/build'
import { floorCtx, interiorFindings } from './interior'
import { coherenceFindings, outdoorFindings } from './outdoor'
import { CATEGORIES, type Category, type Finding, type Report } from './types'

export * from './types'

const WEIGHT = { bad: 22, warn: 9, info: 3 } as const

export function review(g: Garden): Report {
  const p = g.property
  const findings: Finding[] = []
  let rooms = 0
  let floorArea = 0
  if (p) {
    for (const b of p.buildings)
      for (const f of b.floors) {
        findings.push(...interiorFindings(floorCtx(g, b, f)))
        for (const { poly } of roomPolygons(f)) {
          rooms++
          floorArea += area(poly)
        }
      }
    findings.push(...outdoorFindings(g, p))
  }
  const coherence = p ? coherenceFindings(g, p) : undefined
  if (coherence) findings.push(...coherence.findings)

  // de-duplicate (the same pair can be found from both sides)
  const seen = new Set<string>()
  const unique = findings.filter((f) => {
    const key = `${f.rule}:${[...f.targets].sort().join(',')}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  unique.sort((a, b) => WEIGHT[b.severity] - WEIGHT[a.severity])

  const scores: Partial<Record<Category, number>> = {}
  const judged = new Set<Category>(['circulation', 'space', 'function', 'clearance', 'lighting'])
  if (p?.zones.length) for (const c of ['outdoor', 'landscape', 'privacy', 'safety'] as Category[]) judged.add(c)
  if (p && !p.buildings.length) for (const c of ['circulation', 'space', 'function', 'clearance', 'lighting'] as Category[]) judged.delete(c)
  for (const c of CATEGORIES) {
    if (!judged.has(c.id)) continue
    const pen = unique.filter((f) => f.category === c.id).reduce((s, f) => s + WEIGHT[f.severity], 0)
    scores[c.id] = Math.max(0, 100 - pen)
  }
  if (coherence?.styleScore !== undefined) scores.style = coherence.styleScore
  if (coherence) scores.maintenance = coherence.maintenanceScore
  const vals = Object.values(scores)
  const overall = vals.length ? Math.round(vals.reduce((s, v) => s + v, 0) / vals.length) : 100

  const objects = g.items.filter((i) => getObject(i.thing))
  return {
    findings: unique,
    scores,
    overall,
    stats: {
      rooms,
      floorArea: Math.round(floorArea),
      zones: p?.zones.length ?? 0,
      outdoorArea: Math.round(p?.zones.reduce((s, z) => s + area(z.polygon), 0) ?? 0),
      objects: objects.length,
      plants: g.items.filter((i) => landscapeOf(i)).length,
      budget: objects.reduce((s, i) => s + (getObject(i.thing)?.price ?? 0), 0),
    },
  }
}
