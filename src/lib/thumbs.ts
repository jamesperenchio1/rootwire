'use client'
import { create } from 'zustand'

const KEY = 'rootwire:thumb:v1:'

/** Pictures of catalog things, rendered once in the browser and kept in localStorage. */
export const useThumbs = create<{ urls: Record<string, string>; queue: string[]; want: (id: string) => void; done: (id: string, url: string) => void }>((set, get) => ({
  urls: {},
  queue: [],
  want: (id) => {
    const s = get()
    if (s.urls[id] || s.queue.includes(id)) return
    try {
      const hit = localStorage.getItem(KEY + id)
      if (hit) return set({ urls: { ...s.urls, [id]: hit } })
    } catch {}
    set({ queue: [...s.queue, id] })
  },
  done: (id, url) => {
    try {
      localStorage.setItem(KEY + id, url)
    } catch {}
    set({ urls: { ...get().urls, [id]: url }, queue: get().queue.filter((q) => q !== id) })
  },
}))
