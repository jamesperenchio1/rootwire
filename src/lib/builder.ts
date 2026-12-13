import { create } from 'zustand'

/** Which template builder sheet is open over the app (editable preview first, placed after). */
export const useBuilder = create<{ open?: { kind: 'hydro' | 'tent'; method?: string }; show: (kind: 'hydro' | 'tent', method?: string) => void; close: () => void }>((set) => ({
  show: (kind, method) => set({ open: { kind, method } }),
  close: () => set({ open: undefined }),
}))
