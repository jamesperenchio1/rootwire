/**
 * Several gardens, each fully independent (its own layout, plants, pipes, wires, program and place).
 *
 * The garden being edited stays exactly where it always was (`useGarden.garden`, autosaved under
 * `rootwire:garden`), so sync, undo and every tool keep working unchanged. Every other garden is parked in
 * a library document in IndexedDB. Switching parks the current one and unparks the chosen one.
 */
import { get as idbGet, set as idbSet } from 'idb-keyval'
import { type Garden, type GardenKind, KIND_INFO, newGarden, uid } from '@/model/garden'
import { Garden as GardenSchema } from '@/model/garden'
import { KEY, useGarden } from './store'

const LIB = 'rootwire:library'

/** the parked gardens, by id (never includes the active one) */
export async function parked(): Promise<Record<string, Garden>> {
  const active = useGarden.getState().garden?.id
  const raw = (await idbGet(LIB).catch(() => undefined)) as Record<string, unknown> | undefined
  const out: Record<string, Garden> = {}
  for (const [id, v] of Object.entries(raw ?? {})) {
    const p = GardenSchema.safeParse(v)
    if (p.success && id !== active) out[id] = p.data
  }
  return out
}

const keep = (lib: Record<string, Garden>) => idbSet(LIB, lib)

export interface GardenInfo {
  id: string
  name: string
  kind: GardenKind
  items: number
  active: boolean
}

export const infoOf = (g: Garden, active: boolean): GardenInfo => ({ id: g.id, name: g.name, kind: g.kind, items: g.items.length, active })

export async function listGardens(): Promise<GardenInfo[]> {
  const cur = useGarden.getState().garden
  const lib = await parked()
  const all = [...(cur ? [infoOf(cur, true)] : []), ...Object.values(lib).map((g) => infoOf(g, false))]
  return all
}

/** make `id` the garden you are working in; the one you leave is parked exactly as it is */
export async function switchGarden(id: string): Promise<boolean> {
  const s = useGarden.getState()
  const cur = s.garden
  if (cur?.id === id) return true
  const lib = await parked()
  const next = lib[id]
  if (!next) return false
  delete lib[id]
  if (cur) lib[cur.id] = cur
  // write both documents now (the store's own autosave is debounced, and a reload in between must not find the
  // old garden still marked active while it is also parked)
  await idbSet(KEY, next)
  await keep(lib)
  useGarden.getState().set(next)
  return true
}

/** a new, empty garden of this kind, parked beside the current one and opened */
export async function createGarden(kind: GardenKind, name?: string): Promise<string> {
  const cur = useGarden.getState().garden
  const g = newGarden(kind, { ...KIND_INFO[kind].size }, cur?.place)
  g.name = name?.trim() || `${KIND_INFO[kind].label} ${Object.keys(await parked()).length + 2}`
  const lib = await parked()
  lib[g.id] = g
  await keep(lib)
  await switchGarden(g.id)
  return g.id
}

/** a new game garden (see src/game), parked beside the current one and opened */
export async function createGame(): Promise<string> {
  const { newGameGarden } = await import('@/game/start')
  const g = newGameGarden()
  const lib = await parked()
  lib[g.id] = g
  await keep(lib)
  await switchGarden(g.id)
  return g.id
}

/** a copy of a garden (default: the one open), parked; ids inside stay valid because each garden is its own document */
export async function duplicateGarden(id?: string): Promise<string | undefined> {
  const cur = useGarden.getState().garden
  const lib = await parked()
  const src = !id || id === cur?.id ? cur : lib[id]
  if (!src) return undefined
  const copy: Garden = { ...JSON.parse(JSON.stringify(src)), id: uid('g'), name: `${src.name} copy`, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }
  lib[copy.id] = copy
  await keep(lib)
  return copy.id
}

export async function renameGarden(id: string, name: string): Promise<void> {
  const n = name.trim()
  if (!n) return
  const s = useGarden.getState()
  if (s.garden?.id === id) return s.edit((d) => void (d.name = n))
  const lib = await parked()
  const g = lib[id]
  if (!g) return
  g.name = n
  await keep(lib)
}

/** delete a garden for good. Deleting the open one opens another; deleting the only one is refused */
export async function deleteGarden(id: string): Promise<boolean> {
  const s = useGarden.getState()
  const lib = await parked()
  if (s.garden?.id === id) {
    const other = Object.keys(lib)[0]
    if (!other) return false
    await switchGarden(other)
    const after = await parked()
    delete after[id]
    await keep(after)
    return true
  }
  if (!lib[id]) return false
  delete lib[id]
  await keep(lib)
  return true
}
