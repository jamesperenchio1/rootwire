/**
 * Many projects on one device. Each document is stored under `rootwire:doc:<id>` and listed in a small index
 * (`rootwire:projects`) so the projects screen never has to read every document. The open project is still
 * mirrored to `rootwire:garden` by the store, which keeps older builds and the e2e hooks working.
 */
import { del as idbDel, get as idbGet, set as idbSet } from 'idb-keyval'
import { z } from 'zod'
import { Garden, uid } from '@/model/garden'

export const INDEX_KEY = 'rootwire:projects'
export const docKey = (id: string) => `rootwire:doc:${id}`

export const ProjectMeta = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.string(),
  updatedAt: z.string(),
  createdAt: z.string().optional(),
  place: z.string().optional(),
  /** a one-line summary for the list: "4 rooms · 180 m² · 30 × 40 m lot" */
  summary: z.string().optional(),
})
export type ProjectMeta = z.infer<typeof ProjectMeta>

/** the storage the index lives in (IndexedDB in the browser, a Map in tests) */
export type Kv = { get: (k: string) => Promise<unknown>; set: (k: string, v: unknown) => Promise<void>; del: (k: string) => Promise<void> }
export const idbKv: Kv = { get: (k) => idbGet(k), set: (k, v) => idbSet(k, v), del: (k) => idbDel(k) }

export function summarize(g: Garden): string {
  const parts: string[] = []
  const p = g.property
  if (p) {
    const rooms = p.buildings.reduce((s, b) => s + b.floors.reduce((t, f) => t + f.rooms.length, 0), 0)
    const floors = p.buildings.reduce((s, b) => s + b.floors.length, 0)
    if (rooms) parts.push(`${rooms} room${rooms === 1 ? '' : 's'}`)
    if (floors > 1) parts.push(`${floors} floors`)
    if (p.zones.length) parts.push(`${p.zones.length} outdoor area${p.zones.length === 1 ? '' : 's'}`)
  } else {
    const plants = g.items.filter((i) => i.thing === 'plant').length
    if (plants) parts.push(`${plants} plant${plants === 1 ? '' : 's'}`)
  }
  parts.push(`${g.size.w} × ${g.size.d} m`)
  return parts.join(' · ')
}

export const metaOf = (g: Garden): ProjectMeta => ({
  id: g.id,
  name: g.name,
  kind: g.kind,
  updatedAt: g.updatedAt,
  createdAt: g.createdAt,
  place: g.place?.name,
  summary: summarize(g),
})

/** newest first, one entry per id */
export function upsert(list: ProjectMeta[], m: ProjectMeta): ProjectMeta[] {
  return [m, ...list.filter((x) => x.id !== m.id)].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export async function listProjects(kv: Kv = idbKv): Promise<ProjectMeta[]> {
  const raw = await kv.get(INDEX_KEY).catch(() => undefined)
  const parsed = z.array(ProjectMeta).safeParse(raw)
  return parsed.success ? parsed.data : []
}

/** write the document and its index entry; the index write is skipped when nothing listed changed */
export async function saveProject(g: Garden, kv: Kv = idbKv): Promise<void> {
  await kv.set(docKey(g.id), g)
  const list = await listProjects(kv)
  const m = metaOf(g)
  const old = list.find((x) => x.id === g.id)
  if (old && JSON.stringify(old) === JSON.stringify(m)) return
  await kv.set(INDEX_KEY, upsert(list, m))
}

export async function openProject(id: string, kv: Kv = idbKv): Promise<Garden | undefined> {
  const parsed = Garden.safeParse(await kv.get(docKey(id)).catch(() => undefined))
  return parsed.success ? parsed.data : undefined
}

export async function deleteProject(id: string, kv: Kv = idbKv): Promise<void> {
  await kv.del(docKey(id))
  await kv.set(INDEX_KEY, (await listProjects(kv)).filter((x) => x.id !== id))
}

/** a copy with a fresh id, saved alongside the original */
export async function duplicateProject(id: string, kv: Kv = idbKv): Promise<Garden | undefined> {
  const g = await openProject(id, kv)
  if (!g) return undefined
  const now = new Date().toISOString()
  const copy: Garden = { ...structuredClone(g), id: uid('g'), name: `${g.name} (copy)`, createdAt: now, updatedAt: now }
  await saveProject(copy, kv)
  return copy
}

export async function renameProject(id: string, name: string, kv: Kv = idbKv): Promise<void> {
  const g = await openProject(id, kv)
  if (!g) return
  await saveProject({ ...g, name, updatedAt: new Date().toISOString() }, kv)
}

/** where an earlier "My gardens" switcher parked the gardens you were not editing (one map of id → garden) */
export const LEGACY_LIBRARY_KEY = 'rootwire:library'

/**
 * Move gardens parked by the old switcher into the project list, once. A garden already in the list keeps
 * whichever copy was edited last. Unreadable entries are left out, as `Garden.safeParse` drops them elsewhere.
 * Returns how many were moved.
 */
export async function migrateLegacyLibrary(kv: Kv = idbKv): Promise<number> {
  const raw = (await kv.get(LEGACY_LIBRARY_KEY).catch(() => undefined)) as Record<string, unknown> | undefined
  if (!raw || typeof raw !== 'object') return 0
  let moved = 0
  for (const v of Object.values(raw)) {
    const p = Garden.safeParse(v)
    if (!p.success) continue
    const have = await openProject(p.data.id, kv)
    if (have && have.updatedAt >= p.data.updatedAt) continue
    await saveProject(p.data, kv)
    moved++
  }
  await kv.del(LEGACY_LIBRARY_KEY)
  return moved
}

/** a Map-backed store for tests */
export function memoryKv(): Kv & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>()
  return {
    data,
    get: async (k) => structuredClone(data.get(k)),
    set: async (k, v) => void data.set(k, structuredClone(v)),
    del: async (k) => void data.delete(k),
  }
}
