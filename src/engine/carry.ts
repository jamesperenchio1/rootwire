/**
 * Carry the live state of a running world over into a freshly built one.
 *
 * Editing the garden while it plays builds the world again from the new document. Without this, every edit would
 * refill every bed and tank and forget how stressed each plant was. A game that edits the garden all the time (crews
 * picking crops, new seeds going in) needs the water, the nutrient solution and the plants' condition to survive that.
 * Things are matched by item id; anything new simply starts as `createWorld` made it.
 */
import { cloneChem } from './hydro/chem'
import type { World } from './types'

export function carryState(prev: World, next: World): void {
  const prevC = new Map(prev.containers.map((c) => [c.id, c]))
  for (const c of next.containers) {
    const o = prevC.get(c.id)
    if (!o || o.kind !== c.kind) continue
    if (c.kind === 'soil') c.waterL = Math.min(c.satL > 0 ? c.satL : o.waterL, o.waterL)
    else c.volumeL = Math.min(c.capacityL > 0 ? c.capacityL : o.volumeL, o.volumeL)
    c.ec = o.ec
    c.ph = o.ph
    c.tempC = o.tempC
    c.doMgL = o.doMgL
    if (o.chem && c.chem) c.chem = cloneChem(o.chem)
    if (o.dome !== undefined && c.dome !== undefined) c.dome = o.dome
    c.sinceFlowS = o.sinceFlowS
    c.puddleL = o.puddleL
    c.dliToday = o.dliToday
    c.dliYesterday = o.dliYesterday
  }

  for (const [id, t] of Object.entries(next.tanks)) {
    const o = prev.tanks[id]
    if (!o) continue
    t.volumeL = Math.min(t.capacityL, o.volumeL)
    t.ec = o.ec
    t.ph = o.ph
    t.tempC = o.tempC
    t.doMgL = o.doMgL
    if (o.chem && t.chem) t.chem = cloneChem(o.chem)
    t.puddleL = o.puddleL
  }

  // a plant keeps its condition when the same plant (same item, same planting date) is still there
  for (const ps of next.plants) {
    let from: (typeof prev.plants)[number] | undefined
    for (const id of ps.items) {
      const i = prev.plantOf[id]
      const cand = i === undefined ? undefined : prev.plants[i]
      if (cand && cand.plantId === ps.plantId && cand.plantedMs === ps.plantedMs) {
        from = cand
        break
      }
    }
    if (!from || ps.future) continue
    ps.devDays = from.devDays
    ps.biomassG = from.biomassG
    ps.harvestG = from.harvestG
    ps.stage = from.stage
    ps.stress = { ...from.stress }
    ps.health = from.health
    ps.droughtS = from.droughtS
    ps.wilt = from.wilt
    ps.dead = from.dead
    ps.wilting = from.wilting
    ps.problem = from.problem
    ps.tissue = from.tissue ? { ...from.tissue } : undefined
    ps.signs = from.signs
    ps.rot = from.rot
    ps.ail = from.ail ? { ...from.ail } : undefined
    ps.shield = from.shield ? { ...from.shield } : undefined
    ps.vig = from.vig
    ps.rooting = from.rooting
    ps.dryS = from.dryS
    ps.harvestAnnounced = from.harvestAnnounced
  }

  next.faultState = prev.faultState
  Object.assign(next.totals, prev.totals)
  next.seen = { ...prev.seen }
  next.gardenerDay = prev.gardenerDay
  next.cover = prev.cover
  next.wxOverride = prev.wxOverride
}
