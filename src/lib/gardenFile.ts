'use client'
import { gunzipSync, gzipSync, strFromU8, strToU8 } from 'fflate'
import { Garden } from '@/model/garden'

/** a garden travels as gzipped JSON with a .rwg extension (fflate is already a dependency) */
export const GARDEN_EXT = '.rwg'

export function gardenFileName(g: Garden): string {
  const slug =
    (g.name || 'garden')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'garden'
  return `rootwire-${slug}-${(g.updatedAt || new Date().toISOString()).slice(0, 10)}${GARDEN_EXT}`
}

export function gardenFileBlob(g: Garden): Blob {
  const bytes = gzipSync(strToU8(JSON.stringify(g)), { level: 9 })
  return new Blob([bytes as unknown as BlobPart], { type: 'application/gzip' })
}

/** accepts the gzipped .rwg we write, or plain JSON someone exported by hand */
export async function readGardenFile(file: Blob): Promise<Garden> {
  const buf = new Uint8Array(await file.arrayBuffer())
  let json: string
  try {
    json = strFromU8(gunzipSync(buf))
  } catch {
    json = strFromU8(buf)
  }
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    throw new Error('That file is not a Rootwire garden.')
  }
  const parsed = Garden.safeParse(raw)
  if (!parsed.success) throw new Error('That garden file is from a different version and can’t be opened.')
  return parsed.data
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.rel = 'noopener'
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
