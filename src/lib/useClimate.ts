'use client'
import { create } from 'zustand'
import { type Air, air, type Frost, frost, frostGuess, type Weather, weather } from './climate'

interface S {
  at?: string
  wx?: Weather
  air?: Air
  frost?: Frost
  error?: string
  load: (lat: number, lon: number) => void
}

/** one shared copy of the local climate, loaded once per place */
export const useClimate = create<S>((set, get) => ({
  load: (lat, lon) => {
    const at = `${lat.toFixed(2)},${lon.toFixed(2)}`
    if (get().at === at) return
    set({ at, wx: undefined, air: undefined, frost: undefined, error: undefined })
    // never leave the top bar saying "Loading weather…": after 10 s (or on any failure) we say typical weather
    const giveUp = setTimeout(() => get().at === at && !get().wx && set({ error: 'Typical weather' }), 10_000)
    weather(lat, lon)
      .then((wx) => {
        clearTimeout(giveUp)
        if (get().at === at) set({ wx, error: undefined })
      })
      .catch(() => {
        clearTimeout(giveUp)
        if (get().at === at) set({ error: 'Typical weather' })
      })
    air(lat, lon)
      .then((a) => get().at === at && set({ air: a }))
      .catch(() => {})
    set({ frost: frostGuess(lat) })
    frost(lat, lon)
      .then((f) => get().at === at && set({ frost: f }))
      .catch(() => {})
  },
}))
