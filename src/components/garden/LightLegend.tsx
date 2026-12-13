'use client'
import { SunIcon } from '@phosphor-icons/react'
import { useMemo } from 'react'
import { canopyHeight, lampsOf, lightStats, ppfdAt } from '@/lib/lightmap'
import { useLightMap } from '@/lib/lightmapUi'
import { usePlay } from '@/lib/play'
import { usePointer, useGarden } from '@/lib/store'

/** the key to the light map, the number under the pointer, and how even the light is over the plot */
export function LightLegend() {
  const on = useLightMap((s) => s.on)
  const g = useGarden((s) => s.garden)
  const ptr = usePointer()
  const snap = usePlay((s) => s.snap)
  const lamps = useMemo(() => (g ? lampsOf(g, snap ? (id) => snap.items[id]?.duty : undefined) : []), [g, snap])
  const y = useMemo(() => (g ? canopyHeight(g) : 0.3), [g])
  const stats = useMemo(() => {
    if (!g || !lamps.length) return undefined
    // the patch under and around the lamps: the plot if it is small, otherwise the box the lamps cover plus a metre
    const xs = lamps.map((l) => l.x)
    const zs = lamps.map((l) => l.z)
    const rect = { x0: Math.min(...xs) - 0.8, x1: Math.max(...xs) + 0.8, z0: Math.min(...zs) - 0.8, z1: Math.max(...zs) + 0.8 }
    return lightStats(lamps, y, rect)
  }, [g, lamps, y])
  if (!on || !g) return null
  const here = ptr.on ? ppfdAt(lamps, ptr.x, y, ptr.z) : undefined
  return (
    <div className="pointer-events-none fixed bottom-20 left-1/2 z-30 w-[min(92vw,26rem)] -translate-x-1/2 rounded-2xl border-2 border-ink bg-paper p-2.5 shadow-[var(--shadow-tile)]" data-testid="light-legend">
      <div className="flex items-center justify-between gap-2 text-xs font-bold">
        <span className="flex items-center gap-1">
          <SunIcon size={14} weight="fill" /> Light at the canopy ({(y * 100).toFixed(0)} cm)
        </span>
        {here !== undefined && <span className="font-mono tabular-nums">{Math.round(here)} µmol/m²/s here</span>}
      </div>
      <div className="mt-1.5 h-3 rounded-full border border-ink" style={{ background: 'linear-gradient(90deg,#2a1c6b 0%,#2e6ed9 11%,#2eb86b 28%,#eed44a 50%,#f08a29 75%,#e53b3b 100%)' }} />
      <div className="mt-0.5 flex justify-between font-mono text-[10px] opacity-70">
        <span>0</span>
        <span>250</span>
        <span>500</span>
        <span>900</span>
        <span>1300+</span>
      </div>
      <p className="mt-1 text-[11px] leading-snug opacity-80">
        {!lamps.length
          ? 'No grow lights on yet. Add a light bar from Electronics and the map shows where its light lands.'
          : stats && stats.deadShare > 0.05
            ? `${Math.round(stats.deadShare * 100)}% of the lit area is under 150: dead spots, hatched. Move the lights closer together or lower, or add one.`
            : `Even: the dimmest spot gets ${Math.round((stats?.evenness ?? 0) * 100)}% of the brightest, mean ${Math.round(stats?.mean ?? 0)}.`}
      </p>
    </div>
  )
}
