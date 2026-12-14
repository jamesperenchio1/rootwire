'use client'
/**
 * A short guided first run. It watches what you actually do (build, run, look closer, test the
 * water, cable) and ticks each step off, so there is nothing to click through.
 */
import { useCloseUp } from '@/lib/closeup'
import { useLive } from '@/lib/play'
import { useGarden } from '@/lib/store'
import { useTutorial } from '@/lib/tutorial'
import { useEffect, useState } from 'react'
import { RESERVOIRS } from '@/catalog/smart'

export function Tutorial() {
  const on = useTutorial((s) => s.on)
  const stop = useTutorial((s) => s.stop)
  const built = useGarden((s) => (s.garden?.items.length ?? 0) > 0)
  const live = useLive()
  const closeId = useCloseUp((s) => s.id)
  const tankOpen = useGarden((s) => !!closeId && RESERVOIRS.includes(s.garden?.items.find((i) => i.id === closeId)?.thing ?? ''))
  const benchOpen = useGarden((s) => !!s.bench)
  const seen = useTutorialSeen(tankOpen, benchOpen)
  if (!on) return null
  const steps = [
    { done: built, text: 'Build a system', hint: 'Open Systems on the left, pick a type (DWC, NFT…), tweak it in the preview, then place it.' },
    { done: live, text: 'Press Run', hint: 'Run starts the simulated world. Use the speed buttons to fast-forward days.' },
    { done: seen.tank, text: 'Look at the water up close', hint: 'Click the reservoir, then "Inspect up close". Dip the meter, pour nutrients, watch EC and pH.' },
    { done: seen.bench, text: 'Wire a controller', hint: 'Electronics tab: drop a board and a sensor, then open Cabling to route the cables. Click a cable in 3D to clip it by hand.' },
  ]
  const i = steps.findIndex((s) => !s.done)
  const cur = steps[i === -1 ? steps.length - 1 : i]
  return (
    <div className="absolute bottom-20 left-4 z-30 w-72 rounded-2xl border-2 border-ink bg-white/95 p-3 text-sm shadow-[var(--shadow-tile)]" data-testid="tutorial">
      <div className="mb-1 flex items-center justify-between">
        <span className="font-bold">Quick tour</span>
        <button type="button" onClick={stop} className="text-xs underline opacity-60 hover:opacity-100" data-testid="tutorial-skip">
          {i === -1 ? 'Finish' : 'Skip'}
        </button>
      </div>
      <ol className="mb-2 flex flex-col gap-0.5">
        {steps.map((s, k) => (
          <li key={s.text} className={k === i ? 'font-semibold' : s.done ? 'opacity-50 line-through' : 'opacity-70'}>
            {s.done ? '✓' : k === i ? '→' : '○'} {s.text}
          </li>
        ))}
      </ol>
      <p className="text-xs opacity-80">{i === -1 ? 'You have the basics. Settings (gear) has units, climate and faults to stress-test the build.' : cur.hint}</p>
    </div>
  )
}

/** remembers that a close-up of a tank, or the cabling view, was opened at least once */
function useTutorialSeen(tankOpen: boolean, benchOpen: boolean) {
  const [seen, set] = useState({ tank: false, bench: false })
  useEffect(() => {
    if ((tankOpen && !seen.tank) || (benchOpen && !seen.bench)) set((s) => ({ tank: s.tank || tankOpen, bench: s.bench || benchOpen }))
  }, [tankOpen, benchOpen, seen])
  return seen
}
