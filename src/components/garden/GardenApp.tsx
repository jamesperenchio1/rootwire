'use client'
import { PlanView } from '@/components/plan/PlanView'
import { PickInspector } from '@/components/studio/StudioInspector'
import { StudioSidebar } from '@/components/studio/StudioSidebar'
import { HouseViewBar } from '@/components/studio/HouseViewBar'
import { useHouseView } from '@/lib/property/view'
import { ArrowLeftIcon, CrosshairIcon, EyeIcon, PersonSimpleWalkIcon, XIcon } from '@phosphor-icons/react'
import dynamic from 'next/dynamic'
import { useEffect, useRef, useState } from 'react'
import { getPlant } from '@/catalog'
import { getSmart } from '@/catalog/smart'
import { getThing } from '@/catalog/things'
import { sizeOf, worldPos } from '@/lib/layout'
import { isFreePlaced, portWorld, spotWorld, validSpots } from '@/lib/mount'
import { usePlay } from '@/lib/play'
import { addFitting, connectPipe, pointAt } from '@/lib/pipes'
import { setFittingLph, setFittingOpen } from '@/lib/fittings'
import { addWire } from '@/lib/wiring/apply'
import { useUi } from '@/lib/input/ui'
import { commitPlacing } from '@/lib/input/actions'
import { type Tab, useGarden } from '@/lib/store'
import { templateGarden } from '@/lib/templates'
import { startLiving } from '@/lib/living'
import { useClimate } from '@/lib/useClimate'
import { WalkPad } from './WalkPad'
import { labelFor, partsOf, readingsFor, useWalk } from '@/lib/walk'
import type { Item } from '@/model/garden'
import { Bench } from '../bench/Bench'
import { ProjectsSheet } from '../studio/Projects'
import { FlashPanel } from '../bench/FlashPanel'
import { ExportSheet } from '../export/ExportSheet'
import { ContextMenu } from '../input/ContextMenu'
import { useInputKeys } from '../input/Keys'
import { BoxOverlay, MultiBar } from '../input/Overlays'
import { QuickSearch } from '../input/QuickSearch'
import { ShortcutsSheet } from '../input/ShortcutsSheet'
import { PlayBar } from '../play/PlayBar'
import { Coach } from './Coach'
import { getBlueprint } from '@/lib/blueprint'
import { Inspector } from './Inspector'
import { Onboarding } from './Onboarding'
import { ConnectBar, PipeInspector } from './PipeInspector'
import { PlantCard } from './PlantCard'
import { Sidebar } from './Sidebar'
import { AutoSync } from './SyncPanel'
import { Topbar } from './Topbar'

const GardenCanvas = dynamic(() => import('@/components/scene/GardenCanvas'), {
  ssr: false,
  loading: () => <div className="flex h-full items-center justify-center font-mono text-sm opacity-60">Loading your garden…</div>,
})

const BrainEditor = dynamic(() => import('@/components/blocks/BrainEditor'), { ssr: false })
const ThumbFactory = dynamic(() => import('@/components/scene/ThumbFactory'), { ssr: false })

function Toast() {
  const toast = useGarden((s) => s.toast)
  const [show, setShow] = useState(false)
  useEffect(() => {
    if (!toast) return
    setShow(true)
    const t = setTimeout(() => setShow(false), 2600)
    return () => clearTimeout(t)
  }, [toast])
  // the live region stays mounted so a screen reader announces every new message
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed top-40 left-1/2 z-50 flex w-max max-w-[92vw] -translate-x-1/2 md:top-auto md:bottom-6">
      {toast && show && (
        <div className={`rounded-2xl border-2 border-ink px-4 py-2 text-center text-sm font-semibold shadow-[var(--shadow-tile)] ${toast.bad ? 'bg-bloom text-paper' : 'bg-sprout'}`}>{toast.text}</div>
      )}
    </div>
  )
}

function PlacingBar() {
  const placing = useGarden((s) => s.placing)
  const place = useGarden((s) => s.place)
  const garden = useGarden((s) => s.garden)
  if (!placing) return null
  const name = placing.kind === 'build' ? getBlueprint()?.name : placing.kind === 'plant' ? getPlant(placing.id)?.common : placing.kind === 'smart' ? getSmart(placing.id)?.name : getThing(placing.id)?.name
  const free = placing.kind === 'smart' && isFreePlaced(placing.id)
  // keyboard and trackpad users should not have to hunt for a legal spot with the pointer
  const middle = () => {
    if (!garden) return
    const s = useGarden.getState()
    const c = { x: garden.size.w / 2, z: garden.size.d / 2 }
    const pts: { x: number; z: number }[] = []
    for (let x = 0.25; x < garden.size.w; x += 0.5) for (let z = 0.25; z < garden.size.d; z += 0.5) pts.push({ x, z })
    pts.sort((a, b) => (a.x - c.x) ** 2 + (a.z - c.z) ** 2 - ((b.x - c.x) ** 2 + (b.z - c.z) ** 2))
    for (const p of pts) if (commitPlacing({ ...placing }, p.x, p.z, s.placeRot)) return
    s.say('No room left for that one — make space and try again.', true)
  }
  return (
    <div className="pointer-events-auto fixed top-[7.6rem] left-1/2 z-30 flex w-max max-w-[94vw] -translate-x-1/2 items-center gap-2 rounded-3xl border-2 border-ink bg-ink py-1.5 pr-1.5 pl-4 text-sm font-semibold text-paper shadow-[var(--shadow-tile)] md:top-20">
      <span>
        {free ? 'Tap any free ground for the' : placing.kind === 'smart' ? 'Tap a glowing spot for the' : `Tap the garden to ${placing.kind === 'plant' ? 'plant' : 'place'}`} <b className="text-sprout">{name}</b>
      </span>
      {(placing.kind === 'thing' || free) && <span className="hidden font-mono text-[11px] opacity-70 md:inline">R turns · Esc cancels</span>}
      {free || placing.kind !== 'smart' ? (
        <button type="button" onClick={middle} className="flex min-h-10 shrink-0 items-center gap-1 rounded-full bg-sprout px-3 py-1 text-xs font-bold text-ink md:min-h-0">
          Put it in the middle
        </button>
      ) : null}
      <button type="button" onClick={() => place(undefined)} className="flex min-h-10 shrink-0 items-center gap-1 rounded-full bg-paper px-3 py-1 text-xs text-ink md:min-h-0">
        <XIcon size={12} weight="bold" /> Done
      </button>
    </div>
  )
}

if (typeof window !== 'undefined')
  Object.assign(window, {
    __garden: useGarden,
    __template: templateGarden,
    // how the house is shown (exterior / dollhouse / cutaway, floor, hour of day)
    __houseView: useHouseView,
    // dev/test helpers (load-bearing for e2e): geometry, and the pipe/fitting edits the water tool makes
    __lib: { worldPos, sizeOf, validSpots, spotWorld, portWorld, pointAt, connectPipe, addFitting, setFittingOpen, setFittingLph, addWire },
  })

/** the tool palette is for planning, so it steps out of the way while you walk */
function SidebarWhileStanding({ onInfo }: { onInfo: (id: string) => void }) {
  const walking = useWalk((s) => s.on)
  const studio = useGarden((s) => !!s.garden?.property)
  if (walking) return null
  return studio ? <StudioSidebar onInfo={onInfo} /> : <Sidebar onInfo={onInfo} />
}

const TABS: Tab[] = ['plants', 'beds', 'hydro', 'water', 'structures', 'smart', 'today']

/**
 * The first-person overlay: a crosshair, the way out, and — when you look closely at something — a strip of its live
 * numbers. It reads the walk store and the snapshot directly, so walking never re-renders the garden around it.
 */
function WalkHud() {
  const on = useWalk((s) => s.on)
  const focus = useWalk((s) => s.focus)
  const angle = useWalk((s) => s.angle)
  const locked = useWalk((s) => s.locked)
  const hover = useWalk((s) => s.hover)
  const stick = useWalk((s) => s.stick)
  const garden = useGarden((s) => s.garden)
  // only the examined thing's numbers: this re-renders at the snapshot's rate, nothing else does
  const state = usePlay((s) => (focus ? s.snap?.items[focus] : undefined))
  if (!on && !focus) return null
  const looked = focus ? garden?.items.find((i) => i.id === focus) : undefined
  const aimed = on && !focus && hover ? garden?.items.find((i) => i.id === hover) : undefined
  const parts = looked && garden ? partsOf(garden, looked.id) : []
  const readings = looked ? readingsFor(looked, state).slice(0, 6) : []
  const fine = typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches
  return (
    <div className="pointer-events-none fixed inset-0 z-30" data-testid="walk-hud">
      {on && !focus && (
        <>
          <div className="absolute top-1/2 left-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-paper ring-2 ring-ink/70" />
          {aimed && (
            <div className="absolute top-[54%] left-1/2 -translate-x-1/2 rounded-full border-2 border-ink bg-paper/95 px-2.5 py-0.5 text-[11px] font-bold whitespace-nowrap">
              <span className="mr-1 rounded bg-ink px-1 text-paper">E</span> look closer at {labelFor(aimed)}
            </div>
          )}
          {fine && !locked && (
            <div className="absolute top-[60%] left-1/2 -translate-x-1/2 rounded-full border-2 border-ink/40 bg-paper/80 px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap">
              Click to look around
            </div>
          )}
        </>
      )}
      {on && !focus && <WalkPad />}
      {stick && (
        <>
          <div className="absolute rounded-full border-2 border-ink/35 bg-paper/10" style={{ left: stick.x - 56, top: stick.y - 56, width: 112, height: 112 }} />
          <div className="absolute h-12 w-12 rounded-full border-2 border-ink bg-paper/85" style={{ left: stick.x + stick.dx - 24, top: stick.y + stick.dy - 24 }} />
        </>
      )}
      <div className="absolute inset-x-0 bottom-[4.6rem] flex flex-col items-center gap-2 px-3 md:top-20 md:bottom-auto">
        {looked ? (
          <div className="pointer-events-auto max-w-[94vw] rounded-2xl border-2 border-ink bg-paper/95 px-3 py-2 shadow-[var(--shadow-tile)]" data-testid="look-caption">
            <div className="flex items-center gap-2">
              <EyeIcon size={16} weight="bold" />
              <b className="truncate text-sm">{labelFor(looked)}</b>
              <span className="font-mono text-[10px] uppercase opacity-60">inspecting</span>
            </div>
            {readings.length > 0 ? (
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[11px]">
                {readings.map((r) => (
                  <span key={r.label} className="tabular-nums">
                    <span className="opacity-60">{r.label}</span> <b>{r.value}</b>
                  </span>
                ))}
              </div>
            ) : (
              <div className="mt-0.5 text-[11px] opacity-60">Nothing is running yet — press play to see its numbers here.</div>
            )}
            <div className="mt-1.5 flex flex-wrap items-center gap-1" data-testid="look-angles">
              {(['angle', 'top', 'front', 'side'] as const).map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => useWalk.getState().setAngle(a)}
                  className={`rounded-full border-2 border-ink px-2.5 py-0.5 text-[11px] font-bold ${angle === a ? 'bg-sprout' : 'bg-white'}`}
                >
                  {a === 'angle' ? 'Angled' : a === 'top' ? 'From above' : a === 'front' ? 'Front' : 'Side'}
                </button>
              ))}
            </div>
            {parts.length > 0 && (
              <div className="mt-1.5 flex max-w-[34rem] flex-wrap items-center gap-1" data-testid="look-parts">
                <span className="text-[10px] font-semibold uppercase opacity-60">Inside</span>
                {parts.slice(0, 10).map((c) => (
                  <button key={c.id} type="button" onClick={() => useWalk.getState().focusOn(c.id)} className="rounded-full border-2 border-ink bg-white px-2 py-0.5 text-[11px] font-semibold">
                    {labelFor(c)}
                  </button>
                ))}
                {parts.length > 10 && <span className="text-[10px] opacity-60">+{parts.length - 10} more</span>}
              </div>
            )}
            {looked.parent && garden?.items.find((i) => i.id === looked.parent) && (
              <button type="button" onClick={() => useWalk.getState().focusOn(looked.parent)} className="mt-1.5 rounded-full border-2 border-ink bg-white px-2.5 py-0.5 text-[11px] font-semibold">
                Zoom out to {labelFor(garden.items.find((i) => i.id === looked.parent) as Item)}
              </button>
            )}
            <div className="mt-1.5 flex items-center gap-2">
              <button
                type="button"
                data-testid="look-back"
                onClick={() => useWalk.getState().focusOn(undefined)}
                className="flex min-h-10 items-center gap-1 rounded-full border-2 border-ink bg-white px-3 py-1 text-xs font-bold sm:min-h-0"
              >
                <ArrowLeftIcon size={14} weight="bold" /> Back
              </button>
              <span className="hidden text-[10px] opacity-60 sm:inline">Drag to turn around it · scroll to zoom in · Esc to leave</span>
            </div>
          </div>
        ) : (
          on && (
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              <div className="pointer-events-none hidden items-center gap-1.5 rounded-full border-2 border-ink bg-paper/95 px-3 py-1 text-[11px] font-semibold sm:flex">
                <CrosshairIcon size={14} /> WASD move · Shift run · Space/Ctrl up-down · E look closer · Esc leave
              </div>
              <button
                type="button"
                data-testid="leave-walk"
                onClick={() => useWalk.getState().leave()}
                className="pointer-events-auto flex min-h-10 items-center gap-1.5 rounded-full border-2 border-ink bg-paper px-3 py-1.5 text-xs font-bold shadow-[var(--shadow-tile)]"
              >
                <PersonSimpleWalkIcon size={15} weight="bold" /> Leave walk
              </button>
            </div>
          )
        )}
      </div>
    </div>
  )
}

export function GardenApp() {
  const { garden, loaded, load, view } = useGarden()
  const loadClimate = useClimate((s) => s.load)
  const info = useUi((s) => s.info)
  const setInfo = useUi((s) => s.setInfo)
  useInputKeys()
  useEffect(() => {
    void load()
  }, [load])
  useEffect(() => startLiving(), [])
  useEffect(() => {
    if (garden?.place) loadClimate(garden.place.lat, garden.place.lon)
  }, [garden?.place, loadClimate])
  // the landing page hands work over with ?tab=, ?view= and ?play=1
  const linked = useRef(false)
  useEffect(() => {
    if (linked.current || !garden) return
    linked.current = true
    const q = new URLSearchParams(window.location.search)
    const s = useGarden.getState()
    const tab = q.get('tab')
    if (tab && TABS.includes(tab as Tab)) s.openTab(tab as Tab)
    const view = q.get('view')
    if (view === '2d' || view === '3d') s.setView(view)
    if (q.get('play') === '1') void import('@/lib/play').then((m) => m.startSim())
  }, [garden])
  if (!loaded) return <div className="paper-grid flex h-dvh items-center justify-center font-mono text-sm opacity-60">Loading…</div>
  if (!garden) return <Onboarding />
  return (
    <main className="fixed inset-0 overflow-hidden bg-[#cfe3ee]">
      <div className="absolute inset-0">
        <GardenCanvas />
      </div>
      {garden.property && view === '2d' && <PlanView />}
      <Topbar />
      <HouseViewBar />
      <AutoSync />
      <SidebarWhileStanding onInfo={setInfo} />
      <Inspector onInfo={setInfo} />
      <PickInspector />
      <PlacingBar />
      <ConnectBar />
      <PipeInspector />
      <PlayBar />
      <Coach />
      <BrainEditor />
      <Bench />
      <ExportSheet />
      <FlashPanel />
      <MultiBar />
      <BoxOverlay />
      <ContextMenu />
      <QuickSearch />
      <ShortcutsSheet />
      <ProjectsSheet />
      <WalkHud />
      <Toast />
      <ThumbFactory />
      {info && <PlantCard id={info} onClose={() => setInfo(undefined)} />}
    </main>
  )
}
