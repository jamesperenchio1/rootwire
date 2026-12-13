'use client'
import {
  CalendarCheckIcon,
  CircuitryIcon,
  CubeIcon,
  DropIcon,
  FlowerTulipIcon,
  HouseLineIcon,
  InfoIcon,
  MagnifyingGlassIcon,
  PlantIcon,
  PlusIcon,
  PuzzlePieceIcon,
  XIcon,
} from '@phosphor-icons/react'
import { useEffect, useMemo, useState } from 'react'
import { type Plant, plants } from '@/catalog'
import { getSmart, SMART_GROUPS, type SmartGroup, smartParts } from '@/catalog/smart'
import { getThing, type ThingGroup, things } from '@/catalog/things'
import { PriceTag } from '@/components/game/PriceTag'
import { lockReason } from '@/game/shop'
import { daysToHarvest } from '@/lib/grow'
import { useWiki } from '@/lib/photos'
import { SHORTCUTS, titled } from '@/lib/input/keymap'
import { type Tab, useGarden } from '@/lib/store'
import { useThumbs } from '@/lib/thumbs'
import { HydroBuildCard } from './HydroPanel'
import { QuickStartCard } from './QuickStartCard'
import { TentBuildCard } from './TentPanel'
import { Today } from './Today'

/** on phones the sheet covers the garden, so picking something folds it away to let you tap the garden */
const onPhone = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches
function usePick() {
  const place = useGarden((s) => s.place)
  return (p: Parameters<typeof place>[0]) => {
    const why = p && lockReason(p)
    if (why) return useGarden.getState().say(why, true)
    place(p)
    if (p && onPhone()) useGarden.setState({ tab: undefined })
  }
}

const TABS: { id: Tab; label: string; Icon: typeof PlantIcon }[] = [
  { id: 'plants', label: 'Plants', Icon: PlantIcon },
  { id: 'beds', label: 'Beds & pots', Icon: FlowerTulipIcon },
  { id: 'hydro', label: 'Hydro', Icon: CubeIcon },
  { id: 'water', label: 'Water', Icon: DropIcon },
  { id: 'structures', label: 'Build', Icon: HouseLineIcon },
  { id: 'smart', label: 'Smart parts', Icon: CircuitryIcon },
  { id: 'today', label: 'Today', Icon: CalendarCheckIcon },
]

const TAB_HINT: Record<Tab, string> = { plants: 'tabPlants', beds: 'tabBeds', hydro: 'tabHydro', water: 'tabWater', structures: 'tabBuild', smart: 'tabSmart', today: 'tabToday' }

const FILTERS: { id: string; label: string; test: (p: Plant) => boolean }[] = [
  { id: 'all', label: 'All', test: () => true },
  { id: 'veg', label: 'Veg', test: (p) => ['leafy', 'fruiting-veg', 'root', 'brassica', 'legume', 'allium', 'cucurbit', 'grain'].includes(p.category) },
  { id: 'herb', label: 'Herbs', test: (p) => p.category === 'herb' },
  { id: 'fruit', label: 'Fruit', test: (p) => ['berry', 'vine-fruit', 'tree-fruit', 'tropical'].includes(p.category) },
  { id: 'tree', label: 'Trees', test: (p) => p.category === 'tree' || p.category === 'tree-fruit' },
  { id: 'flower', label: 'Flowers', test: (p) => p.category === 'flower' },
  { id: 'indoor', label: 'Indoor', test: (p) => ['houseplant', 'microgreen', 'fungus'].includes(p.category) },
]

export function PlantPhoto({ plant, className = '' }: { plant: Plant; className?: string }) {
  const info = useWiki(plant)
  const [bad, setBad] = useState<string>()
  return (
    <div className={`relative overflow-hidden bg-[color-mix(in_srgb,var(--color-leaf)_14%,white)] ${className}`}>
      {info?.thumb && bad !== info.thumb ? (
        // biome-ignore lint/performance/noImgElement: remote CC images
        <img src={info.thumb} alt={plant.common} className="h-full w-full object-cover" loading="lazy" onError={() => setBad(info.thumb)} />
      ) : (
        <div className="flex h-full w-full items-center justify-center" style={{ color: plant.color }}>
          <PlantIcon size={36} weight="duotone" />
        </div>
      )}
    </div>
  )
}

function PlantsPanel({ onInfo }: { onInfo: (id: string) => void }) {
  const [q, setQ] = useState('')
  const [f, setF] = useState('all')
  const placing = useGarden((s) => s.placing)
  const place = usePick()
  const list = useMemo(() => {
    const t = FILTERS.find((x) => x.id === f) ?? FILTERS[0]
    const s = q.trim().toLowerCase()
    return plants.filter((p) => !p.regulated && t.test(p) && (!s || p.common.toLowerCase().includes(s) || p.scientific.toLowerCase().includes(s)))
  }, [q, f])
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex shrink-0 items-center gap-2 rounded-xl border-2 border-ink bg-white px-3 py-2">
        <MagnifyingGlassIcon size={18} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search plants" className="w-full bg-transparent outline-none" />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {FILTERS.map((x) => (
          <button key={x.id} type="button" onClick={() => setF(x.id)} className={`rounded-full border-2 border-ink px-2.5 py-0.5 text-xs font-semibold ${f === x.id ? 'bg-ink text-paper' : 'bg-white'}`}>
            {x.label}
          </button>
        ))}
      </div>
      <div className="grid auto-rows-max grid-cols-2 gap-2 overflow-y-auto pb-4">
        {list.map((p) => {
          const on = placing?.kind === 'plant' && placing.id === p.id
          return (
            <div key={p.id} className={`group relative overflow-hidden rounded-xl border-2 border-ink bg-white text-left ${on ? 'ring-4 ring-leaf' : ''}`}>
              <button type="button" className="block w-full text-left" onClick={() => place(on ? undefined : { kind: 'plant', id: p.id })}>
                <PlantPhoto plant={p} className="aspect-square" />
                <PriceTag kind="plant" id={p.id} />
                <div className="p-1.5">
                  <div className="line-clamp-2 min-h-[2.1em] text-sm leading-tight font-semibold">{p.common}</div>
                  <div className="font-mono text-[10px] opacity-60">
                    {p.category === 'tree' ? `${Math.round(p.heightCm / 100)} m tall` : `${daysToHarvest(p)} days · ${p.spacingCm} cm`}
                  </div>
                </div>
              </button>
              <button type="button" aria-label={`About ${p.common}`} onClick={() => onInfo(p.id)} className="absolute top-1 right-1 flex h-10 w-10 items-center justify-center rounded-full md:top-1.5 md:right-1.5 md:h-auto md:w-auto md:border-2 md:border-ink md:bg-white/90 md:p-0.5">
                <span className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-ink bg-white/90 md:h-auto md:w-auto md:border-0 md:bg-transparent"><InfoIcon size={14} weight="bold" /></span>
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** shown while a picture renders, and kept if it never does: a coloured tile with the name's initials, never a blank or broken box */
function PicFallback({ name, color }: { name?: string; color?: string }) {
  const [late, setLate] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setLate(true), 4000)
    return () => clearTimeout(t)
  }, [])
  const letters = (name ?? '?').split(/[\s-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('')
  return (
    <div
      data-testid="pic-fallback"
      className={`flex h-2/3 w-2/3 items-center justify-center rounded-xl border-2 border-ink/30 text-sm font-black text-ink/70 ${late ? '' : 'animate-pulse'}`}
      style={{ background: color ?? '#d9d2c0' }}
    >
      {letters}
    </div>
  )
}

export function ThingPic({ id, className = '' }: { id: string; className?: string }) {
  const t = getThing(id)
  const url = useThumbs((s) => s.urls[id])
  const want = useThumbs((s) => s.want)
  useEffect(() => want(id), [id, want])
  return (
    <div className={`flex items-center justify-center overflow-hidden bg-[color-mix(in_srgb,var(--color-loam)_8%,white)] ${className}`}>
      {url ? (
        // biome-ignore lint/performance/noImgElement: rendered in the browser
        <img src={url} alt={t?.name} className="h-full w-full object-contain" />
      ) : (
        <PicFallback name={t?.name} color={t?.looks[0]?.swatch} />
      )}
    </div>
  )
}

function ThingsPanel({ group }: { group: ThingGroup }) {
  const placing = useGarden((s) => s.placing)
  const place = usePick()
  const connecting = useGarden((s) => !!s.connecting)
  const connect = useGarden((s) => s.connect)
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      {group === 'beds' && <QuickStartCard />}
      {group === 'hydro' && <HydroBuildCard />}
      {group === 'structures' && <TentBuildCard />}
      <div className="grid auto-rows-max grid-cols-2 gap-2 overflow-y-auto pb-4">
        {group === 'water' && (
          <button
            type="button"
            onClick={() => {
              connect(connecting ? undefined : {})
              if (!connecting && onPhone()) useGarden.setState({ tab: undefined })
            }}
            className={`col-span-2 flex items-center justify-center gap-2 rounded-xl border-2 border-ink px-3 py-2.5 text-left font-semibold shadow-[var(--shadow-tile)] ${connecting ? 'bg-ink text-paper' : 'bg-sky-200'}`}
          >
            <DropIcon size={22} weight="fill" />
            <span className="leading-tight">
              {connecting ? 'Connecting. Tap here to stop' : 'Connect water'}
              <span className="block text-[11px] font-normal opacity-70">Pick a tap, tank or pump, then a bed. Pipes lay themselves.</span>
            </span>
          </button>
        )}
        {things
          .filter((t) => t.group === group)
          .map((t) => {
            const on = placing?.kind === 'thing' && placing.id === t.id
            return (
              <button key={t.id} type="button" onClick={() => place(on ? undefined : { kind: 'thing', id: t.id })} className={`relative overflow-hidden rounded-xl border-2 border-ink bg-white text-left ${on ? 'ring-4 ring-leaf' : ''}`}>
                <ThingPic id={t.id} className="aspect-square" />
                <PriceTag kind="thing" id={t.id} />
                <div className="p-1.5">
                  <div className="truncate text-sm font-semibold">{t.name}</div>
                  <div className="font-mono text-[10px] opacity-60">{t.hint}</div>
                </div>
              </button>
            )
          })}
      </div>
    </div>
  )
}

/** the browser-rendered picture of a smart part (boards, sensors, pumps...) */
export function SmartPic({ id, className = '' }: { id: string; className?: string }) {
  const p = getSmart(id)
  const url = useThumbs((s) => s.urls[id])
  const want = useThumbs((s) => s.want)
  useEffect(() => want(id), [id, want])
  return (
    <div className={`flex items-center justify-center overflow-hidden bg-[color-mix(in_srgb,var(--color-loam)_8%,white)] ${className}`}>
      {url ? (
        // biome-ignore lint/performance/noImgElement: rendered in the browser
        <img src={url} alt={p?.name} className="h-full w-full object-contain" />
      ) : (
        <PicFallback name={p?.name} color={p?.color} />
      )}
    </div>
  )
}

function SmartPanel() {
  const [group, setGroup] = useState<SmartGroup>('boards')
  const placing = useGarden((s) => s.placing)
  const place = usePick()
  const board = useGarden((s) => s.garden?.items.find((i) => !!getSmart(i.thing)?.isBoard)?.id)
  const openBrain = useGarden((s) => s.openBrain)
  const boxOn = placing?.kind === 'smart' && placing.id === 'enclosure'
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {board && (
        <button type="button" data-testid="sidebar-brain" onClick={() => { openBrain(board); if (onPhone()) useGarden.setState({ tab: undefined }) }} className="flex items-center justify-center gap-1.5 rounded-full border-2 border-ink bg-sun px-3 py-1.5 text-sm font-bold shadow-[var(--shadow-tile)]">
          <PuzzlePieceIcon size={16} weight="bold" /> Make it smart (puzzle blocks)
        </button>
      )}
      {/* a box is not tied to a spot: it goes wherever there is room, holding any board */}
      <button
        type="button"
        data-testid="place-box"
        onClick={() => {
          place(boxOn ? undefined : { kind: 'smart', id: 'enclosure' })
          if (!boxOn && onPhone()) useGarden.setState({ tab: undefined })
        }}
        className={`flex items-center gap-2 rounded-2xl border-2 border-ink p-1.5 text-left shadow-[var(--shadow-tile)] ${boxOn ? 'bg-ink text-paper' : 'bg-sprout/60'}`}
      >
        <SmartPic id="enclosure" className="h-11 w-11 shrink-0 overflow-hidden rounded-lg border-2 border-ink" />
        <span className="min-w-0 flex-1 leading-tight">
          <span className="font-display block text-sm font-extrabold">Weatherproof box</span>
          <span className="block text-[11px] opacity-70">Put it anywhere free. Any board fits inside.</span>
        </span>
        <PlusIcon size={16} weight="bold" className="shrink-0" />
      </button>
      <div className="flex flex-wrap gap-1.5">
        {SMART_GROUPS.map((x) => (
          <button key={x.id} type="button" onClick={() => setGroup(x.id)} className={`rounded-full border-2 border-ink px-2.5 py-0.5 text-xs font-semibold ${group === x.id ? 'bg-ink text-paper' : 'bg-white'}`}>
            {x.name}
          </button>
        ))}
      </div>
      <p className="text-xs opacity-70">Tap a part, then tap the garden. It knows where it goes and glows the spots.</p>
      <div className="grid auto-rows-max grid-cols-2 gap-2 overflow-y-auto pb-4">
        {smartParts
          .filter((p) => p.group === group && !p.helper)
          .map((p) => {
            const on = placing?.kind === 'smart' && placing.id === p.id
            return (
              <button key={p.id} type="button" onClick={() => place(on ? undefined : { kind: 'smart', id: p.id })} className={`relative overflow-hidden rounded-xl border-2 border-ink bg-white text-left ${on ? 'ring-4 ring-leaf' : ''}`}>
                <SmartPic id={p.id} className="aspect-square" />
                <PriceTag kind="smart" id={p.id} />
                <div className="p-1.5">
                  <div className="text-sm leading-tight font-semibold">{p.name}</div>
                  <div className="font-mono text-[10px] opacity-60">{p.hint}</div>
                </div>
              </button>
            )
          })}
      </div>
    </div>
  )
}

export function Sidebar({ onInfo }: { onInfo: (id: string) => void }) {
  const tab = useGarden((s) => s.tab)
  const openTab = useGarden((s) => s.openTab)
  const label = TABS.find((t) => t.id === tab)?.label
  return (
    <>
      {/* rail: left on desktop, bottom on phones */}
      <nav className="pointer-events-auto fixed bottom-0 left-0 z-30 flex w-full justify-around border-t-2 border-ink bg-paper px-1 py-1 md:top-20 md:bottom-auto md:left-3 md:w-auto md:flex-col md:gap-1 md:rounded-2xl md:border-2 md:p-1.5 md:shadow-[var(--shadow-tile)]">
        {TABS.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => openTab(id)}
            title={titled(label, TAB_HINT[id])}
            aria-keyshortcuts={SHORTCUTS.find((x) => x.id === TAB_HINT[id])?.keys[0]}
            className={`relative flex flex-col items-center gap-0.5 rounded-xl px-2 py-1.5 text-[10px] font-semibold md:w-16 ${tab === id ? 'bg-ink text-paper' : 'hover:bg-sprout/40'}`}
          >
            <Icon size={22} weight={tab === id ? 'fill' : 'duotone'} />
            {label}
            <kbd className="absolute top-0.5 right-1 hidden font-mono text-[9px] opacity-40 md:block">{SHORTCUTS.find((x) => x.id === TAB_HINT[id])?.keys[0]}</kbd>
          </button>
        ))}
      </nav>
      {tab && (
        <aside className="pointer-events-auto fixed inset-x-0 bottom-[4.1rem] z-20 flex h-[55dvh] flex-col gap-3 rounded-t-2xl border-2 border-ink bg-paper p-3 shadow-[var(--shadow-tile)] md:top-20 md:bottom-4 md:left-24 md:h-auto md:w-80 md:rounded-2xl">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-extrabold">{label}</h2>
            <button type="button" aria-label="Close" onClick={() => openTab(undefined)} className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-ink hover:bg-sprout/40 md:h-7 md:w-7">
              <XIcon size={14} weight="bold" />
            </button>
          </div>
          <div className="min-h-0 flex-1">
            {tab === 'plants' && <PlantsPanel onInfo={onInfo} />}
            {(tab === 'beds' || tab === 'hydro' || tab === 'water' || tab === 'structures') && <ThingsPanel group={tab} />}
            {tab === 'smart' && <SmartPanel />}
            {tab === 'today' && <Today onInfo={onInfo} />}
          </div>
        </aside>
      )}
    </>
  )
}
