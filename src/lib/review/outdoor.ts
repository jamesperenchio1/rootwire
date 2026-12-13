/**
 * Outdoor and whole-property rules: shade for outdoor rooms, how the house opens onto them, trees that will
 * outgrow their spot, irrigation grouping, pool safety, privacy from the street, fire safety, style coherence and
 * maintenance.
 */
import { getMaterial, getObject, getRoomType, getStyle, getZoneType } from '@/catalog/design'
import { landscapeOf } from '@/catalog/design/landscape'
import type { Garden } from '@/model/garden'
import type { Property, Vec2 } from '@/model/property'
import { buildingFootprint } from '@/lib/property/build'
import { area, centroid, distToSegment, nodeMap, openingFrame, perimeter, pointInPolygon, polyDistance } from '@/lib/property/geom'
import { bodyPoly } from '@/lib/property/objects'
import { formatLength } from '@/lib/property/units'
import type { Finding } from './types'

/** distance from a point to a polygon's outline (0 inside) */
function distToPoly(p: Vec2, poly: Vec2[]): number {
  if (pointInPolygon(p, poly)) return 0
  let d = Infinity
  for (let i = 0; i < poly.length; i++) d = Math.min(d, distToSegment(p, poly[i], poly[(i + 1) % poly.length]))
  return d
}

export function outdoorFindings(g: Garden, p: Property): Finding[] {
  const out: Finding[] = []
  const units = p.units
  const L = (m: number) => formatLength(m, units)
  const footprints = p.buildings.flatMap((b) => buildingFootprint(b).map((poly) => ({ b, poly })))
  const outdoorItems = g.items.filter((i) => !i.parent && !i.floor)
  const plants = outdoorItems.map((it) => ({ it, lp: landscapeOf(it) })).filter((x): x is { it: typeof x.it; lp: NonNullable<typeof x.lp> } => !!x.lp)
  const objs = outdoorItems.map((it) => ({ it, def: getObject(it.thing) })).filter((x): x is { it: typeof x.it; def: NonNullable<typeof x.def> } => !!x.def)

  // ---- outdoor rooms: shade and seating
  for (const z of p.zones) {
    const zt = getZoneType(z.type)
    if (!zt) continue
    const mid = { ...centroid(z.polygon) }
    const inZone = objs.filter((o) => pointInPolygon(o.it, z.polygon))
    const funcs = new Set(inZone.flatMap((o) => o.def.func))
    if (zt.wantsShade && inZone.some((o) => o.def.func.includes('seating') || o.def.func.includes('lounger') || o.def.func.includes('dining-table'))) {
      const shadeObj = inZone.some((o) => o.def.func.includes('shade'))
      const shadeTree = plants.some(({ it, lp }) => (lp.form === 'tree' || lp.form === 'palm') && lp.height > 3 && distToPoly(it, z.polygon) < lp.spread / 2)
      const underRoof = footprints.some((f) => polyDistance(f.poly, z.polygon) < f.b.roof.overhang - 0.05)
      if (!shadeObj && !shadeTree && !underRoof)
        out.push({ id: `no-shade:${z.id}`, rule: 'no-shade', category: 'outdoor', severity: 'warn', message: `${z.name} has seating but no shade.`, targets: [z.id], at: mid, fix: { label: 'Add an umbrella', ops: [{ op: 'ADD_OBJECT', object: 'umbrella-3m', zone: z.id }] } })
    }
    for (const need of zt.needs) {
      if (need === 'shade' || need === 'plant' || funcs.has(need as never)) continue
      const sug = zt.suggested.map((id) => getObject(id)).find((o) => o?.func.includes(need as never))
      out.push({ id: `zone-needs:${z.id}:${need}`, rule: 'zone-needs', category: 'outdoor', severity: 'info', message: `${z.name} has no ${need.replace('-', ' ')} yet.`, targets: [z.id], at: mid, fix: sug ? { label: `Add ${sug.name.toLowerCase()}`, ops: [{ op: 'ADD_OBJECT', object: sug.id, zone: z.id }] } : undefined })
    }
    if (area(z.polygon) < zt.minArea * 0.999)
      out.push({ id: `zone-small:${z.id}`, rule: 'zone-small', category: 'outdoor', severity: 'info', message: `${z.name} is small for a ${zt.name.toLowerCase()} (${Math.round(area(z.polygon))} m²; ${zt.minArea} m² is comfortable).`, targets: [z.id], at: mid })
  }

  // ---- indoor–outdoor connection: entertaining zones should open off the house
  const doorsOut: { pos: Vec2; room: string; type: string }[] = []
  for (const b of p.buildings) for (const f of b.floors) {
    if (f.level !== 0) continue
    const nodes = nodeMap(f)
    for (const o of f.openings) {
      if (o.kind === 'window') continue
      const fr = openingFrame(f, o, nodes)
      const w = fr?.wall
      if (!fr || !w || w.kind !== 'exterior') continue
      const room = f.rooms.find((r) => r.loop.some((x, i) => {
        const y = r.loop[(i + 1) % r.loop.length]
        return (x === w.a && y === w.b) || (x === w.b && y === w.a)
      }))
      if (room) doorsOut.push({ pos: fr.center, room: room.id, type: room.type })
    }
  }
  for (const z of p.zones) {
    if (!['patio', 'deck', 'outdoor-dining', 'lounge', 'outdoor-kitchen', 'courtyard'].includes(z.type) || !p.buildings.length) continue
    const near = doorsOut.filter((d) => distToPoly(d.pos, z.polygon) < 3)
    if (!near.length)
      out.push({ id: `zone-no-door:${z.id}`, rule: 'zone-no-door', category: 'outdoor', severity: 'warn', message: `${z.name} has no door from the house within 3 m.`, targets: [z.id], at: centroid(z.polygon) })
    else if (z.type === 'outdoor-dining' && !near.some((d) => ['kitchen', 'dining', 'family', 'living'].includes(d.type)))
      out.push({ id: `dining-far:${z.id}`, rule: 'dining-far', category: 'outdoor', severity: 'info', message: `${z.name} doesn’t open off the kitchen or dining room: food has a long way to travel.`, targets: [z.id], at: centroid(z.polygon) })
  }
  // living rooms with no garden connection
  if (p.zones.length)
    for (const b of p.buildings) for (const f of b.floors) if (f.level === 0)
      for (const r of f.rooms)
        if (r.type === 'living' && !doorsOut.some((d) => d.room === r.id))
          out.push({ id: `living-closed:${r.id}`, rule: 'living-closed', category: 'outdoor', severity: 'info', message: `${r.name} has no door to the garden.`, targets: [r.id], fix: { label: 'Add a sliding door', ops: [{ op: 'ADD_OPENING', kind: 'sliding', room: r.id, side: 'north' }] } })

  // ---- trees that will outgrow their place
  for (const { it, lp } of plants) {
    if (!['tree', 'palm', 'bamboo'].includes(lp.form) && lp.height < 3) continue
    for (const f of footprints) {
      const d = distToPoly(it, f.poly)
      const need = Math.max(lp.spread / 2, lp.rootRisk === 'high' ? Math.min(lp.height, 8) : lp.rootRisk === 'medium' ? lp.spread / 2 + 1 : 0)
      if (d < need - 0.05)
        out.push({ id: `tree-house:${it.id}`, rule: 'tree-house', category: 'landscape', severity: d < lp.spread / 4 || lp.rootRisk === 'high' ? 'bad' : 'warn', message: `This ${lp.common.toLowerCase()} grows to about ${L(lp.height)} tall and ${L(lp.spread)} wide${lp.rootRisk === 'high' ? ' with strong roots' : ''}; it is ${L(d)} from ${f.b.name.toLowerCase()} — give it ${L(need)}.`, targets: [it.id], at: it })
    }
    // overhanging the boundary
    const bd = distToPoly(it, p.lot.boundary)
    const toEdge = Math.min(...p.lot.boundary.map((a, i) => distToSegment(it, a, p.lot.boundary[(i + 1) % p.lot.boundary.length])))
    if (bd === 0 && toEdge < lp.spread / 2 - 0.2)
      out.push({ id: `tree-boundary:${it.id}`, rule: 'tree-boundary', category: 'landscape', severity: 'info', message: `The ${lp.common.toLowerCase()} will spread ${L(lp.spread / 2 - toEdge)} over the boundary when grown.`, targets: [it.id], at: it })
    // leaves in the pool
    for (const pool of p.features.filter((x) => x.kind === 'pool'))
      if (!lp.evergreen && distToPoly(it, pool.points) < lp.spread / 2)
        out.push({ id: `tree-pool:${it.id}`, rule: 'tree-pool', category: 'maintenance', severity: 'info', message: `The ${lp.common.toLowerCase()} drops its leaves over the pool.`, targets: [it.id, pool.id], at: it })
  }

  // ---- irrigation: mixed water needs inside one planted zone
  const ORDER = { low: 0, medium: 1, high: 2 }
  for (const z of p.zones) {
    if (!getZoneType(z.type)?.planted || z.type === 'lawn') continue
    const inside = plants.filter(({ it }) => pointInPolygon(it, z.polygon))
    const needs = [...new Set(inside.map((x) => x.lp.water))]
    if (needs.length > 1 && Math.max(...needs.map((n) => ORDER[n])) - Math.min(...needs.map((n) => ORDER[n])) >= 2) {
      const low = inside.find((x) => x.lp.water === 'low')?.lp.common
      const high = inside.find((x) => x.lp.water === 'high')?.lp.common
      out.push({ id: `irrigation-mix:${z.id}`, rule: 'irrigation-mix', category: 'landscape', severity: 'warn', message: `${z.name} mixes thirsty and dry plants (${high} vs ${low}): one drip zone will drown one or starve the other.`, targets: [z.id], at: centroid(z.polygon) })
    }
  }
  // climate: plants that won't survive the place's cold (only when we know where it is)
  const lat = g.place?.lat
  if (lat !== undefined) {
    const tropical = Math.abs(lat) < 23.5
    for (const { it, lp } of plants)
      if (!tropical && lp.minTempC >= 5 && !lp.indoor)
        out.push({ id: `cold:${it.id}`, rule: 'cold', category: 'landscape', severity: 'info', message: `${lp.common} is frost-tender (dies below ${lp.minTempC} °C); at this latitude it needs shelter or a pot to bring in.`, targets: [it.id], at: it })
  }

  // ---- pool safety
  for (const pool of p.features.filter((x) => x.kind === 'pool' || x.kind === 'spa')) {
    const c = centroid(pool.points)
    const fences = p.features.filter((x) => (x.kind === 'fence' || x.kind === 'wall') && x.height >= 1.2)
    const panels = objs.filter((o) => o.it.thing === 'pool-fence' && distToPoly(o.it, pool.points) < 4)
    const enclosedByFence = fences.some((f) => f.closed && pointInPolygon(c, f.points) && f.points.length >= 3 && !(f.name ?? '').toLowerCase().includes('boundary'))
    if (!enclosedByFence && panels.length < 3)
      out.push({ id: `pool-barrier:${pool.id}`, rule: 'pool-barrier', category: 'safety', severity: 'bad', message: `${pool.name ?? 'The pool'} has no child-safety barrier around it (about 1.2 m, self-closing gate). A boundary fence alone usually doesn’t count.`, targets: [pool.id], at: c })
  }

  // ---- fire pits near buildings
  for (const o of objs.filter((x) => x.def.func.includes('fire') || x.def.func.includes('grill')))
    for (const f of footprints) {
      const d = polyDistance(bodyPoly(o.it), f.poly)
      const need = o.def.func.includes('fire') ? 3 : 1
      if (d < need)
        out.push({ id: `fire-near:${o.it.id}`, rule: 'fire-near', category: 'safety', severity: 'warn', message: `The ${o.def.name.toLowerCase()} is ${L(d)} from the house; keep it ${L(need)} away.`, targets: [o.it.id], at: o.it })
    }

  // ---- privacy from the street
  if (p.lot.street !== undefined && p.buildings.length) {
    const a = p.lot.boundary[p.lot.street]
    const b = p.lot.boundary[(p.lot.street + 1) % p.lot.boundary.length]
    if (a && b) {
      const screen = p.features.filter((f) => ['fence', 'wall', 'hedge'].includes(f.kind) && f.height >= 1.0 && f.points.some((q) => distToSegment(q, a, b) < 2))
      const screenLen = screen.reduce((s, f) => s + perimeter(f.points, f.closed), 0)
      const edgeLen = Math.hypot(b.x - a.x, b.z - a.z)
      const hedges = plants.filter(({ it, lp }) => (lp.form === 'hedge' || lp.tags.includes('screen')) && distToSegment(it, a, b) < 3).length
      if (screenLen + hedges * 1.5 < edgeLen * 0.4)
        out.push({ id: 'privacy-street', rule: 'privacy-street', category: 'privacy', severity: 'info', message: 'Little screening along the street: a hedge, fence or trees would make the front garden more private.', targets: [], at: { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 } })
      // bedrooms with windows right on the street
      for (const bd of p.buildings) for (const f of bd.floors) {
        const nodes = nodeMap(f)
        for (const o of f.openings) {
          if (o.kind !== 'window') continue
          const fr = openingFrame(f, o, nodes)
          if (!fr || distToSegment(fr.center, a, b) > 8) continue
          const room = f.rooms.find((r) => r.loop.includes(fr.wall.a) && r.loop.includes(fr.wall.b))
          if (room && getRoomType(room.type)?.privacy === 'private' && screenLen < edgeLen * 0.4)
            out.push({ id: `privacy-window:${o.id}`, rule: 'privacy-window', category: 'privacy', severity: 'info', message: `${room.name}’s window is ${L(distToSegment(fr.center, a, b))} from the street with nothing screening it.`, targets: [o.id, room.id], at: fr.center })
        }
      }
    }
  }

  return out
}

/** style and maintenance across the whole property */
export function coherenceFindings(g: Garden, p: Property): { findings: Finding[]; styleScore?: number; maintenanceScore: number } {
  const out: Finding[] = []
  const used: { id: string; where: string; target: string }[] = []
  for (const b of p.buildings) {
    if (b.facade) used.push({ id: b.facade, where: `${b.name} facade`, target: b.id })
    if (b.roof.mat) used.push({ id: b.roof.mat, where: `${b.name} roof`, target: b.id })
    for (const f of b.floors) for (const r of f.rooms) for (const k of ['floor', 'wall'] as const) if (r[k]) used.push({ id: r[k] as string, where: `${r.name} ${k}`, target: r.id })
  }
  for (const z of p.zones) if (z.surface) used.push({ id: z.surface, where: z.name, target: z.id })
  for (const it of g.items) for (const [slot, m] of Object.entries(it.mats ?? {})) used.push({ id: m, where: `${getObject(it.thing)?.name ?? 'object'} ${slot}`, target: it.id })

  const st = getStyle(p.style)
  let styleScore: number | undefined
  if (st && used.length) {
    const fits = (id: string) => {
      const m = getMaterial(id)
      if (!m) return true
      return m.styles.includes(st.id) || !m.styles.length || Object.values(st.materials).some((ids) => ids.includes(id))
    }
    const off = used.filter((u) => !fits(u.id))
    styleScore = Math.round(100 * (1 - off.length / used.length))
    const byMat = new Map<string, typeof off>()
    for (const u of off) byMat.set(u.id, [...(byMat.get(u.id) ?? []), u])
    for (const [id, list] of byMat) {
      const m = getMaterial(id)
      out.push({ id: `style-off:${id}`, rule: 'style-off', category: 'style', severity: 'info', message: `${m?.name ?? id} (${list.slice(0, 2).map((u) => u.where).join(', ')}${list.length > 2 ? '…' : ''}) is not a usual ${st.name} material.`, targets: list.map((u) => u.target) })
    }
    // too many different floor finishes indoors
    const floors = new Set(p.buildings.flatMap((b) => b.floors.flatMap((f) => f.rooms.map((r) => r.floor ?? getRoomType(r.type)?.floor))))
    if (floors.size > 4) out.push({ id: 'floor-variety', rule: 'floor-variety', category: 'style', severity: 'info', message: `${floors.size} different floor finishes indoors: two or three read calmer.`, targets: [] })
  }

  // maintenance: high-maintenance surfaces, plants and lawn share of the garden
  const lawn = p.zones.filter((z) => z.type === 'lawn').reduce((s, z) => s + area(z.polygon), 0)
  const outdoor = p.zones.reduce((s, z) => s + area(z.polygon), 0)
  const hiPlants = g.items.map((it) => landscapeOf(it)).filter((lp) => lp?.maintenance === 'high').length
  const hiMats = used.filter((u) => getMaterial(u.id)?.maintenance === 'high').length
  const penalty = (outdoor > 0 ? (lawn / outdoor) * 30 : 0) + Math.min(30, hiPlants * 3) + Math.min(30, hiMats * 5)
  if (outdoor > 0 && lawn / outdoor > 0.5)
    out.push({ id: 'lawn-heavy', rule: 'lawn-heavy', category: 'maintenance', severity: 'info', message: `Lawn is ${Math.round((lawn / outdoor) * 100)}% of the outdoor space: weekly mowing and the most water of anything here.`, targets: p.zones.filter((z) => z.type === 'lawn').map((z) => z.id) })
  return { findings: out, styleScore, maintenanceScore: Math.max(0, Math.round(100 - penalty)) }
}
