'use client'
import { useEffect, useState } from 'react'
import type { Plant } from '@/catalog'

/**
 * Plant photos and a short description from Wikipedia (CC BY-SA), fetched by the
 * visitor's browser and cached locally. The page title is the scientific name unless
 * a better article exists.
 */
const TITLE: Record<string, string> = {
  'lettuce-butterhead': 'Butterhead lettuce',
  'lettuce-romaine': 'Romaine lettuce',
  'tomato-indeterminate': 'Tomato',
  'tomato-cherry': 'Cherry tomato',
  'pepper-sweet': 'Bell pepper',
  'chili-pepper': 'Chili pepper',
  'basil-sweet': 'Basil',
  'swiss-chard': 'Chard',
  'bok-choy': 'Bok choy',
  'corn-sweet': 'Sweet corn',
  'pea-snap': 'Snap pea',
  'bean-bush': 'Green bean',
  'strawberry-day-neutral': 'Strawberry',
  'lemon-dwarf': 'Meyer lemon',
  'apple-dwarf': 'Apple',
  'banana-dwarf': 'Banana',
  'melon-cantaloupe': 'Cantaloupe',
  'microgreens-pea': 'Microgreen',
  'microgreens-radish': 'Radish',
  'cannabis-photoperiod': 'Cannabis sativa',
  'oyster-mushroom': 'Pleurotus ostreatus',
  hops: 'Hops',
  wheatgrass: 'Wheatgrass',
  pothos: 'Epipremnum aureum',
  monstera: 'Monstera deliciosa',
  maple: 'Acer palmatum',
  cherry: 'Prunus avium',
}

export interface WikiInfo {
  title: string
  thumb?: string
  image?: string
  extract?: string
  url?: string
}

const mem = new Map<string, Promise<WikiInfo | undefined>>()
const KEY = 'rootwire:wiki:'

export function wikiInfo(p: Plant): Promise<WikiInfo | undefined> {
  const title = TITLE[p.id] ?? p.common
  let pr = mem.get(p.id)
  if (pr) return pr
  pr = (async () => {
    try {
      const cached = localStorage.getItem(KEY + p.id)
      if (cached) return JSON.parse(cached) as WikiInfo
    } catch {}
    const tryTitle = async (t: string) => {
      const r = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(t.replace(/ /g, '_'))}?redirect=true`)
      if (!r.ok) return undefined
      const j = (await r.json()) as { type?: string; title: string; extract?: string; thumbnail?: { source: string }; originalimage?: { source: string }; content_urls?: { desktop?: { page?: string } } }
      if (j.type === 'disambiguation' || !j.thumbnail) return undefined
      return { title: j.title, thumb: j.thumbnail?.source, image: j.originalimage?.source, extract: j.extract, url: j.content_urls?.desktop?.page } as WikiInfo
    }
    const info = (await tryTitle(title).catch(() => undefined)) ?? (await tryTitle(p.scientific).catch(() => undefined))
    if (info)
      try {
        localStorage.setItem(KEY + p.id, JSON.stringify(info))
      } catch {}
    return info
  })()
  mem.set(p.id, pr)
  return pr
}

export function useWiki(p: Plant | undefined) {
  const [info, setInfo] = useState<WikiInfo | undefined>()
  useEffect(() => {
    let live = true
    setInfo(undefined)
    if (p) wikiInfo(p).then((i) => live && setInfo(i))
    return () => {
      live = false
    }
  }, [p])
  return info
}

/** photo for any Wikipedia article title */
export function useWikiTitle(title: string) {
  const [info, setInfo] = useState<WikiInfo | undefined>()
  useEffect(() => {
    let live = true
    wikiInfo({ id: `t:${title}`, common: title, scientific: title } as Plant).then((i) => live && setInfo(i))
    return () => {
      live = false
    }
  }, [title])
  return info
}
