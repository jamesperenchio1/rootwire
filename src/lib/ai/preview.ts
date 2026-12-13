'use client'
/**
 * An AI proposal on show: the design as it would be is swapped into the store (so the plan, the 3D view and the
 * review all show it) without saving or recording history, and edits are locked until the user accepts (one undo
 * step, labelled with the request) or rejects (the original comes back untouched).
 */
import { create } from 'zustand'
import type { Garden } from '@/model/garden'
import type { Op } from '@/lib/property/ops'
import { lockEdits, useGarden } from '@/lib/store'
import { runOps } from '@/lib/studio'
import { previewOps } from './design'

export type PreviewLine = { text: string; ok: boolean; error?: string }

type PreviewStore = {
  on: boolean
  request?: string
  ops: Op[]
  lines: PreviewLine[]
  base?: Garden
  start: (request: string, ops: Op[]) => PreviewLine[]
  accept: () => void
  reject: () => void
}

export const useDesignPreview = create<PreviewStore>((set, get) => ({
  on: false,
  ops: [],
  lines: [],
  start: (request, ops) => {
    const s = useGarden.getState()
    if (get().on) get().reject()
    const base = s.garden
    if (!base) return []
    const p = previewOps(base, ops)
    set({ on: true, request, ops, lines: p.lines, base })
    useGarden.setState({ garden: p.doc })
    return p.lines
  },
  accept: () => {
    const { base, ops, lines, request } = get()
    if (!base) return
    set({ on: false, base: undefined })
    useGarden.setState({ garden: base })
    const good = ops.filter((_, i) => lines[i]?.ok)
    if (good.length) runOps(good, `AI: ${(request ?? 'change').slice(0, 48)}`)
    set({ ops: [], lines: [], request: undefined })
  },
  reject: () => {
    const { base } = get()
    set({ on: false, base: undefined, ops: [], lines: [], request: undefined })
    if (base) useGarden.setState({ garden: base })
  },
}))

export const isPreviewing = () => useDesignPreview.getState().on

lockEdits(isPreviewing)
