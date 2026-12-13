import { create } from 'zustand'

/** is the light map on (the colour overlay of PPFD over the canopy) */
export const useLightMap = create<{ on: boolean; toggle: () => void }>((set) => ({ on: false, toggle: () => set((s) => ({ on: !s.on })) }))
