'use client'
import { XIcon } from '@phosphor-icons/react'
import dynamic from 'next/dynamic'
import { useEffect, useState } from 'react'
import { getPlant } from '@/catalog'
import { getSmart } from '@/catalog/smart'
import { getThing } from '@/catalog/things'
import { removeItem, sizeOf, worldPos } from '@/lib/layout'
import { portWorld, spotWorld, validSpots } from '@/lib/mount'
import { deletePipe, pointAt } from '@/lib/pipes'
import { useGarden } from '@/lib/store'
import { templateGarden } from '@/lib/templates'
import { useClimate } from '@/lib/useClimate'
import { Bench } from '../bench/Bench'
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
      <button type="button" onClick={() => place(undefined)} className="flex min-h-10 shrink-0 items-center gap-1 rounded-full bg-paper px-3 py-1 text-xs text-ink md:min-h-0">
        <XIcon size={12} weight="bold" /> Done
      </button>
    </div>
  )
}

function useKeys() {
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (el.closest('input, textarea, select')) return
      const s = useGarden.getState()
      if (s.brain) return // the brain editor has its own keys
      if (s.bench && !(( e.metaKey || e.ctrlKey) && 'zy'.includes(e.key.toLowerCase()))) return // the wiring bench has its own keys
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        e.shiftKey ? s.redo() : s.undo()
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        s.redo()
      } else if (e.key === 'Escape') {
        if (s.connecting) s.connect(undefined)
        else if (s.selectedPipe) s.selectPipe(undefined)
        else if (s.placing) s.place(undefined)
        else s.select(undefined)
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && s.selectedPipe) {
        const id = s.selectedPipe
        s.edit((d) => deletePipe(d, id))
        s.selectPipe(undefined)
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && s.selected) {
        const id = s.selected
        s.edit((d) => removeItem(d, id))
        s.select(undefined)
      } else if (e.key.toLowerCase() === 'r' && s.selected) {
        const id = s.selected
        s.edit((d) => {
          const it = d.items.find((i) => i.id === id)
          if (it) it.rot = Math.round(((it.rot + (e.shiftKey ? -Math.PI / 2 : Math.PI / 2)) % (Math.PI * 2)) * 1000) / 1000
        })
      }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])
}

if (typeof window !== 'undefined') Object.assign(window, { __garden: useGarden, __template: templateGarden, __lib: { worldPos, sizeOf, validSpots, spotWorld, portWorld, pointAt } })

export function GardenApp() {
  const { garden, loaded, load } = useGarden()
  const loadClimate = useClimate((s) => s.load)
  const [info, setInfo] = useState<string>()
  useKeys()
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
      <Toast />
      <ThumbFactory />
      {info && <PlantCard id={info} onClose={() => setInfo(undefined)} />}
    </main>
  )
}
