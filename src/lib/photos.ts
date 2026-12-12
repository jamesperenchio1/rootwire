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

// ---------- Wikimedia Commons galleries ----------

export interface CommonsImage {
  /** the original upload (best quality, but heavy) */
  url: string
  /** a 640 px-wide rendition to show in a strip */
  thumb: string
  /** the file page, with the full licence and author */
  page?: string
  /** author as Commons lists it, HTML stripped */
  credit?: string
  /** short licence name, e.g. "CC BY-SA 4.0" */
  licence?: string
}

/** the strip is a nicety, so a failed or offline request leaves a gallery empty instead of throwing */
const COMMONS_MEM = new Map<string, Promise<CommonsImage[]>>()
const COMMONS_KEY = 'rootwire:commons:'
const COMMONS_MAX_AGE = 30 * 24 * 60 * 60 * 1000
/** PDFs, SVG sources and audio live on Commons too; the strip can only show photos */
const RASTER = /\.(jpe?g|png|webp|gif)$/i
/** Commons appends utm/tracking parameters to its URLs, so test the path only */
const isPhoto = (url: string) => RASTER.test(url.split('?')[0].split('#')[0])

/** the head word of a query ("Sweet basil" -> "basil") is what a file name usually says */
const headOf = (q: string) => q.toLowerCase().split(/\s+/).pop() ?? ''
const headTest = (q: string) => {
  const head = headOf(q)
  if (head.length < 3) return undefined
  return new RegExp(`\\b${head.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?\\b`, 'i')
}
/** "File:Aphids on a rose.jpg" -> "Aphids on a rose" */
const fileWords = (title?: string) => (title ?? '').replace(/^File:/i, '').replace(/\.\w+$/, '')

const plain = (html?: string) =>
  html
    ? html
        .replace(/<[^>]*>/g, ' ')
        .replace(/&(?:amp|#38);/g, '&')
        .replace(/&(?:quot|#34);/g, '"')
        .replace(/&(?:apos|#39);/g, "'")
        .replace(/&(?:lt|#60);/g, '<')
        .replace(/&(?:gt|#62);/g, '>')
        .replace(/&nbsp;/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    : undefined

/**
 * Photos of a subject from Wikimedia Commons (CC), searched by file name/metadata.
 * Cached per query in localStorage because Commons is slow and rate-limited.
 */
export function commonsImages(query: string, n = 6): Promise<CommonsImage[]> {
  const q = query.trim()
  const want = Math.max(1, Math.min(20, Math.round(n)))
  const key = `${q}|${want}`
  const hit = COMMONS_MEM.get(key)
  if (hit) return hit
  const pr = (async (): Promise<CommonsImage[]> => {
    const store = COMMONS_KEY + q.toLowerCase()
    try {
      const raw = localStorage.getItem(store)
      if (raw) {
        const c = JSON.parse(raw) as { at?: number; items?: CommonsImage[] }
        if (Array.isArray(c?.items) && Date.now() - (c?.at ?? 0) < COMMONS_MAX_AGE) return c.items.slice(0, want)
      }
    } catch {}
    try {
      // ask for extra files because some hits are PDFs, diagrams or duplicates (the API caps gsrlimit at 50)
      const url = `https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrnamespace=6&gsrlimit=${Math.min(50, want * 3)}&gsrsearch=${encodeURIComponent(q)}&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=640`
      const r = await fetch(url)
      if (!r.ok) return []
      const j = (await r.json()) as {
        query?: {
          pages?: Record<
            string,
            { title?: string; imageinfo?: { url?: string; thumburl?: string; descriptionurl?: string; extmetadata?: Record<string, { value?: string }> }[] }
          >
        }
      }
      const found: { item: CommonsImage; named: boolean }[] = []
      const named = headTest(q)
      for (const pg of Object.values(j.query?.pages ?? {})) {
        const ii = pg.imageinfo?.[0]
        const original = ii?.url
        if (!original || !isPhoto(original)) continue
        if (found.some((x) => x.item.url === original)) continue
        found.push({
          named: !named || named.test(fileWords(pg.title)),
          item: {
            url: original,
            thumb: ii?.thumburl ?? original,
            page: ii?.descriptionurl ?? (pg.title ? `https://commons.wikimedia.org/wiki/${encodeURIComponent(pg.title.replace(/ /g, '_'))}` : undefined),
            credit: plain(ii?.extmetadata?.Artist?.value),
            licence: plain(ii?.extmetadata?.LicenseShortName?.value),
          },
        })
      }
      // full-text search drags in lookalikes ("basilica" for basil), so prefer files named after the
      // subject — but never let that filter empty a gallery that had usable photos
      const picked = found.filter((x) => x.named)
      const items = (picked.length >= Math.min(3, want) ? picked : found).slice(0, want).map((x) => x.item)
      // an empty answer is often just a blocked/offline request, so only successes are kept for a month
      if (items.length)
        try {
          localStorage.setItem(store, JSON.stringify({ at: Date.now(), items }))
        } catch {}
      return items
    } catch {
      return []
    }
  })()
  COMMONS_MEM.set(key, pr)
  return pr
}

/** undefined while the search runs, then an array (often empty when offline) */
export function useCommonsImages(query: string | undefined, n = 6) {
  const [items, setItems] = useState<CommonsImage[] | undefined>()
  useEffect(() => {
    let live = true
    setItems(undefined)
    if (!query?.trim()) {
      setItems([])
    } else {
      commonsImages(query, n).then((x) => live && setItems(x))
    }
    return () => {
      live = false
    }
  }, [query, n])
  return items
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
