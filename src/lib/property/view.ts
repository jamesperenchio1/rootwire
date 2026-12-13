'use client'
/**
 * How the house is shown in 3D (not saved with the design): the whole thing with its roof, a dollhouse with the
 * roof lifted off, or a cutaway with the walls down at knee height so you can see into every room, as in a
 * building game. `level` limits the floors drawn (upper floors hidden while you work below), `hour` sets the
 * sun (undefined: the real time of day).
 */
import { create } from 'zustand'
import { dayOfYear, sunPosition } from '@/lib/sun'

export type HouseView = 'exterior' | 'dollhouse' | 'cutaway'

export const HOUSE_VIEWS: { id: HouseView; label: string; hint: string }[] = [
  { id: 'exterior', label: 'Exterior', hint: 'The whole house with its roof' },
  { id: 'dollhouse', label: 'Dollhouse', hint: 'Roof off, full-height walls' },
  { id: 'cutaway', label: 'Cutaway', hint: 'Walls down, see into every room' },
]

/** wall height in the cutaway, metres */
export const CUT_HEIGHT = 1.05

type ViewStore = {
  house: HouseView
  /** highest floor level drawn; undefined = all */
  level?: number
  /** hour of the day for the sun, 0..24; undefined = now */
  hour?: number
  setHouse: (v: HouseView) => void
  setLevel: (l: number | undefined) => void
  setHour: (h: number | undefined) => void
}

export const useHouseView = create<ViewStore>((set) => ({
  house: 'exterior',
  level: undefined,
  hour: undefined,
  setHouse: (house) => set({ house }),
  setLevel: (level) => set({ level }),
  setHour: (hour) => set({ hour }),
}))

/** what to build for a view: roof, wall cut, ceilings */
export function viewSpec(v: HouseView, walking: boolean): { roof: boolean; cut?: number; ceilings: boolean } {
  if (walking) return { roof: true, ceilings: true }
  if (v === 'cutaway') return { roof: false, cut: CUT_HEIGHT, ceilings: false }
  if (v === 'dollhouse') return { roof: false, ceilings: false }
  return { roof: true, ceilings: false }
}

/**
 * Where the sun is for this place: at `hour` when one is set (any time, night included), otherwise now, nudged to
 * mid-morning when it is dark so planning happens in daylight. Elevation and azimuth in degrees.
 */
export function sunFor(place: { lat?: number; lon?: number } | undefined, hour?: number, at = new Date()): { elevation: number; azimuth: number } {
  const lat = place?.lat ?? 40
  const doy = dayOfYear(at.toISOString().slice(0, 10))
  if (hour !== undefined) return sunPosition(lat, doy, hour)
  const solarHour = (at.getUTCHours() + at.getUTCMinutes() / 60 + (place?.lon ?? 0) / 15 + 24) % 24
  let pos = sunPosition(lat, doy, solarHour)
  if (pos.elevation < 15) pos = sunPosition(lat, doy, 10)
  if (pos.elevation < 15) pos = { elevation: 25, azimuth: lat >= 0 ? 160 : 20 }
  return pos
}

/** 1 in full daylight, 0 at night, smooth through dusk */
export const daylight = (elevation: number) => Math.min(1, Math.max(0, (elevation + 4) / 14))

/**
 * The floor being worked on: the one at the chosen level of the first building, or its top floor while every
 * floor is shown. Plan drawing and new furniture go here.
 */
export function activeFloor<F extends { level: number }>(floors: F[] | undefined, level: number | undefined): F | undefined {
  if (!floors?.length) return undefined
  const sorted = [...floors].sort((a, b) => a.level - b.level)
  if (level === undefined) return sorted[sorted.length - 1]
  return sorted.filter((f) => f.level <= level).pop() ?? sorted[0]
}
