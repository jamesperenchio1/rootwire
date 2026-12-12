'use client'
import { ArrowCounterClockwiseIcon, CloudRainIcon, DropIcon, LightningIcon, MoonIcon, PauseIcon, PlayIcon, ShieldCheckIcon, SunIcon, ThermometerHotIcon, UserIcon, XIcon } from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import { SIM_SPEEDS, useSim } from '@/lib/sim'
import { loadedGarden, reloadSim, resetSim, startSim, stopSim, useLive, usePlay } from '@/lib/play'
import { useGarden } from '@/lib/store'
import { EventFeed } from './EventFeed'

const SHORT: Record<number, string> = { 1: 'Live', 60: '1 min', 3600: '1 hour', 86400: '1 day' }
const FULL: Record<number, string> = { 1: 'Real time', 60: '1 min/s', 3600: '1 h/s', 86400: '1 day/s' }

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
          <p className="px-2.5 pt-1 pb-1.5 text-[11px] leading-snug opacity-70">The gardener waters by hand when plants get very dry. Turn it off to see if your own setup keeps them alive.</p>
        </div>
      )}
    </div>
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
  useEffect(() => {
    if (!live || !garden || loadedGarden() === garden || !loadedGarden()) return
    clearTimeout(timer.current)
    timer.current = setTimeout(reloadSim, 700)
    return () => clearTimeout(timer.current)
  }, [garden, live])
  useEffect(() => () => stopSim(), [])

  if (!garden || bench) return null
  const itemCount = garden.items.length

  const seg = (on: boolean) => `min-h-10 px-2 text-[11px] font-bold whitespace-nowrap sm:min-h-0 sm:px-2.5 sm:py-1 sm:text-xs ${on ? 'bg-ink text-paper' : 'bg-white hover:bg-sprout/40'}`
  return (
    // phone: under the top bar (the bottom is taken by the rail and the sheets); desktop: bottom centre, feed above the bar
    <div className={`pointer-events-none fixed inset-x-0 top-[4.3rem] z-30 flex flex-col-reverse items-center gap-2 px-2 md:top-auto md:bottom-3 md:flex-col ${busy ? 'max-md:hidden' : ''}`} data-testid="play-dock" style={brain ? { right: 'min(840px, 66vw)' } : undefined}>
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
            <WhatIf />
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
