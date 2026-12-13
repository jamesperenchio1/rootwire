'use client'
/**
 * The house view controls, shown over the 3D canvas for a property: exterior / dollhouse / cutaway, which floor is
 * on top, and the time of day for the sun (back to "now" with one click). Only view state, nothing saved.
 */
import { useGarden } from '@/lib/store'
import { HOUSE_VIEWS, useHouseView } from '@/lib/property/view'
import { useWalk } from '@/lib/walk'

const fmtHour = (h: number) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`

export function HouseViewBar() {
  const hasProperty = useGarden((s) => !!s.garden?.property)
  const view = useGarden((s) => s.view)
  const floors = useGarden((s) => s.garden?.property?.buildings[0]?.floors)
  const walking = useWalk((s) => s.on)
  const { house, level, hour, setHouse, setLevel, setHour } = useHouseView()
  if (!hasProperty || view !== '3d' || walking) return null
  const seg = (on: boolean) =>
    `flex min-h-10 items-center justify-center px-2.5 text-xs font-bold sm:min-h-0 sm:py-1 ${on ? 'bg-ink text-paper' : 'bg-white'}`
  const levels = [...(floors ?? [])].sort((a, b) => a.level - b.level)
  return (
    <div
      data-testid="house-view-bar"
      className="pointer-events-auto fixed top-16 right-3 z-20 flex max-w-[calc(100vw-1.5rem)] flex-wrap items-center justify-end gap-1.5 max-md:top-auto max-md:right-auto max-md:bottom-24 max-md:left-3"
    >
      <div role="group" aria-label="House view" className="flex overflow-hidden rounded-full border-2 border-ink">
        {HOUSE_VIEWS.map((v) => (
          <button key={v.id} type="button" data-testid={`house-${v.id}`} aria-pressed={house === v.id} title={v.hint} className={seg(house === v.id)} onClick={() => setHouse(v.id)}>
            {v.label}
          </button>
        ))}
      </div>
      {levels.length > 1 && (
        <div role="group" aria-label="Floors shown" className="flex overflow-hidden rounded-full border-2 border-ink">
          {levels.map((f) => {
            const on = level === undefined ? f.level === levels[levels.length - 1].level : level === f.level
            return (
              <button key={f.id} type="button" data-testid={`house-level-${f.level}`} aria-pressed={on} title={`Show up to ${f.name}`} className={seg(on)} onClick={() => setLevel(f.level === levels[levels.length - 1].level ? undefined : f.level)}>
                {f.name}
              </button>
            )
          })}
        </div>
      )}
      <label className="hidden items-center gap-2 rounded-full border-2 border-ink bg-white px-3 py-1 text-xs font-bold md:flex" title="Time of day: moves the sun, the shadows and the lights">
        <span className="w-10 font-mono tabular-nums">{hour === undefined ? 'Now' : fmtHour(hour)}</span>
        <input
          type="range"
          data-testid="house-hour"
          aria-label="Time of day"
          min={0}
          max={24}
          step={0.25}
          value={hour ?? 12}
          onChange={(e) => setHour(Number(e.target.value) % 24)}
          className="w-28 accent-[var(--color-leaf)]"
        />
        {hour !== undefined && (
          <button type="button" className="underline" onClick={() => setHour(undefined)}>
            Now
          </button>
        )}
      </label>
    </div>
  )
}
