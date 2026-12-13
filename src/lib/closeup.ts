import { create } from 'zustand'

/** Which part is open in the full-screen close-up, if any. */
export const useCloseUp = create<{ id?: string; open: (id?: string) => void; close: () => void }>((set) => ({
  open: (id) => set({ id }),
  close: () => set({ id: undefined }),
}))
