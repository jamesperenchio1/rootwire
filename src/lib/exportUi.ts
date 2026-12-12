'use client'
import { create } from 'zustand'

/** whether the parts / pins / wiring sheet is open, and which tab it starts on */
export const useExportUi = create<{ open: boolean; tab: 'parts' | 'sketch'; show: (tab?: 'parts' | 'sketch') => void; hide: () => void }>((set) => ({
  open: false,
  tab: 'parts',
  show: (tab = 'parts') => set({ open: true, tab }),
  hide: () => set({ open: false }),
}))
