'use client'
import { ArrowCounterClockwiseIcon, PauseIcon, PlayIcon, XIcon } from '@phosphor-icons/react'
import { useEffect, useRef } from 'react'
import { SIM_SPEEDS, useSim } from '@/lib/sim'
import { loadedGarden, reloadSim, resetSim, sameWorld, startSim, stopSim, useLive, usePlay } from '@/lib/play'
import { useGarden } from '@/lib/store'

const SHORT: Record<number, string> = { 1: 'Live', 60: '1m', 3600: '1h', 21600: '6h', 86400: '1d' }

/** One strip: run or pause the simulation, how fast, what time it is. Nothing else. */
export function SimBar() {
  const garden = useGarden((s) => s.garden)
  const live = useLive()
  const running = useSim((s) => s.running)
  const speed = useSim((s) => s.speed)
  const error = useSim((s) => s.error)
  const clock = usePlay((s) => s.snap?.clock)
  const day = usePlay((s) => s.snap?.day)
  const bench = useGarden((s) => s.bench)
  const brain = useGarden((s) => !!s.brain)
  const busy = useGarden((s) => !!s.placing || !!s.connecting)

  // editing a running system rebuilds the world a moment later, carrying on from the same state
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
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

  if (!garden || bench) return null
  const empty = garden.items.length === 0
  const seg = (on: boolean) => `min-h-10 px-2.5 text-xs font-bold sm:min-h-0 sm:py-1 ${on ? 'bg-ink text-paper' : 'bg-white hover:bg-sprout/40'}`
  return (
    <div className={`pointer-events-none fixed inset-x-0 bottom-3 z-30 flex justify-center px-2 ${busy ? 'max-md:hidden' : ''} max-md:bottom-[4.6rem]`} data-testid="play-dock" style={brain ? { right: 'min(840px, 66vw)' } : undefined}>
      <div className="pointer-events-auto flex items-center gap-2 rounded-full border-2 border-ink bg-paper px-2 py-1.5 shadow-[var(--shadow-tile)]">
        <button
          type="button"
          data-testid="play-toggle"
          aria-label={running ? 'Pause' : 'Run'}
          disabled={empty}
          onClick={() => (running ? useSim.getState().pause() : startSim())}
          className={`flex h-10 items-center gap-1.5 rounded-full border-2 border-ink px-4 text-sm font-extrabold disabled:opacity-40 ${running ? 'bg-sun' : 'bg-leaf'}`}
        >
          {running ? <PauseIcon size={18} weight="fill" /> : <PlayIcon size={18} weight="fill" />}
          {running ? 'Pause' : 'Run'}
        </button>
        {live && (
          <>
            <div role="group" aria-label="Speed" className="flex overflow-hidden rounded-full border-2 border-ink" data-testid="play-speeds">
              {SIM_SPEEDS.map((s) => (
                <button key={s.id} type="button" aria-pressed={speed === s.id} data-speed={s.id} onClick={() => useSim.getState().setSpeed(s.id)} className={seg(speed === s.id)}>
                  {SHORT[s.id] ?? s.label}
                </button>
              ))}
            </div>
            <div className="flex items-baseline gap-1.5 whitespace-nowrap" data-testid="play-clock">
              <span className="font-mono text-base font-bold tabular-nums">{clock ?? '--:--'}</span>
              <span className="text-xs opacity-70">day {day != null ? day + 1 : 1}</span>
            </div>
            <button type="button" aria-label="Restart" title="Restart from the beginning" onClick={resetSim} className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-ink bg-white">
              <ArrowCounterClockwiseIcon size={16} weight="bold" />
            </button>
            <button type="button" aria-label="Stop and go back to planning" title="Stop and go back to planning" data-testid="play-stop" onClick={stopSim} className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-ink bg-white">
              <XIcon size={16} weight="bold" />
            </button>
          </>
        )}
        {error && <span className="rounded-full bg-bloom px-2 py-0.5 text-xs font-bold text-paper">{error}</span>}
      </div>
    </div>
  )
}
