'use client'
import {
  ArrowArcLeftIcon,
  ArrowArcRightIcon,
  CloudIcon,
  CloudFogIcon,
  CloudLightningIcon,
  CloudRainIcon,
  CloudSnowIcon,
  CloudSunIcon,
  DownloadSimpleIcon,
  DropIcon,
  GearSixIcon,
  KeyboardIcon,
  ListChecksIcon,
  MapPinIcon,
  PersonSimpleWalkIcon,
  SunIcon,
  UploadSimpleIcon,
  WindIcon,
} from '@phosphor-icons/react'
import Link from 'next/link'
import { GardenSwitcher } from './GardenSwitcher'
import { AgentButton } from './AgentPanel'
import { SystemCheck } from './SystemCheck'
import { useRef, useState } from 'react'
import { Logo } from '@/components/logo'
import { useQuality } from '@/lib/quality'
import { useExportUi } from '@/lib/exportUi'
import { downloadBlob, gardenFileBlob, gardenFileName, readGardenFile } from '@/lib/gardenFile'
import { titled } from '@/lib/input/keymap'
import { useUi } from '@/lib/input/ui'
import { CITIES } from '@/engine/cities'
import { WATERS } from '@/engine/hydro/products'
import { reloadSim, useLive, usePlay } from '@/lib/play'
import { useGarden } from '@/lib/store'
import { fmtLen, useUnits } from '@/lib/units'
import { UnitToggle } from './UnitToggle'
import { useTutorial } from '@/lib/tutorial'
import { useLightMap } from '@/lib/lightmapUi'
import { useWalk } from '@/lib/walk'
import { KIND_INFO } from '@/model/garden'
import { PlaceSearch } from './Onboarding'
import { SyncButton } from './SyncPanel'

/** the knobs of the simulated world: climate, how often things break, what comes out of the tap */
function SimSettings() {
  const cityId = usePlay((s) => s.cityId)
  const faultRate = usePlay((s) => s.faultRate)
  const tapWater = usePlay((s) => s.tapWater)
  const live = useLive()
  // the world reads these when it is built, so a running one is rebuilt (it carries on from the same moment)
  const apply = (fn: () => void) => {
    fn()
    if (live) setTimeout(reloadSim, 0)
  }
  const field = 'rounded-lg border-2 border-ink bg-white px-2 py-1'
  return (
    <div className="flex flex-col gap-2 rounded-xl border-2 border-ink bg-white/60 p-2" data-testid="sim-settings">
      <span className="font-semibold">Simulated world</span>
      <label className="flex flex-col gap-0.5">
        <span className="text-xs">Climate{cityId ? " (the typical weather there)" : ""}</span>
        <select value={cityId ?? ''} onChange={(e) =>
            apply(() => {
              // a city means its typical climate; no city means the live weather where the garden is
              usePlay.getState().setCity(e.target.value || undefined)
              usePlay.getState().setRealWeather(!e.target.value)
            })
          } className={field} aria-label="Climate">
          <option value="">Live weather where the garden is</option>
          {CITIES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}, {c.country}
            </option>
          ))}
        </select>
      </label>
      <div className="flex flex-col gap-0.5">
        <span className="text-xs">Things break by themselves</span>
        <div className="flex gap-1" role="group" aria-label="Failure rate">
          {([['Never', 0], ['Realistic', 1], ['Bad year', 3]] as const).map(([label, v]) => (
            <button key={label} type="button" aria-pressed={faultRate === v} onClick={() => apply(() => usePlay.getState().setFaultRate(v))} className={`flex-1 rounded-full border-2 border-ink px-2 py-0.5 text-[11px] font-semibold ${faultRate === v ? 'bg-leaf text-paper' : 'bg-white'}`}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <label className="flex flex-col gap-0.5">
        <span className="text-xs">Tap water</span>
        <select value={tapWater} onChange={(e) => apply(() => usePlay.getState().setTapWater(e.target.value))} className={field} aria-label="Tap water">
          {WATERS.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </select>
        <span className="text-[11px] leading-snug opacity-60">{WATERS.find((w) => w.id === tapWater)?.note}</span>
      </label>
    </div>
  )
}

function Settings() {
  useUnits((u) => u.system)
  const g = useGarden((s) => s.garden)
  const edit = useGarden((s) => s.edit)
  const set = useGarden((s) => s.set)
  const startOver = useGarden((s) => s.startOver)
  const say = useGarden((s) => s.say)
  const saveError = useGarden((s) => s.saveError)
  const graphics = useQuality()
  const fileRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [moving, setMoving] = useState(false)
  if (!g) return null
  const max = KIND_INFO[g.kind].max
  return (
    <div className="relative">
      <button type="button" aria-label="Garden settings" onClick={() => setOpen((o) => !o)} className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-ink bg-white sm:h-auto sm:w-auto sm:p-1.5">
        <GearSixIcon size={18} />
      </button>
      {open && (
        <div className="absolute top-11 right-0 z-40 flex w-72 flex-col gap-3 rounded-2xl border-2 border-ink bg-paper p-3 text-sm shadow-[var(--shadow-tile)]">
          <label className="flex flex-col gap-1">
            <span className="font-semibold">Name</span>
            <input value={g.name} onChange={(e) => edit((d) => void (d.name = e.target.value))} className="rounded-lg border-2 border-ink bg-white px-2 py-1" />
          </label>
          {(['w', 'd'] as const).map((k) => (
            <label key={k} className="flex flex-col">
              <span className="font-semibold">
                {k === 'w' ? 'Width' : 'Depth'} {fmtLen(g.size[k])}
              </span>
              <input type="range" min={1} max={max} step={max > 50 ? 1 : 0.5} value={g.size[k]} onChange={(e) => edit((d) => void (d.size[k] = Number(e.target.value)))} className="accent-leaf" />
            </label>
          ))}
          <div className="flex flex-col gap-1">
            <span className="font-semibold">Units</span>
            <UnitToggle />
          </div>
          <SimSettings />
          <button type="button" onClick={() => useTutorial.getState().start()} className="rounded-lg border-2 border-ink bg-white px-2 py-1 text-left font-semibold" data-testid="tutorial-start">
            Replay the quick tour
          </button>
          <div className="flex flex-col gap-1">
            <span className="font-semibold">Graphics</span>
            <div className="flex gap-1">
              {(['auto', 'low', 'balanced', 'high'] as const).map((t) => {
                const on = t === 'auto' ? graphics.auto : !graphics.auto && graphics.tier === t
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => (t === 'auto' ? graphics.useAuto() : graphics.setTier(t))}
                    aria-pressed={on}
                    className={`flex-1 rounded-full border-2 border-ink px-2 py-0.5 text-[11px] font-semibold capitalize ${on ? 'bg-leaf text-paper' : 'bg-white'}`}
                  >
                    {t}
                  </button>
                )
              })}
            </div>
            <span className="text-[11px] leading-snug opacity-60">
              {graphics.auto ? `Picked for this device (${graphics.tier}). It steps down on its own if the frame rate drops.` : 'Fixed. Higher is sharper and heavier on the battery.'}
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="font-semibold">Location</span>
            <span className="text-xs">{g.place?.name ?? 'Not set'}</span>
            {moving ? (
              <PlaceSearch autoFocus onPick={(p) => (edit((d) => void (d.place = p)), setMoving(false))} />
            ) : (
              <button type="button" onClick={() => setMoving(true)} className="self-start rounded-full border-2 border-ink px-2.5 py-0.5 text-xs font-semibold">
                Change location
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setOpen(false)
              useUi.getState().setHelp(true)
            }}
            className="flex items-center justify-center gap-1.5 rounded-full border-2 border-ink bg-white px-3 py-1 text-xs font-semibold"
          >
            <KeyboardIcon size={14} /> Keyboard shortcuts <kbd className="font-mono opacity-60">?</kbd>
          </button>
          {saveError && <p className="rounded-lg border-2 border-bloom bg-bloom/10 p-2 text-[11px] leading-snug font-semibold">{saveError}</p>}
          <div className="flex flex-col gap-1 border-t-2 border-ink/15 pt-2">
            <span className="font-semibold">Your garden file</span>
            <button type="button" onClick={() => downloadBlob(gardenFileBlob(g), gardenFileName(g))} className="flex items-center justify-center gap-1.5 rounded-full border-2 border-ink bg-white px-3 py-1 text-xs font-semibold">
              <DownloadSimpleIcon size={14} /> Save a copy
            </button>
            <button type="button" onClick={() => fileRef.current?.click()} className="flex items-center justify-center gap-1.5 rounded-full border-2 border-ink bg-white px-3 py-1 text-xs font-semibold">
              <UploadSimpleIcon size={14} /> Open a garden file
            </button>
            <input
              ref={fileRef}
              type="file"
              accept={`.rwg,application/gzip,application/json`}
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (!f) return
                try {
                  const next = await readGardenFile(f)
                  if (!confirm(`Open “${next.name}”? It replaces the garden on screen.`)) return
                  set(next)
                  say(`Opened ${next.name}`)
                } catch (err) {
                  say(err instanceof Error ? err.message : 'Could not open that file.', true)
                }
              }}
            />
          </div>
          <button
            type="button"
            onClick={() => {
              if (confirm('Start a new garden? This one will be cleared. Save a copy first if you want to keep it.')) {
                setOpen(false)
                startOver()
              }
            }}
            className="rounded-full border-2 border-ink bg-bloom/20 px-3 py-1 text-xs font-semibold"
          >
            Start a new garden
          </button>
        </div>
      )}
    </div>
  )
}



export function Topbar() {
  const g = useGarden((s) => s.garden)
  const { view, setView, undo, redo, past, future } = useGarden()
  const walking = useWalk((s) => s.on)
  const lightMap = useLightMap((s) => s.on)
  const toggleLightMap = useLightMap((s) => s.toggle)
  if (!g) return null
  const seg = (on: boolean) => `flex min-h-10 min-w-10 items-center justify-center px-2.5 text-xs font-bold sm:min-h-0 sm:min-w-0 sm:py-1 ${on ? 'bg-ink text-paper' : 'bg-white'}`
  // walking puts the tools away: nothing is selected, nothing is being placed, nothing is being wired
  const walk = () => {
    if (useWalk.getState().on) return useWalk.getState().leave()
    const s = useGarden.getState()
    s.select(undefined)
    s.selectPipe(undefined)
    s.place(undefined)
    s.connect(undefined)
    useWalk.getState().enter()
  }
  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-30 flex items-start justify-between gap-2 p-3">
      <div className="pointer-events-auto flex min-w-0 items-center gap-2 rounded-full border-2 border-ink bg-paper py-1 pr-3 pl-1 shadow-[var(--shadow-tile)]">
        <Link href="/" aria-label="Home">
          <Logo />
        </Link>
        <div className="min-w-0">
          <div className="truncate font-display text-base leading-tight font-extrabold">{g.name}</div>
          <div className="flex items-center gap-0.5 truncate text-[11px] opacity-70">
            <MapPinIcon size={11} weight="fill" className="text-bloom" />
            {g.place?.name ?? 'Location not set'}
          </div>
        </div>
      </div>
      <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-1.5">
        <div className="flex overflow-hidden rounded-full border-2 border-ink">
          <button type="button" title={titled('Switch view', 'toggleView')} className={seg(view === '3d')} onClick={() => setView('3d')}>
            3D
          </button>
          <button type="button" title={titled('Switch view', 'toggleView')} className={seg(view === '2d')} onClick={() => setView('2d')}>
            2D
          </button>
        </div>
        {view === '3d' && (
          <button
            type="button"
            data-testid="walk"
            aria-pressed={walking}
            aria-label="First person"
            title="First person at eye level: WASD to move, E to inspect a part up close, Esc to leave"
            onClick={walk}
            className={`flex min-h-10 items-center gap-1.5 rounded-full border-2 border-ink px-2.5 text-xs font-bold sm:min-h-0 sm:px-3 sm:py-1 ${walking ? 'bg-leaf text-paper' : 'bg-white'}`}
          >
            <PersonSimpleWalkIcon size={16} weight={walking ? 'bold' : 'regular'} />
            <span className="hidden sm:inline">First person</span>
          </button>
        )}
        <button
          type="button"
          data-testid="open-export"
          aria-label="Shopping list, pin table and wiring diagram"
          title="Shopping list, pin table and wiring diagram — printable, and the sketch to download"
          onClick={() => useExportUi.getState().show()}
          className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-ink bg-white sm:h-auto sm:w-auto sm:p-1.5"
        >
          <ListChecksIcon size={18} />
        </button>
        <button
          type="button"
          data-testid="light-map"
          aria-pressed={lightMap}
          aria-label="Light map"
          title="Light map: where the grow lights land, and the dead spots"
          onClick={toggleLightMap}
          className={`flex h-10 w-10 items-center justify-center rounded-full border-2 border-ink sm:h-auto sm:w-auto sm:p-1.5 ${lightMap ? 'bg-sun' : 'bg-white'}`}
        >
          <SunIcon size={18} weight={lightMap ? 'fill' : 'regular'} />
        </button>
        <GardenSwitcher />
        <AgentButton />
        <SystemCheck />
        <button type="button" aria-label="Undo" title={titled('Undo', 'undo')} disabled={!past.length} onClick={undo} className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-ink bg-white disabled:opacity-40 sm:h-auto sm:w-auto sm:p-1.5">
          <ArrowArcLeftIcon size={18} />
        </button>
        <button type="button" aria-label="Redo" title={titled('Redo', 'redo')} disabled={!future.length} onClick={redo} className="hidden rounded-full border-2 border-ink bg-white p-1.5 disabled:opacity-40 sm:block">
          <ArrowArcRightIcon size={18} />
        </button>
        <SyncButton />
        <Settings />
      </div>
    </header>
  )
}
