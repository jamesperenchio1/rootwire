'use client'
import { create } from 'zustand'

/** whether the "Send to my board" panel is open, and which board it starts on */
export const useFlashUi = create<{ open: boolean; board?: string; show: (boardId?: string) => void; hide: () => void }>((set) => ({
  open: false,
  board: undefined,
  show: (board) => set({ open: true, board }),
  hide: () => set({ open: false }),
}))
