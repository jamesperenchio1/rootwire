/**
 * The shopping list: everything in the garden that you would have to buy, with the catalogue's
 * exact model and maker where it has them, plus the pipe and fitting totals you would cut and buy.
 *
 * Pure and read-only — the export sheet and the tests both call this.
 */
import { getBoard, getPart, getPlant } from '@/catalog'
import { getThing } from '@/catalog/things'
import { getPipeType } from '@/catalog/pipes'
import { getSmart } from '@/catalog/smart'
import { FITTING_INFO, type FittingKind, fittingLine } from './fittings'
import { pipeLength } from './pipes'
import type { Garden } from '@/model/garden'

export interface BomRow {
  /** stable key for React and for de-duplication */
  key: string
  name: string
  /** the catalogue's exact model string, when it has one */
  model?: string
  /** who makes it */
  vendor?: string
  /** the numbers you shop by: voltage, current, flow */
  spec?: string
  qty: number
  /** a thumbnail id for `useThumbs` (smart part or catalog thing) */
  thumb?: string
  note?: string
}

export interface BomGroup {
  id: string
  title: string
  /** one plain sentence about what belongs here */
  hint: string
  rows: BomRow[]
}

export interface BomPipeLine {
  key: string
  name: string
  boreMm: number
  qty: number
  lengthM: number
}

export interface BomFittingLine {
  key: string
  name: string
  qty: number
  hint: string
}

export interface Bom {
  groups: BomGroup[]
  pipes: BomPipeLine[]
  fittings: BomFittingLine[]
  /** rows + pipe + fitting lines, for a quick "n things to buy" line */
  count: number
  /** how many individual plants are in the garden (one seed packet covers a whole bed) */
  plantCount: number
}

const GROUPS: { id: string; title: string; hint: string }[] = [
  { id: 'boards', title: 'Boards', hint: 'The brains: one per box of electronics.' },
  { id: 'sensors', title: 'Sensors', hint: 'What the boards read: soil, air, light, water level.' },
  { id: 'water', title: 'Pumps and valves', hint: 'Anything that moves water when switched on.' },
  { id: 'lights', title: 'Lights', hint: 'Grow lights and their drivers.' },
  { id: 'power', title: 'Power and wiring', hint: 'Supplies, relays, drivers, fuses, resistors.' },
  { id: 'structure', title: 'Beds, pots and structure', hint: 'What holds the soil and the water.' },
  { id: 'supplies', title: 'Nutrients, media and testing', hint: 'The consumables and meters a hydroponic build needs from day one.' },
  { id: 'plants', title: 'Plants and seeds', hint: 'What is planted, by name.' },
]

/** purely cosmetic things that are not worth putting on a shopping list */
const DECOR = new Set(['path'])

/** smart groups → the shopping groups above */
const SMART_GROUP: Record<string, string> = { boards: 'boards', sensors: 'sensors', water: 'water', lights: 'lights', power: 'power' }

interface Acc {
  name: string
  model?: string
  vendor?: string
  spec?: string
  thumb?: string
  note?: string
  qty: number
}

/** the numbers a buyer needs, from the part's own data: supply, load, switching rating, output, flow */
function specOf(part: ReturnType<typeof getPart>, smart: NonNullable<ReturnType<typeof getSmart>>): string | undefined {
  const bits: string[] = []
  if (part?.output) bits.push(`${part.output.volts} V · ${part.output.amps} A output`)
  if (part?.load) bits.push(`${part.load.volts} V ${part.load.ac ? 'AC' : 'DC'} · ${part.load.amps} A`)
  if (part?.switching) bits.push(`switches ${part.switching.maxV} V · ${part.switching.maxA} A ${part.switching.ac ? 'AC' : 'DC'}`)
  if (part?.supply && !part.load) bits.push(`${part.supply.minV}–${part.supply.maxV} V supply`)
  if (smart.pump) bits.push(`up to ${smart.pump.maxFlowLph} L/h · ${smart.pump.maxHeadM} m head`)
  if (smart.dose) bits.push(`${smart.dose.mlPerS} mL/s`)
  return bits.length ? bits.join(' · ') : undefined
}

export function bomFor(g: Garden): Bom {
  const acc = new Map<string, Map<string, Acc>>()
  const add = (group: string, key: string, row: Acc) => {
    const m = acc.get(group) ?? new Map<string, Acc>()
    const hit = m.get(key)
    if (hit) hit.qty += row.qty
    else m.set(key, { ...row })
    acc.set(group, m)
  }
  // plants: one seed packet per species, with how many are actually in the beds
  const plants = new Map<string, { name: string; n: number }>()
  let plantCount = 0

  for (const it of g.items) {
    const smart = getSmart(it.thing)
    if (smart) {
      const board = smart.isBoard ? getBoard(smart.catalogId) : undefined
      const part = smart.isBoard ? undefined : getPart(smart.catalogId)
      const group = SMART_GROUP[smart.group] ?? 'power'
      add(group, smart.catalogId, {
        name: smart.name,
        model: board?.model ?? part?.model,
        vendor: board?.maker ?? part?.maker,
        spec: specOf(part, smart),
        thumb: smart.id,
        note: smart.helper ? 'Small part the auto-wirer adds' : undefined,
        qty: 1,
      })
      continue
    }
    if (it.thing === 'plant') {
      plantCount++
      const id = it.plantId ?? 'unknown'
      const hit = plants.get(id) ?? { name: plantName(it.plantId), n: 0 }
      hit.n++
      plants.set(id, hit)
      continue
    }
    const thing = getThing(it.thing)
    if (!thing || DECOR.has(it.thing)) continue
    add('structure', `thing:${it.thing}`, { name: thing.name, thumb: thing.id, qty: 1 })
  }
  addHydroSupplies(g, add, plantCount)
  for (const [id, p] of plants) add('plants', `plant:${id}`, { name: p.name, note: `${p.n} in the beds`, qty: 1 })

  const groups: BomGroup[] = []
  for (const meta of GROUPS) {
    const rows = [...(acc.get(meta.id) ?? new Map<string, Acc>()).entries()]
      .map(([key, r]) => ({ key, ...r }))
      .sort((a, b) => a.name.localeCompare(b.name))
    if (rows.length) groups.push({ ...meta, rows })
  }

  // ---- pipes, by type: count and total length
  const pipeMap = new Map<string, BomPipeLine>()
  for (const p of g.pipes) {
    const t = getPipeType(p.kind)
    if (!t) continue
    const hit = pipeMap.get(p.kind) ?? { key: p.kind, name: t.name, boreMm: t.innerMm, qty: 0, lengthM: 0 }
    hit.qty += 1
    hit.lengthM = Math.round((hit.lengthM + pipeLength(p)) * 10) / 10
    pipeMap.set(p.kind, hit)
  }
  const pipes = [...pipeMap.values()].sort((a, b) => b.boreMm - a.boreMm)

  // ---- fittings, by kind and the pipe they fit
  const fitMap = new Map<string, BomFittingLine>()
  for (const p of g.pipes) {
    const t = getPipeType(p.kind)
    for (const f of p.fittings) {
      const bore = t?.innerMm ?? 0
      const key = `${f.kind}:${Math.round(bore)}`
      const name = fittingLine(f.kind as FittingKind, bore)
      const hit = fitMap.get(key) ?? { key, name, qty: 0, hint: FITTING_INFO[f.kind as FittingKind]?.does ?? '' }
      hit.qty += 1
      fitMap.set(key, hit)
    }
  }
  const fittings = [...fitMap.values()].sort((a, b) => a.name.localeCompare(b.name))

  const count = groups.reduce((n, grp) => n + grp.rows.reduce((m, r) => m + r.qty, 0), 0) + pipes.length + fittings.length
  return { groups, pipes, fittings, count, plantCount }
}

/** the things every hydroponic build needs besides hardware: nutrients, pH adjusters, meters, net pots */
function addHydroSupplies(g: Garden, add: (group: string, key: string, row: Acc) => void, plantCount: number) {
  const hydro = new Set(g.items.filter((i) => getThing(i.thing)?.group === 'hydro').map((i) => i.id))
  if (!hydro.size) return
  const sites = g.items.filter((i) => i.thing === 'plant' && i.parent && hydro.has(i.parent)).length || plantCount
  const litres = g.items.reduce((n, i) => (hydro.has(i.id) ? n + (getThing(i.thing)?.capacityL ?? 0) : n), 0)
  const row = (key: string, name: string, qty: number, note?: string, spec?: string) => add('supplies', key, { name, qty, note, spec })
  row('nutrient-a', 'Nutrient Part A (calcium, nitrogen)', 1, litres ? `about 2 ml per litre, ${Math.round(litres)} L of buckets to fill` : 'about 2 ml per litre')
  row('nutrient-b', 'Nutrient Part B (phosphorus, potassium, micros)', 1, 'match Part A; use the bloom version for fruiting crops')
  row('calmag', 'Cal-Mag supplement', 1, 'needed with RO or soft water')
  row('ph-down', 'pH Down', 1)
  row('ph-up', 'pH Up', 1)
  row('ph-meter', 'pH meter (calibrated, with buffer solutions)', 1, 'check weekly', 'pH 4.0 and 7.0 buffers')
  row('ec-meter', 'EC / TDS meter', 1, undefined, 'mS/cm')
  if (sites) row('net-pots', 'Net pots', sites, 'one per plant site')
  row('media', 'Growing media (clay pebbles, rockwool or coco)', 1, 'for seedlings and net pots')
}

function plantName(id: string | undefined): string {
  if (!id) return 'Plant'
  return getPlant(id)?.common ?? id.replace(/-/g, ' ')
}

/* ------------------------------------------------------------------ plain text */

const len = (m: number) => (m >= 10 ? `${Math.round(m)} m` : `${m.toFixed(1)} m`)

/** the shopping list as plain text, for "Copy as text" and for pasting into a message */
export function bomText(g: Garden): string {
  const b = bomFor(g)
  const out: string[] = [`Shopping list for ${g.name}`]
  for (const grp of b.groups) {
    out.push('', grp.title.toUpperCase())
    for (const r of grp.rows) out.push(`  ${r.qty} × ${r.name}${r.model ? ` (${r.vendor ? `${r.vendor} ` : ''}${r.model})${r.spec ? ` · ${r.spec}` : ''}` : r.note ? ` — ${r.note}` : ''}`)
  }
  if (b.pipes.length) {
    out.push('', 'PIPE')
    for (const p of b.pipes) out.push(`  ${p.name}: ${len(p.lengthM)} in ${p.qty} run${p.qty === 1 ? '' : 's'}`)
  }
  if (b.fittings.length) {
    out.push('', 'FITTINGS')
    for (const f of b.fittings) out.push(`  ${f.qty} × ${f.name}`)
  }
  out.push('', `Prices are not included. ${b.count} things in total.`)
  return out.join('\n')
}
