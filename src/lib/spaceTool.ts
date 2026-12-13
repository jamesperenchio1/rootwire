import { create } from 'zustand'
import { type Garden, type Opening, uid } from '@/model/garden'
import { MIN_WALL, nearestWall, placeOpening, snapWallPoint, spaceOf, wallLength } from './space'
import { useGarden } from './store'

export type SpaceMode = 'off' | 'wall' | 'door' | 'window' | 'roller' | 'vent' | 'erase'

/** which of the space tools is picked, and the corner a wall being drawn started from */
export const useSpaceTool = create<{ mode: SpaceMode; from?: { x: number; z: number }; set: (mode: SpaceMode) => void; setFrom: (p?: { x: number; z: number }) => void }>((set) => ({
  mode: 'off',
  set: (mode) => set({ mode, from: undefined }),
  setFrom: (from) => set({ from }),
}))

/** make sure the garden has a space of its own to edit (gardens made before spaces existed work one out from their kind) */
function own(d: Garden) {
  if (!d.space) d.space = spaceOf(d) ?? { style: 'room', height: 2.6, walls: [] }
  return d.space
}

/** a click at (x, z) with the current tool. Returns a plain-words note for the toast. */
export function spaceClick(x: number, z: number): string | undefined {
  const { mode, from, setFrom } = useSpaceTool.getState()
  const s = useGarden.getState()
  const g = s.garden
  if (!g || mode === 'off') return undefined
  if (mode === 'wall') {
    const p = snapWallPoint(x, z, from)
    if (!from) {
      setFrom(p)
      return 'Click where the wall ends. Click the same spot twice to stop.'
    }
    if (Math.hypot(p.x - from.x, p.z - from.z) < MIN_WALL) {
      setFrom(undefined)
      return 'Wall drawing stopped.'
    }
    s.edit((d) => {
      own(d).walls.push({ id: uid('w'), a: { ...from }, b: p, thick: 0.12, openings: [] })
    })
    setFrom(p)
    return undefined
  }
  const space = spaceOf(g)
  const hit = space && nearestWall(space, x, z, 0.5)
  if (!hit) return 'Click on a wall.'
  if (mode === 'erase') {
    // an opening under the click goes first, then the wall
    const near = hit.wall.openings.find((o) => Math.abs(o.at - hit.t) <= o.w / 2)
    s.edit((d) => {
      const sp = own(d)
      const w = sp.walls.find((q) => q.id === hit.wall.id)
      if (!w) return
      if (near) w.openings = w.openings.filter((o) => o.id !== near.id)
      else sp.walls = sp.walls.filter((q) => q.id !== w.id)
    })
    return undefined
  }
  const height = space.height
  const o = placeOpening(hit.wall, mode as Opening['kind'], hit.t, height)
  if (!o) return `No room for a ${mode} there.`
  s.edit((d) => {
    own(d).walls.find((q) => q.id === hit.wall.id)?.openings.push(o)
  })
  return undefined
}

export { wallLength }

// dev and test helper (like window.__garden)
if (typeof window !== 'undefined') Object.assign(window, { __spaceTool: useSpaceTool })
