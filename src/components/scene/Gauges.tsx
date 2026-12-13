'use client'
import { Html } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { memo, useMemo, useRef, useState } from 'react'
import type { Gauge } from '@/engine/types'
import { sizeOf, worldPos } from '@/lib/layout'
import { usePlay } from '@/lib/play'
import { QUALITY, useQuality } from '@/lib/quality'
import type { Garden, Item } from '@/model/garden'

const TONE = {
  ok: { bar: '#2FBF63', text: 'text-ink' },
  low: { bar: '#F2B33D', text: 'text-ink' },
  high: { bar: '#2F9BE8', text: 'text-ink' },
  bad: { bar: '#E8523F', text: 'text-bloom' },
} as const

const fmt = (v: number | string) => (typeof v === 'number' ? (Math.abs(v) >= 100 || Number.isInteger(v) ? String(Math.round(v)) : v.toFixed(1)) : v)

/** height of the top of an item above the ground, metres */
function topOf(g: Garden, it: Item): number {
  const p = it.parent ? g.items.find((i) => i.id === it.parent) : undefined
  const base = p ? topBase(g, p) : 0
  return base + (it.y ?? 0) + sizeOf(it).h
}
function topBase(g: Garden, it: Item): number {
  const p = it.parent ? g.items.find((i) => i.id === it.parent) : undefined
  return (p ? topBase(g, p) : 0) + (it.y ?? 0)
}

const Label = memo(function Label({ gauge }: { gauge: Gauge }) {
  const t = TONE[gauge.tone] ?? TONE.ok
  return (
    <div data-testid="gauge" data-item={gauge.item} data-tone={gauge.tone} className="pointer-events-none w-max -translate-y-full select-none">
      <div className="flex flex-col items-stretch gap-0.5 rounded-xl border-2 border-ink bg-paper/95 px-1.5 py-0.5 shadow-[var(--shadow-tile)]">
        <div className="max-w-36 truncate text-[9px] leading-none font-bold tracking-wide text-ink/70 uppercase">{gauge.label.replace(/ sensor/i, '')}</div>
        <div className={`text-center font-mono text-xs leading-none font-bold tabular-nums ${t.text}`}>
          {fmt(gauge.value)}
          {gauge.unit ? <span className="ml-0.5 text-[10px] font-semibold opacity-70">{gauge.unit}</span> : null}
        </div>
        {gauge.frac !== undefined && (
          <div className="h-1.5 overflow-hidden rounded-full border border-ink/60 bg-white">
            <div className="h-full rounded-full" style={{ width: `${Math.round(Math.max(0, Math.min(1, gauge.frac)) * 100)}%`, background: t.bar }} />
          </div>
        )}
      </div>
    </div>
  )
})

/** floating readings over sensors and tanks. Hidden when zoomed far out; on a phone only the nearest few show */
export function Gauges({ g }: { g: Garden }) {
  const gauges = usePlay((s) => s.snap?.gauges)
  const camera = useThree((s) => s.camera)
  const controls = useThree((s) => s.controls) as { target: { x: number; y: number; z: number } } | null
  const [shown, setShown] = useState<string>('*')
  const last = useRef(0)
  const span = Math.max(g.size.w, g.size.d)
  const spots = useMemo(() => {
    const m = new Map<string, [number, number, number]>()
    for (const gg of gauges ?? []) {
      if (m.has(gg.item)) continue
      const it = g.items.find((i) => i.id === gg.item)
      if (!it) continue
      const w = worldPos(g, it)
      // labels that would sit on top of each other are stacked upward
      let up = 0
      for (const p of m.values()) if (Math.hypot(p[0] - w.x, p[2] - w.z) < 0.45) up += 1
      m.set(gg.item, [w.x, topOf(g, it) + 0.06 + up * 0.3, w.z])
    }
    return m
    // positions only change with the garden or the set of gauges
    // biome-ignore lint/correctness/useExhaustiveDependencies: keyed by the gauge items
  }, [g, gauges?.map((x) => x.item).join(',')])
  useFrame(({ clock }) => {
    if (clock.elapsedTime - last.current < 0.3) return
    last.current = clock.elapsedTime
    const phone = typeof window !== 'undefined' && window.innerWidth < 768
    const tgt = controls?.target
    const far = tgt ? Math.hypot(camera.position.x - tgt.x, camera.position.y - tgt.y, camera.position.z - tgt.z) : 0
    let next = '*'
    if (far > span * 2.6 + 9) next = ''
    else {
      // the tier decides how many readings may float on screen at once
      const max = phone ? Math.min(5, QUALITY[useQuality.getState().tier].gauges) : QUALITY[useQuality.getState().tier].gauges
      const ranked = [...spots.entries()].map(([id, p]) => ({ id, d: Math.hypot(camera.position.x - p[0], camera.position.y - p[1], camera.position.z - p[2]) })).sort((a, b) => a.d - b.d)
      next = ranked.length > max ? ranked.slice(0, max).map((r) => r.id).sort().join(',') : '*'
    }
    setShown((p) => (p === next ? p : next))
  })
  if (!gauges || shown === '') return null
  const ok = shown === '*' ? null : new Set(shown.split(','))
  return (
    <group>
      {gauges.map((gg) => {
        const p = spots.get(gg.item)
        if (!p || (ok && !ok.has(gg.item))) return null
        return (
          <Html key={`${gg.item}:${gg.label}`} position={p} center zIndexRange={[6, 0]} style={{ pointerEvents: 'none' }}>
            <Label gauge={gg} />
          </Html>
        )
      })}
    </group>
  )
}
