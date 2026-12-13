/**
 * The design assistant's brain, minus the network: what the model is told about the house (a compact context),
 * what it may answer (design ops, validated by the same zod schema the app applies), and a small offline parser
 * for the common requests so the assistant still works with no key or no network. Pure and tested.
 */
import { z } from 'zod'
import { designObjects, getRoomType, materials, OBJECT_CATEGORIES, roomTypes, styles, zoneTypes } from '@/catalog/design'
import { landscapePlants } from '@/catalog/design/landscape'
import type { Garden } from '@/model/garden'
import { bbox, roomPolygon } from '@/lib/property/geom'
import { roomArea } from '@/lib/property/build'
import { applyOps, describeOp, Op, type OpResult } from '@/lib/property/ops'
import { roomOfItem } from '@/lib/property/objects'

const r1 = (x: number) => Math.round(x * 10) / 10

/** everything the model needs to know about this design, small enough for one request */
export function designContext(g: Garden, focus?: string) {
  const p = g.property
  const rooms = (p?.buildings ?? []).flatMap((b) =>
    b.floors.flatMap((f) =>
      f.rooms.map((r) => {
        const bb = bbox(roomPolygon(f, r.loop))
        return { id: r.id, name: r.name, type: r.type, floor: f.id, x: r1((bb.minX + bb.maxX) / 2), z: r1((bb.minZ + bb.maxZ) / 2), w: r1(bb.maxX - bb.minX), d: r1(bb.maxZ - bb.minZ), m2: r1(roomArea(f, r.id)), finish: [r.floor, r.wall].filter(Boolean).join('/') || undefined }
      }),
    ),
  )
  const objects = g.items
    .filter((i) => !i.parent && i.thing !== 'plant')
    .slice(0, 120)
    .map((i) => ({ id: i.id, thing: i.thing, room: roomOfItem(p, i)?.id, x: r1(i.x), z: r1(i.z), rot: Math.round((i.rot * 180) / Math.PI) }))
  return {
    focus,
    style: p?.style,
    brief: p?.brief,
    units: p?.units,
    lot: { w: g.size.w, d: g.size.d, note: 'x east, z south, origin at the lot centre, metres' },
    buildings: (p?.buildings ?? []).map((b) => ({ id: b.id, name: b.name, roof: `${b.roof.kind} ${b.roof.pitch}°`, facade: b.facade, floors: b.floors.map((f) => ({ id: f.id, name: f.name, level: f.level })) })),
    rooms,
    objects,
    zones: (p?.zones ?? []).map((z) => {
      const bb = bbox(z.polygon)
      return { id: z.id, name: z.name, type: z.type, x: r1((bb.minX + bb.maxX) / 2), z: r1((bb.minZ + bb.maxZ) / 2), w: r1(bb.maxX - bb.minX), d: r1(bb.maxZ - bb.minZ) }
    }),
    features: (p?.features ?? []).map((f) => ({ id: f.id, kind: f.kind, name: f.name })),
  }
}

/** the catalogue as the model sees it: ids it may use, grouped so it can find them */
export function catalogue() {
  const objects: Record<string, string[]> = {}
  for (const c of OBJECT_CATEGORIES) objects[c.id] = designObjects.filter((o) => o.category === c.id).map((o) => `${o.id} (${o.name}, ${o.size.w}x${o.size.d})`)
  const mats: Record<string, string[]> = {}
  for (const m of materials) for (const u of m.uses) (mats[u] ??= []).push(m.id)
  return {
    objects,
    materials: mats,
    roomTypes: roomTypes.map((r) => r.id),
    zoneTypes: zoneTypes.map((z) => z.id),
    styles: styles.map((s) => s.id),
    plants: landscapePlants.map((p) => `${p.id} (${p.common}, ${p.form})`),
  }
}

/** the operation schema the model must answer in, from the zod source of truth */
export const opsJsonSchema = () => z.toJSONSchema(z.array(Op), { unrepresentable: 'any' })

export function systemPrompt(): string {
  return [
    'You are the design assistant inside an architecture and landscape studio. The user describes what they want for their house and garden; you answer with structured design operations the app previews and the user accepts.',
    'Reply with ONLY a JSON object: {"ops":[...],"reply":"one or two plain sentences: what you will change and why"}.',
    'Each op must match this JSON schema (an array of these objects):',
    JSON.stringify(opsJsonSchema()),
    'Rules: use only ids that appear in the context or the catalogue. Coordinates are metres on the lot (x east, z south). Angles are degrees. Prefer room/zone ids over raw coordinates so the app finds free spots itself. Later ops may refer to things earlier ops create via "ref" names. Keep a request to at most 20 ops. Respect the project style unless asked to change it. If the request is unclear or impossible, return no ops and ask one short question in reply.',
    'Catalogue:',
    JSON.stringify(catalogue()),
  ].join('\n')
}

/** keep the ops that validate; count the ones that do not */
export function sanitizeOps(raw: unknown): { ops: Op[]; dropped: number } {
  if (!Array.isArray(raw)) return { ops: [], dropped: 0 }
  const ops: Op[] = []
  let dropped = 0
  for (const x of raw.slice(0, 30)) {
    const r = Op.safeParse(x)
    if (r.success) ops.push(r.data)
    else dropped++
  }
  return { ops, dropped }
}

/** parse the model's text: JSON, possibly fenced */
export function parseModelReply(text: string): { ops: Op[]; reply?: string; dropped: number } {
  const body = text.replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/, '').trim()
  const start = body.indexOf('{')
  const end = body.lastIndexOf('}')
  const parsed = JSON.parse(start >= 0 && end > start ? body.slice(start, end + 1) : body)
  const { ops, dropped } = sanitizeOps(parsed?.ops)
  return { ops, dropped, reply: typeof parsed?.reply === 'string' ? parsed.reply.slice(0, 600) : undefined }
}

/** dry-run ops on a copy: the document as it would be, and how each op went */
export function previewOps(g: Garden, ops: Op[]): { doc: Garden; results: OpResult[]; lines: { text: string; ok: boolean; error?: string }[] } {
  const doc = structuredClone(g)
  const results = applyOps(doc, ops)
  const lines = ops.map((op, i) => ({ text: describeOp(g, op), ok: !!results[i]?.ok, error: results[i]?.error }))
  return { doc, results, lines }
}

/* ------------------------------------------------------------------ offline: the phrases people use most */

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()
const words = (s: string) => norm(s).split(' ').filter((w) => w.length > 2)

function bestRoom(g: Garden, text: string) {
  const t = norm(text)
  const rooms = (g.property?.buildings ?? []).flatMap((b) => b.floors.flatMap((f) => f.rooms))
  // a room named in the request ("in the kitchen", "main bedroom"), longest name first
  return [...rooms].sort((a, b) => b.name.length - a.name.length).find((r) => t.includes(norm(r.name)) || t.includes(norm(getRoomType(r.type)?.name ?? '~')))
}

function bestObject(text: string) {
  const t = norm(text)
  let best: { id: string; score: number } | undefined
  for (const o of designObjects) {
    const name = norm(o.name)
    let score = t.includes(name) ? 10 + name.length : 0
    if (!score) {
      const ws = words(o.name)
      const hit = ws.filter((w) => t.includes(w) || t.includes(w.replace(/s$/, ''))).length
      if (hit && hit === ws.length) score = 5 + hit
      else if (hit && o.tags.some((tag) => t.includes(norm(tag)))) score = 2 + hit
    }
    if (score && (!best || score > best.score)) best = { id: o.id, score }
  }
  return best?.id
}

/**
 * The offline parser: "add a sofa to the living room", "make it japandi", "a gable roof", "paint the kitchen
 * walls sage", "plant an olive tree". Returns no ops when it does not recognise the request.
 */
export function parseDesign(text: string, g: Garden): { ops: Op[]; reply?: string } {
  const t = norm(text)
  const style = styles.find((s) => t.includes(norm(s.name)) || t.includes(s.id.replace(/-/g, ' ')))
  if (style && /\b(style|make|go|turn|restyle|look|feel)\b/.test(t)) return { ops: [{ op: 'SET_STYLE', style: style.id, apply: true }], reply: `Re-finishing the house in ${style.name}.` }
  const roof = (['gable', 'hip', 'shed', 'flat'] as const).find((k) => t.includes(`${k} roof`))
  if (roof) return { ops: [{ op: 'SET_ROOF', kind: roof }], reply: `A ${roof} roof.` }
  const room = bestRoom(g, text)
  if (/\b(paint|walls?|floor|flooring|tiles?|carpet)\b/.test(t) && room) {
    const slot = /\b(floor|flooring|tiles?|carpet|parquet)\b/.test(t) && !/\bwalls?\b/.test(t) ? 'floor' : 'wall'
    const mat = materials.filter((m) => m.uses.includes(slot)).find((m) => words(m.name).some((w) => t.includes(w) && !['wall', 'floor', 'paint'].includes(w)))
    if (mat) return { ops: [{ op: 'SET_MATERIAL', target: room.id, slot, material: mat.id }], reply: `${room.name} ${slot}: ${mat.name}.` }
  }
  const lp = landscapePlants.find((p) => t.includes(norm(p.common)))
  if (lp && /\b(plant|add|put|grow)\b/.test(t)) {
    const zone = g.property?.zones.find((z) => t.includes(norm(z.name))) ?? g.property?.zones.find((z) => z.type === 'lawn' || z.type === 'garden-bed')
    const count = Number(t.match(/\b(\d{1,2})\b/)?.[1] ?? 1)
    if (zone) return { ops: [{ op: 'ADD_PLANT', plant: lp.id, zone: zone.id, count }], reply: `Planting ${count > 1 ? `${count} ` : 'a '}${lp.common.toLowerCase()} in the ${zone.name.toLowerCase()}.` }
  }
  if (/\b(add|put|place|want|need|get)\b/.test(t)) {
    const obj = bestObject(text)
    if (obj && room) return { ops: [{ op: 'ADD_OBJECT', object: obj, room: room.id }], reply: `Adding it to the ${room.name.toLowerCase()}.` }
    if (obj) {
      const zone = g.property?.zones.find((z) => t.includes(norm(z.name)))
      if (zone) return { ops: [{ op: 'ADD_OBJECT', object: obj, zone: zone.id }], reply: `Adding it to the ${zone.name.toLowerCase()}.` }
      return { ops: [], reply: 'Which room should it go in?' }
    }
  }
  return { ops: [] }
}
