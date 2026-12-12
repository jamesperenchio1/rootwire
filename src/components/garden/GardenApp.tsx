'use client'
import { XIcon } from '@phosphor-icons/react'
import dynamic from 'next/dynamic'
import { useEffect, useState } from 'react'
import { getPlant } from '@/catalog'
import { getSmart } from '@/catalog/smart'
import { getThing } from '@/catalog/things'
import { sizeOf, worldPos } from '@/lib/layout'
import { portWorld, spotWorld, validSpots } from '@/lib/mount'
import { pointAt } from '@/lib/pipes'
import { useUi } from '@/lib/input/ui'
import { useGarden } from '@/lib/store'
import { templateGarden } from '@/lib/templates'
import { useClimate } from '@/lib/useClimate'
import { Bench } from '../bench/Bench'
import { ContextMenu } from '../input/ContextMenu'
import { useInputKeys } from '../input/Keys'
import { BoxOverlay, MultiBar } from '../input/Overlays'
import { QuickSearch } from '../input/QuickSearch'
import { ShortcutsSheet } from '../input/ShortcutsSheet'
import { PlayBar } from '../play/PlayBar'
import { Inspector } from './Inspector'
import { Onboarding } from './Onboarding'
import { ConnectBar, PipeInspector } from './PipeInspector'
import { PlantCard } from './PlantCard'
import { Sidebar } from './Sidebar'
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
  if (!toast || !show) return null
  return (
    <div className={`pointer-events-none fixed top-40 left-1/2 z-50 w-max max-w-[92vw] -translate-x-1/2 rounded-2xl border-2 border-ink px-4 py-2 text-center text-sm font-semibold shadow-[var(--shadow-tile)] md:top-auto md:bottom-6 ${toast.bad ? 'bg-bloom text-paper' : 'bg-sprout'}`}>
      {toast.text}
    </div>
  )
}

function PlacingBar() {
  const placing = useGarden((s) => s.placing)
  const place = useGarden((s) => s.place)
  if (!placing) return null
  const name = placing.kind === 'plant' ? getPlant(placing.id)?.common : placing.kind === 'smart' ? getSmart(placing.id)?.name : getThing(placing.id)?.name
  return (
    <div className="pointer-events-auto fixed top-20 left-1/2 z-30 flex w-max max-w-[94vw] -translate-x-1/2 items-center gap-2 rounded-3xl border-2 border-ink bg-ink py-1.5 pr-1.5 pl-4 text-sm font-semibold text-paper shadow-[var(--shadow-tile)]">
      <span>
        {placing.kind === 'smart' ? 'Tap a glowing spot for the' : `Tap the garden to ${placing.kind === 'plant' ? 'plant' : 'place'}`} <b className="text-sprout">{name}</b>
      </span>
      {placing.kind === 'thing' && <span className="hidden font-mono text-[11px] opacity-70 md:inline">R turns · Esc cancels</span>}
      <button type="button" onClick={() => place(undefined)} className="flex min-h-10 shrink-0 items-center gap-1 rounded-full bg-paper px-3 py-1 text-xs text-ink md:min-h-0">
        <XIcon size={12} weight="bold" /> Done
      </button>
    </div>
  )
}

if (typeof window !== 'undefined') Object.assign(window, { __garden: useGarden, __template: templateGarden, __lib: { worldPos, sizeOf, validSpots, spotWorld, portWorld, pointAt } })

export function GardenApp() {
  const { garden, loaded, load } = useGarden()
  const loadClimate = useClimate((s) => s.load)
  const info = useUi((s) => s.info)
  const setInfo = useUi((s) => s.setInfo)
  useInputKeys()
  useEffect(() => {
    void load()
  }, [load])
  useEffect(() => {
    if (garden?.place) loadClimate(garden.place.lat, garden.place.lon)
  }, [garden?.place, loadClimate])
  if (!loaded) return <div className="paper-grid flex h-dvh items-center justify-center font-mono text-sm opacity-60">Loading…</div>
  if (!garden) return <Onboarding />
  return (
    <main className="fixed inset-0 overflow-hidden bg-[#cfe3ee]">
      <div className="absolute inset-0">
        <GardenCanvas />
      </div>
      <Topbar />
      <Sidebar onInfo={setInfo} />
      <Inspector onInfo={setInfo} />
      <PlacingBar />
      <ConnectBar />
      <PipeInspector />
      <PlayBar />
      <BrainEditor />
      <Bench />
      <MultiBar />
      <BoxOverlay />
      <ContextMenu />
      <QuickSearch />
      <ShortcutsSheet />
      <Toast />
      <ThumbFactory />
      {info && <PlantCard id={info} onClose={() => setInfo(undefined)} />}
    </main>
  )
}
