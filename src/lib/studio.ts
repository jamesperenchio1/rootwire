'use client'
/**
 * The design studio's working state (not saved): which mode's panel is open, which drawing tool the plan uses,
 * and which part of the building is picked (a room, wall, opening, zone or feature; furniture and plants use the
 * garden's own selection). `runOps` is how every studio button changes the design: one labelled undo step.
 */
import { create } from 'zustand'
import { applyOps, type Op, type OpResult } from '@/lib/property/ops'
import { useGarden } from '@/lib/store'

export type Mode = 'build' | 'interior' | 'exterior' | 'landscape' | 'garden' | 'review'
export type Tool = 'select' | 'room' | 'wall' | 'door' | 'window' | 'sliding' | 'opening'

export const MODES: { id: Mode; label: string; hint: string }[] = [
  { id: 'build', label: 'Build', hint: 'Rooms, walls, doors, windows, floors' },
  { id: 'interior', label: 'Interior', hint: 'Furniture, lighting, finishes, style' },
  { id: 'exterior', label: 'Exterior', hint: 'Facade, roof, outdoor living' },
  { id: 'landscape', label: 'Landscape', hint: 'Trees, shrubs, hedges, lawns' },
  { id: 'garden', label: 'Garden', hint: 'Edible beds, water and smart parts' },
  { id: 'review', label: 'Review', hint: 'Scores, problems and one-click fixes' },
]

type StudioStore = {
  mode?: Mode
  tool: Tool
  /** a picked part of the building or grounds: room, wall, opening, zone or feature id */
  pick?: string
  setMode: (m?: Mode) => void
  setTool: (t: Tool) => void
  setPick: (id?: string) => void
}

export const useStudio = create<StudioStore>((set) => ({
  mode: undefined,
  tool: 'select',
  pick: undefined,
  setMode: (mode) => set((s) => ({ mode, tool: mode === 'build' ? s.tool : 'select' })),
  setTool: (tool) => set({ tool }),
  setPick: (pick) => {
    set({ pick })
    if (pick) useGarden.getState().select(undefined)
  },
}))

/** apply design operations as one undo step; reports the first problem in the toast and returns every result */
export function runOps(ops: Op[], label: string): OpResult[] {
  let results: OpResult[] = []
  const s = useGarden.getState()
  s.edit(
    (d) => {
      results = applyOps(d, ops)
    },
    { label },
  )
  const bad = results.find((r) => !r.ok)
  if (bad) s.say(bad.error ?? 'That did not work.', true)
  return results
}

// picking furniture (the garden's selection) un-picks a wall or a room, so only one inspector shows
useGarden.subscribe((s, prev) => {
  if (s.selected && s.selected !== prev.selected && useStudio.getState().pick) useStudio.setState({ pick: undefined })
})
