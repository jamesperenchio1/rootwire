import { create } from 'zustand'

const KEY = 'rootwire:tutorial'

/** the first-run guide: on until finished or skipped (remembered in this browser) */
export const useTutorial = create<{ on: boolean; start: () => void; stop: () => void }>((set) => ({
  on: typeof localStorage !== 'undefined' && localStorage.getItem(KEY) !== 'done',
  start: () => {
    localStorage.removeItem(KEY)
    set({ on: true })
  },
  stop: () => {
    localStorage.setItem(KEY, 'done')
    set({ on: false })
  },
}))
