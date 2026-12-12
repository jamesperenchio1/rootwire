'use client'
import { MagnifyingGlassIcon } from '@phosphor-icons/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { plants } from '@/catalog'
import { smartParts } from '@/catalog/smart'
import { things } from '@/catalog/things'
import { commitPlacing } from '@/lib/input/actions'
import { useUi } from '@/lib/input/ui'
import { type Placing, useGarden } from '@/lib/store'

interface Hit {
  key: string
  name: string
  sub: string
  placing: NonNullable<Placing>
}

const ALL: Hit[] = [
  ...plants.filter((p) => !p.regulated).map((p) => ({ key: `p:${p.id}`, name: p.common, sub: `Plant · ${p.scientific}`, placing: { kind: 'plant', id: p.id } as const })),
  ...things.map((t) => ({ key: `t:${t.id}`, name: t.name, sub: `${t.group === 'beds' ? 'Bed or pot' : t.group === 'hydro' ? 'Hydro' : t.group === 'water' ? 'Water' : 'Build'} · ${t.hint}`, placing: { kind: 'thing', id: t.id } as const })),
  ...smartParts.filter((p) => !p.helper).map((p) => ({ key: `s:${p.id}`, name: p.name, sub: `Smart part · ${p.hint}`, placing: { kind: 'smart', id: p.id } as const })),
]

const score = (h: Hit, q: string) => {
  const n = h.name.toLowerCase()
  if (n === q) return 0
  if (n.startsWith(q)) return 1
  if (n.split(/\s+/).some((w) => w.startsWith(q))) return 2
  if (n.includes(q)) return 3
  if (h.sub.toLowerCase().includes(q)) return 4
  return 9
}

/** Ctrl+K: type what you want and start placing it (or drop it right where you right-clicked) */
export function QuickSearch() {
  const quick = useUi((s) => s.quick)
  const setQuick = useUi((s) => s.setQuick)
  const place = useGarden((s) => s.place)
  const [q, setQ] = useState('')
  const [hot, setHot] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (quick) {
      setQ('')
      setHot(0)
      setTimeout(() => input.current?.focus(), 20)
    }
  }, [quick])
  const hits = useMemo(() => {
    const s = q.trim().toLowerCase()
    if (!s) return ALL.slice(0, 40)
    return ALL.map((h) => ({ h, s: score(h, s) }))
      .filter((x) => x.s < 9)
      .sort((a, b) => a.s - b.s || a.h.name.localeCompare(b.h.name))
      .slice(0, 40)
      .map((x) => x.h)
  }, [q])
  if (!quick) return null
  const pick = (h?: Hit) => {
    if (!h) return
    const at = quick.at
    setQuick(undefined)
    if (at && h.placing.kind !== 'smart') commitPlacing(h.placing, at.x, at.z)
    else {
      place(h.placing)
      if (typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches) useGarden.setState({ tab: undefined })
    }
  }
  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center bg-ink/30 p-3 pt-[12vh]" onPointerDown={(e) => e.target === e.currentTarget && setQuick(undefined)} data-testid="quick-search">
      <div role="dialog" aria-label="Search" className="flex max-h-[70dvh] w-full max-w-lg flex-col gap-2 rounded-3xl border-2 border-ink bg-paper p-3 shadow-[var(--shadow-tile)]">
        <div className="flex items-center gap-2 rounded-full border-2 border-ink bg-white px-3 py-2">
          <MagnifyingGlassIcon size={18} />
          <input
            ref={input}
            value={q}
            onChange={(e) => (setQ(e.target.value), setHot(0))}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') (e.preventDefault(), setHot((h) => Math.min(h + 1, hits.length - 1)))
              else if (e.key === 'ArrowUp') (e.preventDefault(), setHot((h) => Math.max(h - 1, 0)))
              else if (e.key === 'Enter') (e.preventDefault(), pick(hits[hot]))
            }}
            placeholder={quick.at ? 'Add here: tomato, water tank, pump…' : 'Search plants, beds, tanks, pumps, sensors…'}
            className="w-full bg-transparent outline-none"
          />
        </div>
        <ul className="min-h-0 overflow-y-auto" role="listbox">
          {hits.length === 0 && <li className="py-6 text-center text-sm opacity-60">Nothing called “{q}”. Try another word.</li>}
          {hits.map((h, i) => (
            <li key={h.key}>
              <button type="button" role="option" aria-selected={i === hot} onMouseEnter={() => setHot(i)} onClick={() => pick(h)} className={`flex min-h-10 w-full flex-col rounded-xl px-3 py-1.5 text-left ${i === hot ? 'bg-sprout/60' : ''}`}>
                <span className="font-semibold">{h.name}</span>
                <span className="text-[11px] opacity-60">{h.sub}</span>
              </button>
            </li>
          ))}
        </ul>
        <p className="px-2 text-[11px] opacity-60">↑ ↓ to choose · Enter to {quick.at ? 'add it here' : 'start placing'} · Esc to close</p>
      </div>
    </div>
  )
}
