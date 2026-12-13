'use client'
import { ArrowRightIcon, CrosshairIcon, MagnifyingGlassIcon, MapPinIcon } from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import { Logo } from '@/components/logo'
import { locate, searchPlaces } from '@/lib/geo'
import { useWikiTitle } from '@/lib/photos'
import { styles } from '@/catalog/design'
import { listProjects } from '@/lib/projects'
import { blankLot, starterProperty } from '@/lib/property/starter'
import { templateGarden } from '@/lib/templates'
import { ProjectList } from '@/components/studio/Projects'
import type { Units } from '@/model/property'
import { useGarden } from '@/lib/store'
import { type GardenKind, KIND_INFO, newGarden, type Place } from '@/model/garden'

const KIND_PIC: Record<GardenKind, string> = {
  balcony: 'Container garden',
  backyard: 'Kitchen garden',
  indoor: 'Grow box',
  greenhouse: 'Greenhouse',
  farm: 'Hydroponics',
  property: 'Landscape architecture',
}

function KindPic({ kind }: { kind: GardenKind }) {
  const info = useWikiTitle(KIND_PIC[kind])
  return <div className="aspect-[4/3] bg-loam/20 bg-cover bg-center" style={{ backgroundImage: info?.thumb ? `url(${info.thumb})` : undefined }} />
}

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

export function Onboarding() {
  const set = useGarden((s) => s.set)
  const [place, setPlace] = useState<Place | undefined>()
  const [finding, setFinding] = useState(true)
  const [searching, setSearching] = useState(false)
  const [kind, setKind] = useState<GardenKind>('backyard')
  const [size, setSize] = useState(KIND_INFO.backyard.size)
  // a brand-new visitor should land in a garden they can press Play on, not an empty plot
  const [example, setExample] = useState(true)
  const asked = useRef(false)
  // a whole property starts from the furnished starter house or an empty lot, in a style and units of your choice
  const [start, setStart] = useState<'starter' | 'blank'>('starter')
  const [style, setStyle] = useState('contemporary')
  const [units, setUnits] = useState<Units>('metric')
  const [hasProjects, setHasProjects] = useState(false)
  useEffect(() => {
    void listProjects().then((l) => setHasProjects(l.length > 0))
  }, [])
  const isProperty = kind === 'property'
  const create = () => {
    if (isProperty) return set(start === 'starter' ? starterProperty({ place, units, style }).garden : blankLot({ w: size.w, d: size.d, place, units, style }))
    set(example ? { ...templateGarden(kind, place), size: { w: Math.max(size.w, KIND_INFO[kind].size.w), d: Math.max(size.d, KIND_INFO[kind].size.d) } } : { ...newGarden(kind, size, place), name: `My ${KIND_INFO[kind].label.toLowerCase()}` })
  }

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

  const pickKind = (k: GardenKind) => {
    setKind(k)
    setSize(KIND_INFO[k].size)
  }
  const info = KIND_INFO[kind]
  const ratio = info.size.d / info.size.w
  const area = size.w * size.d

  return (
    <main className="paper-grid min-h-dvh overflow-y-auto">
      <div className="mx-auto flex max-w-3xl flex-col gap-8 px-5 py-8">
        <header className="flex items-center gap-3">
          <Logo />
          <span className="font-display text-2xl font-extrabold tracking-tight">Rootwire</span>
        </header>

        {hasProjects && (
          <section className="flex flex-col gap-3">
            <h2 className="font-display text-3xl font-extrabold">Your projects</h2>
            <ProjectList />
            <p className="text-sm opacity-70">Or start something new:</p>
          </section>
        )}

        <section className="flex flex-col gap-3">
          <h2 className="font-display text-3xl font-extrabold">1. {isProperty ? 'The property is here' : 'Your garden is here'}</h2>
          <div className="flex flex-wrap items-center gap-3 rounded-[var(--radius-tile)] border-2 border-ink bg-white p-4 shadow-[var(--shadow-tile)]">
            <MapPinIcon size={28} weight="duotone" className="text-bloom" />
            <div className="min-w-0 flex-1">
              <div className="font-display text-xl font-bold">{finding ? 'Finding you…' : (place?.name ?? 'Where are you?')}</div>
              <div className="font-mono text-xs opacity-60">
                {place ? `${place.lat.toFixed(3)}, ${place.lon.toFixed(3)} · used for weather, frost dates and sunlight` : 'Search for your town, or let your browser tell us'}
              </div>
            </div>
            <button type="button" onClick={find} className="flex items-center gap-1 rounded-full border-2 border-ink px-3 py-1 text-sm font-semibold hover:bg-sprout/40">
              <CrosshairIcon size={16} /> Use my location
            </button>
            <button type="button" onClick={() => setSearching((s) => !s)} className="rounded-full border-2 border-ink px-3 py-1 text-sm font-semibold hover:bg-sprout/40">
              Change
            </button>
            {searching && (
              <div className="w-full">
                <PlaceSearch autoFocus onPick={(p) => (setPlace(p), setSearching(false))} />
              </div>
            )}
          </div>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="font-display text-3xl font-extrabold">2. What are you designing?</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {(Object.keys(KIND_INFO) as GardenKind[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => pickKind(k)}
                className={`overflow-hidden rounded-[var(--radius-tile)] border-2 border-ink bg-white text-left shadow-[var(--shadow-tile)] transition-transform hover:-translate-y-0.5 ${kind === k ? 'ring-4 ring-leaf' : ''}`}
              >
                <KindPic kind={k} />
                <div className="p-2">
                  <div className="font-display text-lg font-bold">{KIND_INFO[k].label}</div>
                  <div className="text-xs opacity-70">{KIND_INFO[k].hint}</div>
                </div>
              </button>
            ))}
          </div>
        </section>

        {isProperty && (
          <section className="flex flex-col gap-3" data-testid="property-start">
            <h2 className="font-display text-3xl font-extrabold">3. Start from</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  ['starter', 'A furnished family house', 'Eleven rooms, a pool, terraces and planting on a 30 × 40 m lot. Change anything.'],
                  ['blank', 'An empty lot', 'Set the lot size, then draw the house room by room.'],
                ] as const
              ).map(([k, title, hint]) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={start === k}
                  onClick={() => setStart(k)}
                  className={`rounded-[var(--radius-tile)] border-2 border-ink bg-white p-4 text-left shadow-[var(--shadow-tile)] ${start === k ? 'ring-4 ring-leaf' : ''}`}
                >
                  <div className="font-display text-lg font-bold">{title}</div>
                  <div className="text-xs opacity-70">{hint}</div>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-3">
              <label className="flex min-w-56 flex-1 flex-col gap-1">
                <span className="text-sm font-semibold">Style</span>
                <select value={style} onChange={(e) => setStyle(e.target.value)} className="rounded-lg border-2 border-ink bg-white px-2 py-2">
                  {styles.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} — {s.blurb}
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex flex-col gap-1">
                <span className="text-sm font-semibold">Units</span>
                <div className="flex overflow-hidden rounded-full border-2 border-ink">
                  {(['metric', 'imperial'] as const).map((u) => (
                    <button key={u} type="button" aria-pressed={units === u} onClick={() => setUnits(u)} className={`min-h-10 px-4 text-sm font-semibold capitalize ${units === u ? 'bg-ink text-paper' : 'bg-white'}`}>
                      {u === 'metric' ? 'Metres' : 'Feet & inches'}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
        )}

        {!(isProperty && start === 'starter') && (
        <section className="flex flex-col gap-3">
          <h2 className="font-display text-3xl font-extrabold">{isProperty ? '4. How big is the lot?' : '3. How big is it?'}</h2>
          <div className="flex flex-col items-center gap-4 rounded-[var(--radius-tile)] border-2 border-ink bg-white p-5 shadow-[var(--shadow-tile)] sm:flex-row">
            <div className="flex h-40 w-full items-center justify-center sm:w-56">
              <div
                className="relative border-2 border-dashed border-ink bg-leaf/25"
                style={{ width: `${Math.min(100, (size.w / info.max) * 100 + 25)}%`, aspectRatio: `${size.w} / ${size.d}`, maxHeight: '100%' }}
              >
                <span className="absolute -top-5 left-1/2 -translate-x-1/2 font-mono text-xs">{size.w} m</span>
                <span className="absolute top-1/2 -right-10 -translate-y-1/2 font-mono text-xs">{size.d} m</span>
              </div>
            </div>
            <div className="flex w-full flex-1 flex-col gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-sm font-semibold">Width {size.w} m</span>
                <input
                  type="range"
                  min={1}
                  max={info.max}
                  step={info.max > 50 ? 1 : 0.5}
                  value={size.w}
                  onChange={(e) => {
                    const w = Number(e.target.value)
                    setSize({ w, d: Math.max(1, Math.round(w * ratio * 2) / 2) })
                  }}
                  className="accent-leaf"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-sm font-semibold">Depth {size.d} m</span>
                <input type="range" min={1} max={info.max} step={info.max > 50 ? 1 : 0.5} value={size.d} onChange={(e) => setSize({ ...size, d: Number(e.target.value) })} className="accent-leaf" />
              </label>
              <div className="font-mono text-xs opacity-60">
                {area.toFixed(area < 10 ? 1 : 0)} m² · you can change this later
              </div>
            </div>
          </div>
        </section>

        )}

        {!isProperty && (
        <label className="flex items-center gap-2 self-center text-sm font-semibold">
          <input type="checkbox" checked={example} onChange={(e) => setExample(e.target.checked)} className="h-4 w-4 accent-leaf" />
          Start with an example {KIND_INFO[kind].label.toLowerCase()} I can change
        </label>
        )}
        <button
          type="button"
          onClick={create}
          className="flex items-center justify-center gap-3 rounded-full border-2 border-ink bg-ink px-5 py-4 font-display text-lg font-bold text-paper shadow-[var(--shadow-tile)]"
        >
          {isProperty ? 'Open the property' : 'Open my garden'} <ArrowRightIcon size={20} weight="bold" />
        </button>
      </div>
    </main>
  )
}
