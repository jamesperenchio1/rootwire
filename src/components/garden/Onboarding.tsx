'use client'
import { ArrowRightIcon, CrosshairIcon, MagnifyingGlassIcon, MapPinIcon } from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import { Logo } from '@/components/logo'
import { locate, searchPlaces } from '@/lib/geo'
import { useBuilder } from '@/lib/builder'
import { useGarden } from '@/lib/store'
import { fmtLen, useUnits } from '@/lib/units'
import { UnitToggle } from './UnitToggle'
import { SPACE_STYLES, type SpaceStyle, spacePreset } from '@/lib/space'
import { newGarden, type Place } from '@/model/garden'

export function PlaceSearch({ onPick, autoFocus }: { onPick: (p: Place) => void; autoFocus?: boolean }) {
  const [q, setQ] = useState('')
  const [res, setRes] = useState<Place[]>([])
  useEffect(() => {
    const ac = new AbortController()
    const t = setTimeout(() => searchPlaces(q, ac.signal).then(setRes).catch(() => {}), 250)
    return () => {
      clearTimeout(t)
      ac.abort()
    }
  }, [q])
  return (
    <div className="relative">
      <div className="flex items-center gap-2 rounded-xl border-2 border-ink bg-white px-3 py-2">
        <MagnifyingGlassIcon size={18} />
        <input autoFocus={autoFocus} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a town or city" className="w-full bg-transparent outline-none" />
      </div>
      {res.length > 0 && (
        <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-xl border-2 border-ink bg-white shadow-[var(--shadow-tile)]">
          {res.map((p) => (
            <li key={`${p.lat},${p.lon}`}>
              <button type="button" className="w-full px-3 py-2 text-left hover:bg-sprout/40" onClick={() => (onPick(p), setQ(''), setRes([]))}>
                {p.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

const SPACES: { style: SpaceStyle; label: string; hint: string; max: number }[] = [
  { style: 'room', label: 'Room', hint: 'A spare room or garage with a door and window', max: 12 },
  { style: 'warehouse', label: 'Warehouse', hint: 'A big hall for dozens of systems', max: 60 },
  { style: 'greenhouse', label: 'Greenhouse', hint: 'Glass walls and roof, benches', max: 30 },
  { style: 'outdoor', label: 'Outdoor plot', hint: 'Open ground under the sky', max: 60 },
]

const SYSTEMS: { id: string; kind: 'hydro' | 'tent' | 'none'; method?: string; label: string; hint: string }[] = [
  { id: 'dwc', kind: 'hydro', method: 'dwc', label: 'Deep water culture', hint: 'Roots in aerated buckets' },
  { id: 'nft', kind: 'hydro', method: 'nft', label: 'NFT channels', hint: 'A thin film of feed in gutters' },
  { id: 'ebb', kind: 'hydro', method: 'ebb-flow', label: 'Ebb and flow', hint: 'Flood and drain table' },
  { id: 'drip', kind: 'hydro', method: 'drip', label: 'Drip', hint: 'Pots on a drip line' },
  { id: 'tower', kind: 'hydro', method: 'vertical-tower', label: 'Vertical tower', hint: 'Upright, small footprint' },
  { id: 'tent', kind: 'tent', label: 'Grow tent', hint: 'Lights, fans, sensors, wired' },
  { id: 'blank', kind: 'none', label: 'Empty room', hint: 'I will design it myself' },
]

export function Onboarding() {
  useUnits((u) => u.system)
  const set = useGarden((s) => s.set)
  const show = useBuilder((s) => s.show)
  const [place, setPlace] = useState<Place | undefined>()
  const [finding, setFinding] = useState(true)
  const [searching, setSearching] = useState(false)
  const [style, setStyle] = useState<SpaceStyle>('room')
  const [size, setSize] = useState(SPACE_STYLES.room.size)
  const [system, setSystem] = useState('dwc')
  const asked = useRef(false)

  const find = () => {
    setFinding(true)
    locate()
      .then((p) => p && setPlace(p))
      .finally(() => setFinding(false))
  }
  useEffect(() => {
    if (asked.current) return
    asked.current = true
    find()
  }, [])

  const pickStyle = (st: SpaceStyle) => {
    setStyle(st)
    setSize(SPACE_STYLES[st].size)
  }
  const info = { max: (SPACES.find((x) => x.style === style) ?? SPACES[0]!).max }
  const sys = SYSTEMS.find((x) => x.id === system) ?? (SYSTEMS[0] as (typeof SYSTEMS)[number])
  const tile = (on: boolean) => `rounded-[var(--radius-tile)] border-2 border-ink bg-white p-3 text-left shadow-[var(--shadow-tile)] transition-transform hover:-translate-y-0.5 ${on ? 'ring-4 ring-leaf' : ''}`

  const start = () => {
    const sp = spacePreset(style, size)
    set({ ...newGarden(sp.kind, size, place), space: sp.space, name: sys.kind === 'none' ? 'My hydroponics' : `My ${sys.label.toLowerCase()}` })
    // the template opens as an editable preview; nothing is in the room until you place it
    if (sys.kind !== 'none') show(sys.kind, sys.method)
  }

  return (
    <main className="paper-grid min-h-dvh overflow-y-auto">
      <div className="mx-auto flex max-w-3xl flex-col gap-7 px-5 py-8">
        <header className="flex items-center gap-3">
          <Logo />
          <span className="font-display text-2xl font-extrabold tracking-tight">Rootwire</span>
          <span className="text-sm opacity-60">hydroponics simulator</span>
          <div className="ml-auto w-72 max-sm:hidden">
            <UnitToggle />
          </div>
        </header>

        <section className="flex flex-col gap-3">
          <h2 className="font-display text-2xl font-extrabold">What do you want to build first?</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" role="radiogroup" aria-label="First system">
            {SYSTEMS.map((x) => (
              <button key={x.id} type="button" role="radio" aria-checked={system === x.id} data-testid={`start-system-${x.id}`} onClick={() => setSystem(x.id)} className={tile(system === x.id)}>
                <div className="font-display text-base font-bold leading-tight">{x.label}</div>
                <div className="mt-0.5 text-xs opacity-70">{x.hint}</div>
              </button>
            ))}
          </div>
          <p className="text-xs opacity-60">You tune it in a live 3D preview first and drop it in the room when you are happy. Everything stays editable after.</p>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="font-display text-2xl font-extrabold">Where does it go?</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" role="radiogroup" aria-label="Space">
            {SPACES.map((x) => (
              <button key={x.style} type="button" role="radio" aria-checked={style === x.style} data-testid={`start-space-${x.style}`} onClick={() => pickStyle(x.style)} className={tile(style === x.style)}>
                <div className="font-display text-base font-bold">{x.label}</div>
                <div className="text-xs opacity-70">{x.hint}</div>
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-3 rounded-[var(--radius-tile)] border-2 border-ink bg-white p-4 shadow-[var(--shadow-tile)] sm:flex-row sm:gap-6">
            <label className="flex flex-1 flex-col gap-1">
              <span className="text-sm font-semibold">Width {fmtLen(size.w)}</span>
              <input type="range" min={1} max={info.max} step={info.max > 50 ? 1 : 0.5} value={size.w} onChange={(e) => setSize({ ...size, w: Number(e.target.value) })} className="accent-leaf" />
            </label>
            <label className="flex flex-1 flex-col gap-1">
              <span className="text-sm font-semibold">Depth {fmtLen(size.d)}</span>
              <input type="range" min={1} max={info.max} step={info.max > 50 ? 1 : 0.5} value={size.d} onChange={(e) => setSize({ ...size, d: Number(e.target.value) })} className="accent-leaf" />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs opacity-70">
            <MapPinIcon size={14} weight="fill" className="text-bloom" />
            <span>
              Weather and daylight from {finding ? 'finding you…' : (place?.name ?? 'a default location')}
            </span>
            <button type="button" onClick={find} className="flex items-center gap-1 underline">
              <CrosshairIcon size={12} /> use my location
            </button>
            <button type="button" onClick={() => setSearching((v) => !v)} className="underline">
              change
            </button>
          </div>
          {searching && <PlaceSearch autoFocus onPick={(p) => (setPlace(p), setSearching(false))} />}
        </section>

        <button type="button" data-testid="start-go" onClick={start} className="flex items-center justify-center gap-3 rounded-full border-2 border-ink bg-ink px-5 py-4 font-display text-lg font-bold text-paper shadow-[var(--shadow-tile)]">
          {sys.kind === 'none' ? 'Open the empty room' : `Design my ${sys.label.toLowerCase()}`} <ArrowRightIcon size={20} weight="bold" />
        </button>
      </div>
    </main>
  )
}
