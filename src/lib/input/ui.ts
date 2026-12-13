'use client'
/** Small UI state for the input layer (menus, sheets, clipboard, box selection) kept out of the garden store. */
import { create } from 'zustand'
import type { Guide } from './snapping'
import type { Clip } from './clipboard'

export type MenuTarget = { kind: 'item'; id: string } | { kind: 'pipe'; id: string } | { kind: 'ground' }

interface Ui {
  menu?: { x: number; y: number; target: MenuTarget; at: { x: number; z: number } }
  openMenu: (m: Ui['menu']) => void
  closeMenu: () => void
  help: boolean
  setHelp: (on: boolean) => void
  /** the projects screen */
  projects: boolean
  setProjects: (on: boolean) => void
  quick?: { at?: { x: number; z: number } }
  setQuick: (q: Ui['quick']) => void
  /** the plant card that is open */
  info?: string
  setInfo: (id?: string) => void
  clip?: Clip
  setClip: (c?: Clip) => void
  /** the box being dragged to select (screen pixels) */
  box?: { x0: number; y0: number; x1: number; y1: number }
  setBox: (b?: Ui['box']) => void
}

export const useUi = create<Ui>((set) => ({
  openMenu: (menu) => set({ menu }),
  closeMenu: () => set({ menu: undefined }),
  help: false,
  setHelp: (help) => set({ help }),
  projects: false,
  setProjects: (projects) => set({ projects }),
  setQuick: (quick) => set({ quick }),
  setInfo: (info) => set({ info }),
  setClip: (clip) => set({ clip }),
  setBox: (box) => set({ box }),
}))

/** what an item drag is doing right now: where it would land and the alignment guides to draw */
interface DragState {
  /** snapped centre the held item(s) would land on (world metres) */
  x: number
  z: number
  /** how far the group moved from where it started */
  dx: number
  dz: number
  guides: Guide[]
  /** Alt held: dropping makes a copy */
  copy: boolean
  /** ids that move together */
  ids: string[]
  set: (d: Partial<Omit<DragState, 'set' | 'reset'>>) => void
  reset: () => void
}
export const useDragState = create<DragState>((set) => ({
  x: 0,
  z: 0,
  dx: 0,
  dz: 0,
  guides: [],
  copy: false,
  ids: [],
  set: (d) => set(d),
  reset: () => set({ guides: [], copy: false, ids: [], dx: 0, dz: 0 }),
}))

/** the item under the pointer (for the hover glow and the cursor) */
export type HoverState = { id?: string; pipe?: string; handle?: 'rot' | 'ew' | 'ns' }
export const useHover = create<HoverState & { set: (h: HoverState) => void }>((set) => ({
  set: (h) => set({ id: undefined, pipe: undefined, handle: undefined, ...h }),
}))
