'use client'
import { useStudio } from '@/lib/studio'
import { ArrowCounterClockwiseIcon, ArrowsClockwiseIcon, CloudRainIcon, DropIcon, LightningIcon, MoonIcon, PauseIcon, PlayIcon, ShieldCheckIcon, SunIcon, ThermometerHotIcon, UserIcon, XIcon } from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import { SIM_SPEEDS, useSim } from '@/lib/sim'
import { useCycle } from '@/lib/living'
import { loadedGarden, reloadSim, sameWorld, resetSim, startSim, stopSim, useLive, usePlay } from '@/lib/play'
import { fmtGrams } from '@/lib/schedule'
import { useGarden } from '@/lib/store'
import { EventFeed } from './EventFeed'

const SHORT: Record<number, string> = { 1: 'Live', 60: '1 min', 3600: '1 hour', 21600: '6 hrs', 86400: '1 day' }
const FULL: Record<number, string> = { 1: 'Real time', 60: '1 min/s', 3600: '1 h/s', 21600: '6 h/s', 86400: '1 day/s' }

function dateLabel(date: string) {
  const d = new Date(`${date}T12:00:00Z`)
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
}

function WeatherChip() {
  const w = usePlay((s) => s.snap?.weather)
  if (!w) return null
  const raining = w.rainMmH > 0.05
  const Icon = raining ? CloudRainIcon : w.isDay ? SunIcon : MoonIcon
  return (
    <div data-testid="play-weather" className="flex items-center gap-1 rounded-full border-2 border-ink bg-white px-2 py-0.5 text-xs font-bold whitespace-nowrap" title={`${Math.round(w.rhPct)}% humidity, wind ${Math.round(w.windKmh)} km/h${raining ? `, raining ${w.rainMmH.toFixed(1)} mm/h` : ''}`}>
      <Icon size={15} weight="fill" className={raining ? 'text-water' : w.isDay ? 'text-copper' : 'text-ink/70'} />
      {Math.round(w.tempC)}°
      {raining && <span className="font-mono text-[10px] text-water">{w.rainMmH.toFixed(1)} mm/h</span>}
    </div>
  )
}

function WhatIf() {
  const [open, setOpen] = useState(false)
  const gardener = usePlay((s) => s.gardener)
  const cycleOn = useCycle((s) => s.on)
  const garden = useGarden((s) => s.garden)
  const poke = useSim((s) => s.poke)
  const say = useGarden((s) => s.say)
  const tanks = garden?.items.filter((i) => i.thing === 'tank' || i.thing === 'rain-barrel' || i.thing === 'dwc-bucket') ?? []
  const row = 'flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-sm font-semibold hover:bg-sprout/40'
  const go = (fn: () => void, msg: string) => {
    fn()
    say(msg)
    setOpen(false)
  }
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="What if" className="flex min-h-10 min-w-10 items-center justify-center gap-1 rounded-full border-2 border-ink bg-white px-2.5 py-1 text-xs font-bold sm:min-h-0">
        <LightningIcon size={14} weight="fill" className="text-copper" />
        <span className="hidden sm:inline">What if…</span>
      </button>
      {open && (
        <div className="absolute right-0 top-12 z-40 w-64 md:top-auto md:bottom-12 rounded-2xl border-2 border-ink bg-paper p-1.5 shadow-[var(--shadow-tile)]">
          <button type="button" className={row} onClick={() => go(() => poke('@weather', { rainMmH: 8, cloud: 1, hours: 2 }), 'Heavy rain for the next 2 hours')}>
            <CloudRainIcon size={18} className="text-water" /> Make it rain
          </button>
          <button type="button" className={row} onClick={() => go(() => poke('@weather', { tempC: 38, rhPct: 25, cloud: 0, rainMmH: 0, hours: 48 }), 'Heatwave for two days')}>
            <ThermometerHotIcon size={18} className="text-bloom" /> Heatwave for 2 days
          </button>
          {garden?.items.some((i) => i.plantId) && (
            <button type="button" className={row} onClick={() => go(() => poke('@cover', { cover: true, hours: 12 }), 'Fleece on: the plants are about 3 °C warmer for 12 hours')}>
              <ShieldCheckIcon size={18} className="text-leaf" /> Cover plants (fleece)
            </button>
          )}
          {tanks.length > 0 && (
            <button type="button" className={row} onClick={() => go(() => tanks.forEach((t) => poke(t.id, { fill: 1 })), 'Tanks refilled')}>
              <DropIcon size={18} className="text-water" /> Refill the tank{tanks.length > 1 ? 's' : ''}
            </button>
          )}
          <button
            type="button"
            className={row}
            onClick={() =>
              go(() => {
                usePlay.getState().setGardener(!gardener)
                poke('@options', { gardener: !gardener })
              }, gardener ? 'The virtual gardener is off. Plants rely on your setup.' : 'The virtual gardener is back.')
            }
          >
            <UserIcon size={18} /> Virtual gardener: <b>{gardener ? 'on' : 'off'}</b>
          </button>
          <button type="button" className={row} onClick={() => useCycle.getState().set(!cycleOn)}>
            <ArrowsClockwiseIcon size={18} className="text-leaf" /> Re-sow ripe crops: <b>{cycleOn ? 'on' : 'off'}</b>
          </button>
          <p className="px-2.5 pt-1 pb-1.5 text-[11px] leading-snug opacity-70">The gardener waters by hand when plants get very dry. Turn it off to see if your own setup keeps them alive.</p>
        </div>
      )}
    </div>
  )
}

/** a glance at which pipes carry water and which are dry: the same grey/blue the 3D view uses */
function WaterLegend() {
  const pipes = useGarden((s) => s.garden?.pipes)
  const flows = usePlay((s) => s.snap?.flows)
  if (!pipes?.length || !flows) return null
  let dry = 0
  for (const p of pipes) if ((flows[p.id] ?? 0) <= 0.005) dry++
  const flowing = pipes.length - dry
  return (
    <div
      className="flex items-center gap-2 rounded-full border-2 border-ink bg-white px-2 py-0.5 text-[11px] font-bold whitespace-nowrap"
      data-testid="water-legend"
      title="Pipes turn grey when no water is moving through them in the last step"
    >
      <span className="flex items-center gap-1">
        <span className="h-2.5 w-3 rounded-sm border border-ink/40 bg-water" />
        {flowing} flowing
      </span>
      <span className="flex items-center gap-1">
        <span className="h-2.5 w-3 rounded-sm border border-ink/40 bg-[#8f8a80]" />
        {dry} dry
      </span>
    </div>
  )
}

const fmtL = (l: number) => (l < 10 ? l.toFixed(1) : Math.round(l).toLocaleString())
const fmtWh = (wh: number) => (wh < 1000 ? `${Math.round(wh)} Wh` : `${(wh / 1000).toFixed(2)} kWh`)

/** everything the run has used so far — the numbers the engine already computes and nothing showed */
function Totals() {
  const t = usePlay((s) => s.snap?.totals)
  const day = usePlay((s) => s.snap?.day)
  const picked = useGarden((s) => s.garden?.harvested)
  const [open, setOpen] = useState(false)
  if (!t) return null
  const pickedG = Math.round((picked ?? []).reduce((a, h) => a + h.g, 0))
  const rows: [string, string][] = [
    ['From the tap', `${fmtL(t.mainsL)} L`],
    ['From rain', `${fmtL(t.rainL)} L`],
    ['Pumped around', `${fmtL(t.pumpedL)} L`],
    ['Runoff', `${fmtL(t.runoffL)} L`],
    ['Electricity', fmtWh(t.energyWh)],
    ['Crop ready now', fmtGrams(t.cropG)],
    ['Picked so far', fmtGrams(pickedG)],
  ]
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="Water and power used"
        title="Water and power used this run"
        data-testid="play-totals"
        className="flex min-h-10 min-w-[4.5rem] items-center justify-center gap-1 rounded-full border-2 border-ink bg-white px-2.5 py-1 text-xs font-bold tabular-nums sm:min-h-0"
      >
        <DropIcon size={14} weight="fill" className="text-water" />
        <span className="font-mono">{fmtL(t.mainsL + t.rainL)} L</span>
      </button>
      {open && (
        <div className="absolute top-12 right-0 z-40 w-56 rounded-2xl border-2 border-ink bg-paper p-2 shadow-[var(--shadow-tile)] md:top-auto md:bottom-12">
          <div className="px-1 pb-1 text-[10px] font-bold tracking-wide uppercase opacity-60">Used so far · day {day != null ? day + 1 : 1}</div>
          {rows.map(([k, v]) => (
            <div key={k} className="flex items-center justify-between gap-2 rounded-lg px-1.5 py-1 text-xs">
              <span className="opacity-70">{k}</span>
              <span className="font-mono font-bold">{v}</span>
            </div>
          ))}
          <p className="px-1.5 pt-1 text-[10px] leading-snug opacity-60">Mains and rain are what entered the garden. Pumped is water moved between tanks.</p>
        </div>
      )}
    </div>
  )
}

/** drag back to replay the run from an earlier day: `setTime` restarts and re-simulates deterministically */
function Rewind() {
  const start = useSim((s) => s.start)
  const time = usePlay((s) => s.snap?.time)
  const [at, setAt] = useState<number>()
  if (!start || !time) return null
  const span = time - start
  if (span < 43_200_000) return null
  const value = Math.min(at ?? span, span)
  const dayOf = Math.floor(value / 86_400_000)
  const commit = () => {
    const v = at
    setAt(undefined)
    if (v == null || v >= span) return
    useSim.getState().pause()
    useSim.getState().setTime(start + v)
  }
  return (
    <label className="hidden items-center gap-2 md:flex" title="Drag back to replay from an earlier day">
      <span className="font-mono text-[10px] whitespace-nowrap opacity-60">replay</span>
      <input
        type="range"
        min={0}
        max={span}
        step={86_400_000}
        value={value}
        aria-label="Replay from day"
        aria-valuetext={`Day ${dayOf + 1}`}
        onChange={(e) => setAt(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={(e) => {
          if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End') commit()
        }}
        className="h-1 w-24 accent-leaf"
      />
      <span className="w-8 font-mono text-[10px] tabular-nums opacity-60">d{dayOf + 1}</span>
    </label>
  )
}

export function PlayBar() {
  const garden = useGarden((s) => s.garden)
  const live = useLive()
  const running = useSim((s) => s.running)
  const speed = useSim((s) => s.speed)
  const error = useSim((s) => s.error)
  const snap = usePlay((s) => s.snap)
  const bench = useGarden((s) => s.bench)
  const brain = useGarden((s) => !!s.brain)
  const busy = useGarden((s) => !!s.placing || !!s.connecting)

  // edit the garden while it plays: build the world again (after a short pause), carrying on from the same moment
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  // a steady stream of edits (crews picking crops) must not push the rebuild back for ever: it happens at the latest 4 s after the first
  const firstEdit = useRef(0)
  useEffect(() => {
    if (!live || !garden || !loadedGarden() || sameWorld(loadedGarden(), garden)) {
      firstEdit.current = 0
      return
    }
    clearTimeout(timer.current)
    const now = Date.now()
    if (!firstEdit.current) firstEdit.current = now
    const wait = Math.max(0, Math.min(700, firstEdit.current + 4000 - now))
    timer.current = setTimeout(() => {
      firstEdit.current = 0
      reloadSim()
    }, wait)
    return () => clearTimeout(timer.current)
  }, [garden, live])
  useEffect(() => () => stopSim(), [])

  // in a house project the simulation belongs to the smart-garden mode; it stays up once it is running
  const gardenMode = useStudio((s) => s.mode === 'garden')
  if (!garden || bench) return null
  if (garden.property && !live && !gardenMode) return null
  const itemCount = garden.items.length

  const seg = (on: boolean) => `min-h-10 px-2 text-[11px] font-bold whitespace-nowrap sm:min-h-0 sm:px-2.5 sm:py-1 sm:text-xs ${on ? 'bg-ink text-paper' : 'bg-white hover:bg-sprout/40'}`
  return (
    // phone: under the top bar (the bottom is taken by the rail and the sheets); desktop: bottom centre, feed above the bar
    <div className={`pointer-events-none fixed inset-x-0 top-[7.5rem] z-30 flex flex-col-reverse items-center gap-2 px-2 md:top-auto md:bottom-3 md:flex-col ${busy ? 'max-md:hidden' : ''}`} data-testid="play-dock" style={brain ? { right: 'min(840px, 66vw)' } : undefined}>
      {live && <EventFeed />}
      <div className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-x-2 gap-y-1.5 rounded-3xl border-2 border-ink bg-paper px-2 py-1.5 shadow-[var(--shadow-tile)]">
        <button
          type="button"
          data-testid="play-toggle"
          aria-label={running ? 'Pause' : 'Play'}
          disabled={itemCount === 0}
          onClick={() => (running ? useSim.getState().pause() : startSim())}
          className={`flex h-12 items-center justify-center gap-1.5 rounded-full border-2 border-ink px-4 font-display text-base font-extrabold shadow-[var(--shadow-tile)] active:translate-y-px disabled:opacity-40 ${running ? 'bg-sun' : 'bg-leaf text-ink'}`}
        >
          {running ? <PauseIcon size={22} weight="fill" /> : <PlayIcon size={22} weight="fill" />}
          {running ? 'Pause' : live ? 'Play' : 'Play your garden'}
        </button>
        {live && (
          <>
            <div role="group" aria-label="Speed" className="flex overflow-hidden rounded-full border-2 border-ink" data-testid="play-speeds">
              {SIM_SPEEDS.map((s) => (
                <button key={s.id} type="button" title={FULL[s.id]} aria-pressed={speed === s.id} data-speed={s.id} onClick={() => useSim.getState().setSpeed(s.id)} className={seg(speed === s.id)}>
                  <span className="sm:hidden">{SHORT[s.id]}</span>
                  <span className="hidden sm:inline">{s.label}</span>
                </button>
              ))}
            </div>
            <div className="flex items-baseline gap-1.5 leading-tight whitespace-nowrap" data-testid="play-clock">
              <span className="font-mono text-lg font-bold tabular-nums">{snap?.clock ?? '--:--'}</span>
              <span className="hidden text-xs sm:inline">{snap ? dateLabel(snap.date) : ''}</span>
              <span className="rounded-full bg-sprout px-1.5 text-[11px] font-bold">Day {snap ? snap.day + 1 : 1}</span>
            </div>
            <WeatherChip />
            <WaterLegend />
            <WhatIf />
            <Totals />
            <Rewind />
            <button type="button" aria-label="Start again" title="Start again from the beginning" onClick={resetSim} className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-ink bg-white sm:h-8 sm:w-8">
              <ArrowCounterClockwiseIcon size={16} weight="bold" />
            </button>
            <button type="button" aria-label="Stop and go back to planning" title="Stop and go back to planning" data-testid="play-stop" onClick={stopSim} className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-ink bg-white sm:h-8 sm:w-8">
              <XIcon size={16} weight="bold" />
            </button>
          </>
        )}
        {!live && itemCount > 0 && <span className="hidden pr-2 text-xs opacity-70 sm:inline">Watch water flow, pumps run and plants grow.</span>}
        {error && <span className="rounded-full bg-bloom px-2 py-0.5 text-xs font-bold text-paper">{error}</span>}
      </div>
    </div>
  )
}
