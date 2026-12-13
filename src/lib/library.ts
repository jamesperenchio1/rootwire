/**
 * Several gardens, each fully independent (its own layout, plants, pipes, wires, program and place).
 *
 * This is a small garden-shaped API over the project list in `./projects` (one document per project under
 * `rootwire:doc:<id>`, plus an index). There is one store: the Projects screen and these helpers always see
 * the same list. The garden being edited stays where it always was (`useGarden.garden`, autosaved under
 * `rootwire:garden`), so sync, undo and every tool keep working unchanged.
 */
import { set as idbSet } from 'idb-keyval'
import { type Garden, type GardenKind, KIND_INFO, newGarden } from '@/model/garden'
import { deleteProject, duplicateProject, listProjects, openProject, renameProject, saveProject } from './projects'
import { KEY, useGarden } from './store'

export interface GardenInfo {
  id: string
  name: string
  kind: GardenKind
  items: number
  active: boolean
}

export const infoOf = (g: Garden, active: boolean): GardenInfo => ({ id: g.id, name: g.name, kind: g.kind, items: g.items.length, active })

/** the open garden is saved first so the list reflects what is on screen */
async function flush(): Promise<Garden | undefined> {
  const cur = useGarden.getState().garden
  if (cur) await saveProject(cur)
  return cur
}

/** the stored gardens you are not editing, by id */
export async function parked(): Promise<Record<string, Garden>> {
  const active = useGarden.getState().garden?.id
  const out: Record<string, Garden> = {}
  for (const m of await listProjects()) {
    if (m.id === active) continue
    const g = await openProject(m.id)
    if (g) out[g.id] = g
  }
  return out
}

export async function listGardens(): Promise<GardenInfo[]> {
  const cur = await flush()
  const others = Object.values(await parked())
  return [...(cur ? [infoOf(cur, true)] : []), ...others.map((g) => infoOf(g, false))]
}

/** make `id` the garden you are working in; the one you leave stays in the list exactly as it is */
export async function switchGarden(id: string): Promise<boolean> {
  const cur = await flush()
  if (cur?.id === id) return true
  const next = await openProject(id)
  if (!next) return false
  // write the active slot now (the store's own autosave is debounced, and a reload in between must open this one)
  await idbSet(KEY, next)
  useGarden.getState().set(next)
  return true
}

/** a new, empty garden of this kind, saved beside the current one and opened */
export async function createGarden(kind: GardenKind, name?: string): Promise<string> {
  const cur = await flush()
  const g = newGarden(kind, { ...KIND_INFO[kind].size }, cur?.place)
  g.name = name?.trim() || `${KIND_INFO[kind].label} ${(await listProjects()).length + 1}`
  await saveProject(g)
  await switchGarden(g.id)
  return g.id
}

/** a copy of a garden (default: the one open), saved but not opened */
export async function duplicateGarden(id?: string): Promise<string | undefined> {
  const cur = await flush()
  const copy = await duplicateProject(id ?? cur?.id ?? '')
  return copy?.id
}

export async function renameGarden(id: string, name: string): Promise<void> {
  const n = name.trim()
  if (!n) return
  const s = useGarden.getState()
  if (s.garden?.id === id) return s.edit((d) => void (d.name = n), { label: 'Rename project' })
  await renameProject(id, n)
}

/** delete a garden for good. Deleting the open one opens another; deleting the only one is refused */
export async function deleteGarden(id: string): Promise<boolean> {
  const s = useGarden.getState()
  const list = await listProjects()
  if (!list.some((m) => m.id === id) && s.garden?.id !== id) return false
  if (s.garden?.id === id) {
    const other = list.find((m) => m.id !== id)
    if (!other || !(await switchGarden(other.id))) return false
  }
  await deleteProject(id)
  return true
}
