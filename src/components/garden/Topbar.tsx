'use client'
import {
  FolderSimpleIcon,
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
  SpeakerHighIcon,
  SpeakerSlashIcon,
  ListChecksIcon,
  MapPinIcon,
  PersonSimpleWalkIcon,
  SunIcon,
  UploadSimpleIcon,
  WindIcon,
} from '@phosphor-icons/react'
import Link from 'next/link'
import { AgentButton } from './AgentPanel'
import { SystemCheck } from './SystemCheck'
import { useRef, useState } from 'react'
import { Logo } from '@/components/logo'
import { useQuality } from '@/lib/quality'
import { useSound } from '@/lib/sound'
import { aqiWord, sky } from '@/lib/climate'
import { useExportUi } from '@/lib/exportUi'
import { downloadBlob, gardenFileBlob, gardenFileName, readGardenFile } from '@/lib/gardenFile'
import { titled } from '@/lib/input/keymap'
import { useUi } from '@/lib/input/ui'
import { useGarden } from '@/lib/store'
import { useClimate } from '@/lib/useClimate'
import { useWalk } from '@/lib/walk'
import { KIND_INFO } from '@/model/garden'
import { PlaceSearch } from './Onboarding'
import { SyncButton } from './SyncPanel'

const SKY = { sun: SunIcon, 'cloud-sun': CloudSunIcon, cloud: CloudIcon, fog: CloudFogIcon, rain: CloudRainIcon, snow: CloudSnowIcon, storm: CloudLightningIcon }
const TONE = { good: 'bg-leaf/25', ok: 'bg-sun/40', bad: 'bg-copper/40', awful: 'bg-bloom/40' }

function WeatherStrip() {
  const { wx, air, error } = useClimate()
  const hasPlace = useGarden((s) => !!s.garden?.place)
  const [open, setOpen] = useState(false)
  if (!wx)
    return (
      <span data-testid="weather-note" title="No live weather here, so the garden uses a typical mild day" className="hidden font-mono text-xs opacity-60 sm:inline">
        {!hasPlace || error ? 'Typical weather' : 'Loading weather…'}
      </span>
    )
  const s = sky(wx.now.code)
  const Icon = SKY[s.icon]
  const a = aqiWord(air?.usAqi)
  const rain = wx.days[0]
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex min-h-10 items-center gap-2 rounded-full border-2 border-ink bg-white px-2.5 py-1 text-sm font-semibold sm:min-h-0">
        <Icon size={18} weight="duotone" className="text-copper" />
        {Math.round(wx.now.tempC)}°
        <span className="hidden items-center gap-0.5 md:flex">
          <DropIcon size={14} className="text-water" />
          {Math.round(wx.now.rhPct)}%
        </span>
        <span className="hidden items-center gap-0.5 lg:flex">
          <CloudRainIcon size={14} className="text-water" />
          {rain ? `${rain.rainMm.toFixed(rain.rainMm < 10 ? 1 : 0)} mm` : '—'}
        </span>
        <span className="hidden items-center gap-0.5 lg:flex">
          <WindIcon size={14} />
          {Math.round(wx.now.windKmh)}
        </span>
        {air?.usAqi != null && <span className={`rounded-full px-1.5 text-xs ${TONE[a.tone]}`}>AQI {Math.round(air.usAqi)}</span>}
      </button>
      {open && (
        <div className="absolute top-11 right-0 z-40 w-80 rounded-2xl border-2 border-ink bg-paper p-3 text-sm shadow-[var(--shadow-tile)]">
          <div className="mb-2 grid grid-cols-3 gap-2">
            {[
              ['Now', `${Math.round(wx.now.tempC)}°C ${s.text.toLowerCase()}`],
              ['Humidity', `${Math.round(wx.now.rhPct)}%`],
              ['Wind', `${Math.round(wx.now.windKmh)} km/h`],
              ['UV', `${Math.round(wx.now.uv)} now · ${Math.round(rain?.uvMax ?? 0)} max`],
              ['Evaporation', `${(rain?.et0Mm ?? 0).toFixed(1)} mm today`],
              ['Air', air?.usAqi != null ? `${a.text}${air.pm25 != null ? ` · PM2.5 ${Math.round(air.pm25)}` : ''}` : '—'],
            ].map(([k, v]) => (
              <div key={k} className="rounded-lg border border-ink/30 bg-white p-1.5">
                <div className="text-[10px] font-semibold uppercase opacity-60">{k}</div>
                <div className="text-xs font-semibold">{v}</div>
              </div>
            ))}
          </div>
          {wx.now.soilMoisture != null && <div className="mb-2 text-xs">Soil moisture near you (model): {Math.round(wx.now.soilMoisture * 100)}%</div>}
          {air?.pollen && air.pollen.length > 0 && <div className="mb-2 text-xs">Pollen: {air.pollen.map((p) => `${p.name} ${Math.round(p.level)}`).join(', ')} grains/m³</div>}
          <div className="grid grid-cols-7 gap-1 text-center font-mono text-[10px]">
            {wx.days.map((d) => {
              const DI = SKY[sky(d.code).icon]
              return (
                <div key={d.date} className="rounded-lg border border-ink/20 bg-white py-1">
                  <div className="font-semibold">{new Date(`${d.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'narrow' })}</div>
                  <DI size={16} className="mx-auto" />
                  <div>{Math.round(d.tMax)}°</div>
                  <div className="opacity-60">{Math.round(d.tMin)}°</div>
                  <div className="text-water">{d.rainMm >= 0.5 ? `${Math.round(d.rainMm)}mm` : ''}</div>
                </div>
              )
            })}
          </div>
          <div className="mt-2 text-[10px] opacity-60">Weather and air quality by Open-Meteo.com (CC BY 4.0)</div>
        </div>
      )}
    </div>
  )
}

function Settings() {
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
                {k === 'w' ? 'Width' : 'Depth'} {g.size[k]} m
              </span>
              <input type="range" min={1} max={max} step={max > 50 ? 1 : 0.5} value={g.size[k]} onChange={(e) => edit((d) => void (d.size[k] = Number(e.target.value)))} className="accent-leaf" />
            </label>
          ))}
          <label className="flex flex-col gap-1">
            <span className="font-semibold">Garden soil</span>
            <select value={g.soil} onChange={(e) => edit((d) => void (d.soil = e.target.value as typeof d.soil))} className="rounded-lg border-2 border-ink bg-white px-2 py-1">
              <option value="sandy">Sandy (drains fast)</option>
              <option value="loam">Loam (crumbly, ideal)</option>
              <option value="clay">Clay (sticky, holds water)</option>
              <option value="potting-mix">Potting mix</option>
            </select>
          </label>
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
              setOpen(false)
              startOver()
            }}
            className="rounded-full border-2 border-ink bg-white px-3 py-1 text-xs font-semibold"
          >
            New project <span className="font-normal opacity-60">(this one stays in Projects)</span>
          </button>
        </div>
      )}
    </div>
  )
}

function SoundButton() {
  const on = useSound((s) => s.on)
  const set = useSound((s) => s.set)
  return (
    <button type="button" data-testid="sound-toggle" aria-label={on ? 'Mute sound' : 'Turn sound on'} aria-pressed={on} title={on ? 'Mute sound' : 'Turn sound on'} onClick={() => set(!on)} className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-ink bg-white sm:h-auto sm:w-auto sm:p-1.5">
      {on ? <SpeakerHighIcon size={18} /> : <SpeakerSlashIcon size={18} />}
    </button>
  )
}

export function Topbar() {
  const g = useGarden((s) => s.garden)
  const { view, setView, growth, setGrowth, undo, redo, past, future } = useGarden()
  const walking = useWalk((s) => s.on)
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
        <span className="hidden sm:block">
          <WeatherStrip />
        </span>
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
            aria-label="Walk the garden"
            title="Walk the garden at eye level — WASD to move, E to look closely, Esc to leave"
            onClick={walk}
            className={`flex min-h-10 items-center gap-1.5 rounded-full border-2 border-ink px-2.5 text-xs font-bold sm:min-h-0 sm:px-3 sm:py-1 ${walking ? 'bg-leaf text-paper' : 'bg-white'}`}
          >
            <PersonSimpleWalkIcon size={16} weight={walking ? 'bold' : 'regular'} />
            <span className="hidden sm:inline">Walk</span>
          </button>
        )}
        <div className="hidden overflow-hidden rounded-full border-2 border-ink sm:flex">
          <button type="button" className={seg(growth === 'now')} onClick={() => setGrowth('now')} title={titled('Plants as they are today', 'toggleGrowth')}>
            Now
          </button>
          <button type="button" className={seg(growth === 'grown')} onClick={() => setGrowth('grown')} title={titled('Plants fully grown', 'toggleGrowth')}>
            Grown
          </button>
        </div>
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
        <AgentButton />
        <SystemCheck />
        <button type="button" aria-label="Undo" title={titled('Undo', 'undo')} disabled={!past.length} onClick={undo} className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-ink bg-white disabled:opacity-40 sm:h-auto sm:w-auto sm:p-1.5">
          <ArrowArcLeftIcon size={18} />
        </button>
        <button type="button" aria-label="Redo" title={titled('Redo', 'redo')} disabled={!future.length} onClick={redo} className="hidden rounded-full border-2 border-ink bg-white p-1.5 disabled:opacity-40 sm:block">
          <ArrowArcRightIcon size={18} />
        </button>
        <button type="button" aria-label="Keyboard shortcuts" title={titled('Keyboard shortcuts', 'help')} onClick={() => useUi.getState().setHelp(true)} className="hidden rounded-full border-2 border-ink bg-white p-1.5 md:block">
          <KeyboardIcon size={18} />
        </button>
        <button
          type="button"
          data-testid="open-projects"
          aria-label="Projects"
          title="Your projects"
          onClick={() => useUi.getState().setProjects(true)}
          className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-ink bg-white sm:h-auto sm:w-auto sm:p-1.5"
        >
          <FolderSimpleIcon size={18} />
        </button>
        <SoundButton />
        <SyncButton />
        <Settings />
      </div>
    </header>
  )
}
